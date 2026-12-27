import { afterAll, beforeAll, describe, expect, test } from "bun:test";

import { mtdadaAudioPlayback, getMtdadaAudioPlaybackSnapshot, seekMtdadaAudio, subscribeMtdadaAudioNode, toggleMtdadaAudio } from "../src/services/mtdada-audio-playback";

type AudioEventName = "loadedmetadata" | "timeupdate" | "playing" | "pause" | "ended" | "error" | "durationchange";

class FakeAudio {
    static instances: FakeAudio[] = [];
    currentTime = 0;
    duration = 3;
    preload = "";
    src = "";
    private readonly handlers = new Map<AudioEventName, Set<() => void>>();

    constructor() {
        FakeAudio.instances.push(this);
    }

    addEventListener(type: AudioEventName, listener: () => void) {
        const listeners = this.handlers.get(type) || new Set<() => void>();
        listeners.add(listener);
        this.handlers.set(type, listeners);
    }

    removeAttribute(name: string) {
        if (name === "src") this.src = "";
    }

    load() {
        if (this.src) this.emit("loadedmetadata");
    }

    async play() {
        this.emit("playing");
    }

    pause() {
        this.emit("pause");
    }

    emit(type: AudioEventName) {
        this.handlers.get(type)?.forEach((listener) => listener());
    }
}

const originalAudio = globalThis.Audio;

beforeAll(() => {
    globalThis.Audio = FakeAudio as unknown as typeof Audio;
});

afterAll(() => {
    mtdadaAudioPlayback.stop();
    FakeAudio.instances = [];
    globalThis.Audio = originalAudio;
});

describe("mtdada audio playback", () => {
    test("creates the audio element only after play and reuses one instance", async () => {
        expect(FakeAudio.instances).toHaveLength(0);
        expect(getMtdadaAudioPlaybackSnapshot("audio-a").phase).toBe("idle");

        await toggleMtdadaAudio({ nodeId: "audio-a", content: "data:audio/mpeg;base64,a" });

        expect(FakeAudio.instances).toHaveLength(1);
        expect(FakeAudio.instances[0]?.src).toContain("data:audio/mpeg");
        expect(getMtdadaAudioPlaybackSnapshot("audio-a").phase).toBe("playing");

        await toggleMtdadaAudio({ nodeId: "audio-b", content: "data:audio/mpeg;base64,b" });

        expect(FakeAudio.instances).toHaveLength(1);
        expect(getMtdadaAudioPlaybackSnapshot("audio-a").phase).toBe("idle");
        expect(getMtdadaAudioPlaybackSnapshot("audio-b").phase).toBe("playing");
    });

    test("notifies only the active node for playback progress", async () => {
        mtdadaAudioPlayback.stop();
        let audioUpdates = 0;
        let otherUpdates = 0;
        const unsubscribeAudio = subscribeMtdadaAudioNode("audio-a", () => {
            audioUpdates += 1;
        });
        const unsubscribeOther = subscribeMtdadaAudioNode("audio-b", () => {
            otherUpdates += 1;
        });

        await toggleMtdadaAudio({ nodeId: "audio-a", content: "data:audio/mpeg;base64,a" });
        const fakeAudio = FakeAudio.instances[0];
        if (!fakeAudio) throw new Error("fake audio was not created");
        const updatesBeforeProgress = audioUpdates;
        fakeAudio.currentTime = 1.25;
        fakeAudio.emit("timeupdate");

        expect(audioUpdates).toBeGreaterThan(updatesBeforeProgress);
        expect(otherUpdates).toBe(0);
        expect(getMtdadaAudioPlaybackSnapshot("audio-a").currentTimeMs).toBe(1250);

        unsubscribeAudio();
        unsubscribeOther();
    });

    test("allows seeking before the first play without autoplaying", async () => {
        mtdadaAudioPlayback.stop();
        const instancesBeforeSeek = FakeAudio.instances.length;

        await seekMtdadaAudio("audio-seek", 1200, { nodeId: "audio-seek", content: "data:audio/mpeg;base64,seek", durationMs: 3000 });

        expect(FakeAudio.instances).toHaveLength(instancesBeforeSeek);
        expect(FakeAudio.instances.at(-1)?.currentTime).toBe(1.2);
        expect(getMtdadaAudioPlaybackSnapshot("audio-seek").phase).toBe("paused");
        expect(getMtdadaAudioPlaybackSnapshot("audio-seek").currentTimeMs).toBe(1200);
    });

    test("supports pause, seek, and replay after ending", async () => {
        mtdadaAudioPlayback.stop();
        await toggleMtdadaAudio({ nodeId: "audio-a", content: "data:audio/mpeg;base64,a" });
        const fakeAudio = FakeAudio.instances[0];
        if (!fakeAudio) throw new Error("fake audio was not created");

        await toggleMtdadaAudio({ nodeId: "audio-a", content: "data:audio/mpeg;base64,a" });
        expect(getMtdadaAudioPlaybackSnapshot("audio-a").phase).toBe("paused");

        await toggleMtdadaAudio({ nodeId: "audio-a", content: "data:audio/mpeg;base64,a" });
        seekMtdadaAudio("audio-a", 1500);
        expect(getMtdadaAudioPlaybackSnapshot("audio-a").currentTimeMs).toBe(1500);

        fakeAudio.emit("ended");
        expect(getMtdadaAudioPlaybackSnapshot("audio-a").phase).toBe("ended");

        await seekMtdadaAudio("audio-a", 1200);
        expect(getMtdadaAudioPlaybackSnapshot("audio-a").phase).toBe("paused");
        expect(getMtdadaAudioPlaybackSnapshot("audio-a").currentTimeMs).toBe(1200);

        await toggleMtdadaAudio({ nodeId: "audio-a", content: "data:audio/mpeg;base64,a" });
        expect(getMtdadaAudioPlaybackSnapshot("audio-a").phase).toBe("playing");
        expect(getMtdadaAudioPlaybackSnapshot("audio-a").currentTimeMs).toBe(1200);
    });

    test("resets the previous node when seeking another audio", async () => {
        mtdadaAudioPlayback.stop();
        await toggleMtdadaAudio({ nodeId: "audio-a", content: "data:audio/mpeg;base64,a" });
        expect(getMtdadaAudioPlaybackSnapshot("audio-a").phase).toBe("playing");

        await seekMtdadaAudio("audio-b", 800, { nodeId: "audio-b", content: "data:audio/mpeg;base64,b", durationMs: 3000 });

        expect(getMtdadaAudioPlaybackSnapshot("audio-a").phase).toBe("idle");
        expect(getMtdadaAudioPlaybackSnapshot("audio-b").phase).toBe("paused");
        expect(getMtdadaAudioPlaybackSnapshot("audio-b").currentTimeMs).toBe(800);
        expect(FakeAudio.instances).toHaveLength(1);
    });
});
