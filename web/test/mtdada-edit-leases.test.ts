import { expect, test } from "bun:test";
import { createMtdadaEditLeaseClient } from "../src/services/mtdada-edit-leases";
import type { changeMtdadaEditLease } from "../src/services/api/user-data";
import { ApiError } from "../src/services/api/request";

function fixture() {
    let now = 0;
    let scope = "account-a";
    let fail = false;
    let paused: (() => Promise<void>) | undefined;
    let sequence = 0;
    const calls: string[] = [];
    const client = createMtdadaEditLeaseClient({
        now: () => now,
        scope: () => scope,
        sessionId: () => `browser-${scope}`,
        change: (async (_mtdada, proof, action) => {
            calls.push(action);
            await paused?.();
            if (fail) throw new Error("offline");
            if (action === "release") return { serverTime: new Date(now).toISOString() };
            return {
                serverTime: new Date(now).toISOString(),
                token: action === "acquire" ? `token-${++sequence}` : proof.token,
                lease: {
                    nodeId: proof.nodeId,
                    sessionId: proof.sessionId,
                    expiresAt: new Date(now + 30000).toISOString(),
                },
            };
        }) as typeof changeMtdadaEditLease,
    });
    return {
        client,
        calls,
        time: (value: number) => {
            now = value;
        },
        scope: (value: string) => {
            scope = value;
        },
        fail: (value = true) => {
            fail = value;
        },
        pause: (value?: () => Promise<void>) => {
            paused = value;
        },
    };
}
const settle = async () => {
    for (let i = 0; i < 8; i++) await Promise.resolve();
};
const nodes = new Set(["node"]);

test("admission rejection immediately blocks a different run and an older poll cannot unlock it", () => {
    const f = fixture();
    const status = {
        revision: 1,
        serverTime: new Date(0).toISOString(),
        leases: [],
        agent: null,
    };
    const oldPoll = f.client.statusToken("mtdada");
    const activity = {
        runId: "server-run",
        status: "waiting_approval",
        cleanupPending: false,
    };
    const rejection = new ApiError("busy", {
        status: 409,
        reason: "mtdada_agent_busy",
        details: { mtdadaId: "mtdada", agent: activity },
    });
    expect(rejection.retryable).toBe(false);
    expect(f.client.agentRejected("mtdada", rejection)).toBe(true);
    expect(f.client.agent("mtdada")).toEqual(activity);
    f.client.status("mtdada", status, oldPoll);
    expect(f.client.agent("mtdada")).toEqual(activity);
    const freshPoll = f.client.statusToken("mtdada");
    f.client.status("mtdada", status, freshPoll);
    expect(f.client.agent("mtdada")).toBeNull();
    expect(f.calls).toEqual([]);
});

test("admission observations reject malformed or foreign data and invalidate across account reset", () => {
    const f = fixture();
    const activity = {
        runId: "server-run",
        status: "cancelled",
        cleanupPending: true,
    };
    const error = {
        reason: "mtdada_agent_busy",
        details: { mtdadaId: "mtdada", agent: activity },
    };
    expect(f.client.agentRejected("other", error)).toBe(false);
    expect(
        f.client.agentRejected("mtdada", {
            ...error,
            reason: "different_conflict",
        }),
    ).toBe(false);
    expect(
        f.client.agentRejected("mtdada", {
            ...error,
            details: { mtdadaId: "mtdada", agent: { runId: "invalid" } },
        }),
    ).toBe(false);
    const oldPoll = f.client.statusToken("mtdada");
    f.client.agentRejected("mtdada", error);
    f.scope("account-b");
    f.client.reset();
    f.client.status(
        "mtdada",
        {
            revision: 1,
            serverTime: new Date(0).toISOString(),
            leases: [],
            agent: activity,
        },
        oldPoll,
    );
    expect(f.client.agent("mtdada")).toBeUndefined();
});

test("Agent occupancy follows server status, stays isolated per mtdada and account, and clears on completion", () => {
    const f = fixture();
    const activity = {
        runId: "run-a",
        status: "waiting_approval",
        cleanupPending: false,
    };
    const status = {
        revision: 1,
        serverTime: new Date(0).toISOString(),
        leases: [],
    };
    f.client.status("mtdada", { ...status, agent: activity });
    expect(f.client.agent("mtdada")).toEqual(activity);
    expect(f.client.agent("different-mtdada")).toBeUndefined();
    f.time(600000);
    expect(f.client.agent("mtdada")).toEqual(activity);
    f.client.status("mtdada", {
        ...status,
        agent: { ...activity, status: "cancelled", cleanupPending: true },
    });
    expect(f.client.agent("mtdada")?.cleanupPending).toBe(true);
    f.client.status("mtdada", { ...status, agent: null });
    expect(f.client.agent("mtdada")).toBeNull();
    f.client.status("mtdada", { ...status, agent: activity });
    f.scope("account-b");
    expect(f.client.agent("mtdada")).toBeUndefined();
    f.client.status("other", status);
    f.scope("account-a");
    expect(f.client.agent("mtdada")).toBeUndefined();
    expect(f.calls).toEqual([]);
});

test("viewing and polling do not acquire; pending drafts retain all input while saving waits for a grant", async () => {
    const f = fixture();
    f.client.state("mtdada", "node");
    await f.client.tick("mtdada");
    expect(f.calls).toEqual([]);
    let finish!: () => void;
    const gate = new Promise<void>((resolve) => {
        finish = resolve;
    });
    f.pause(() => gate);
    expect(f.client.input("mtdada", "node")).toBe(true);
    expect(f.client.state("mtdada", "node").acquiring).toBe(true);
    for (let i = 0; i < 20; i++) expect(f.client.input("mtdada", "node")).toBe(true);
    let submitted = false;
    const saving = f.client.proofs("mtdada", nodes).then((proofs) => {
        submitted = true;
        return proofs;
    });
    await settle();
    expect(submitted).toBe(false);
    f.pause();
    finish();
    const proofs = await saving;
    expect(f.calls).toEqual(["acquire"]);
    expect(proofs[0].token).toBe("token-1");
    expect(f.client.versions("mtdada")).toEqual({ node: 21 });
    expect(f.client.state("mtdada", "node").blocked).toBe(false);
    for (let i = 0; i < 20; i++) expect(f.client.input("mtdada", "node")).toBe(true);
    expect(f.calls).toEqual(["acquire"]);
    expect(f.client.versions("mtdada")).toEqual({ node: 41 });
});

test("renewal is throttled and stops after input stops even if save fails", async () => {
    const f = fixture();
    f.client.input("mtdada", "node");
    await settle();
    f.time(4999);
    await f.client.tick("mtdada");
    expect(f.calls).toEqual(["acquire"]);
    f.time(5000);
    f.client.input("mtdada", "node");
    await f.client.tick("mtdada");
    expect(f.calls).toEqual(["acquire", "renew"]);
    f.time(15000);
    await f.client.tick("mtdada");
    f.time(35001);
    await f.client.tick("mtdada");
    expect(f.calls).toEqual(["acquire", "renew"]);
    expect(f.client.state("mtdada", "node").typing).toBe(false);
    expect(f.client.pending("mtdada", "node")).toBe(true);
});

test("saving an older input version cannot release a newer draft", async () => {
    const f = fixture();
    f.client.input("mtdada", "node");
    await settle();
    const saved = f.client.versions("mtdada");
    f.time(1000);
    f.client.input("mtdada", "node");
    f.client.acknowledged("mtdada", saved);
    f.time(3000);
    await f.client.tick("mtdada");
    expect(f.calls).toEqual(["acquire"]);
    expect(f.client.pending("mtdada", "node")).toBe(true);
    f.client.acknowledged("mtdada", f.client.versions("mtdada"));
    await f.client.tick("mtdada");
    expect(f.calls).toEqual(["acquire", "release"]);
});

test("input during release waits for a fresh server token before saving", async () => {
    const f = fixture();
    f.client.input("mtdada", "node");
    await settle();
    f.client.acknowledged("mtdada", f.client.versions("mtdada"));
    let finish!: () => void;
    const gate = new Promise<void>((resolve) => {
        finish = resolve;
    });
    f.pause(() => gate);
    f.time(2000);
    const ticking = f.client.tick("mtdada");
    f.client.input("mtdada", "node");
    const saving = f.client.proofs("mtdada", nodes);
    f.pause();
    finish();
    await ticking;
    expect((await saving)[0].token).toBe("token-2");
    expect(f.calls).toEqual(["acquire", "release", "acquire"]);
    expect(f.client.pending("mtdada", "node")).toBe(true);
});

test("failed acquisitions retain input without per-keystroke requests and recover on automatic save", async () => {
    const f = fixture();
    f.fail();
    f.client.input("mtdada", "node");
    await settle();
    for (let i = 0; i < 20; i++) expect(f.client.input("mtdada", "node")).toBe(true);
    await settle();
    expect(f.calls).toEqual(["acquire"]);
    expect(f.client.state("mtdada", "node").blocked).toBe(false);
    expect(f.client.versions("mtdada")).toEqual({ node: 21 });
    await expect(f.client.proofs("mtdada", nodes)).rejects.toThrow("offline");
    f.fail(false);
    expect(f.client.input("mtdada", "node")).toBe(true);
    await settle();
    expect(f.client.versions("mtdada")).toEqual({ node: 22 });
    expect((await f.client.proofs("mtdada", nodes))[0].token).toBe("token-1");
});

test("remote ownership never blocks local input and scope changes discard grants", async () => {
    const f = fixture();
    f.client.status("mtdada", {
        revision: 1,
        serverTime: new Date(0).toISOString(),
        leases: [
            {
                nodeId: "node",
                sessionId: "other-browser",
                expiresAt: new Date(30000).toISOString(),
            },
        ],
    });
    expect(f.client.state("mtdada", "node").blocked).toBe(false);
    expect(f.client.state("mtdada", "node").remote).toBe(true);
    expect(f.client.input("mtdada", "node")).toBe(true);
    expect(f.calls).toEqual([]);
    f.time(30000);
    expect(f.client.state("mtdada", "node").blocked).toBe(false);
    f.client.input("mtdada", "node");
    await settle();
    f.scope("account-b");
    expect(await f.client.proofs("mtdada", nodes)).toEqual([]);
    expect(f.client.pending("mtdada", "node")).toBe(false);
});

test("an unsaved expired grant cannot accept more edits or bypass another owner through retry", async () => {
    const f = fixture();
    f.client.input("mtdada", "node");
    await settle();
    f.time(30001);
    expect(f.client.state("mtdada", "node").blocked).toBe(false);
    f.client.status("mtdada", {
        revision: 1,
        serverTime: new Date(30001).toISOString(),
        leases: [
            {
                nodeId: "node",
                sessionId: "other-browser",
                expiresAt: new Date(60001).toISOString(),
            },
        ],
    });
    expect(await f.client.retry("mtdada", "node")).toBe(false);
    expect(f.calls).toEqual(["acquire"]);
    f.time(60002);
    expect(await f.client.retry("mtdada", "node")).toBe(true);
    expect(f.client.state("mtdada", "node").blocked).toBe(false);
    expect(f.client.versions("mtdada")).toEqual({ node: 1 });
});

test("an open editor without further input does not renew after a confirmed save", async () => {
    const f = fixture();
    f.client.input("mtdada", "node");
    await settle();
    f.client.acknowledged("mtdada", f.client.versions("mtdada"));
    for (let time = 2000; time <= 60000; time += 2000) {
        f.time(time);
        f.client.state("mtdada", "node");
        await f.client.tick("mtdada");
    }
    expect(f.calls).toEqual(["acquire", "release"]);
    expect(f.client.state("mtdada", "node").blocked).toBe(false);
    expect(f.client.state("mtdada", "node").typing).toBe(false);
});

test("server rejection invalidates the proof without discarding current input or other mtdada leases", async () => {
    const f = fixture();
    f.client.input("mtdada", "node");
    f.client.input("other", "node");
    await settle();
    f.client.input("mtdada", "node");
    f.client.invalidate("mtdada", nodes);
    expect(f.client.pending("mtdada", "node")).toBe(true);
    expect(f.client.pending("other", "node")).toBe(true);
    expect(f.client.versions("mtdada")).toEqual({ node: 2 });
    expect((await f.client.proofs("mtdada", nodes))[0].token).toBe("token-3");
});

test("released grants are omitted from later movement or result saves", async () => {
    const f = fixture();
    f.client.input("mtdada", "node");
    await settle();
    f.client.acknowledged("mtdada", f.client.versions("mtdada"));
    f.time(2000);
    await f.client.tick("mtdada");
    expect(f.calls).toEqual(["acquire", "release"]);
    expect(await f.client.proofs("mtdada", nodes)).toEqual([]);
});

test("save reacquires an expired lease without requiring another keystroke", async () => {
    const f = fixture();
    f.client.input("mtdada", "node");
    await settle();
    f.time(30001);
    expect((await f.client.proofs("mtdada", nodes))[0].token).toBe("token-2");
    expect(f.calls).toEqual(["acquire", "acquire"]);
    expect(f.client.pending("mtdada", "node")).toBe(true);
});

test("save recovers a failed acquisition after connectivity returns", async () => {
    const f = fixture();
    f.fail();
    f.client.input("mtdada", "node");
    await settle();
    f.fail(false);
    expect((await f.client.proofs("mtdada", nodes))[0].token).toBe("token-1");
    expect(f.calls).toEqual(["acquire", "acquire"]);
});

test("replayed journal obtains this session's lease instead of reusing expired credentials", async () => {
    const f = fixture();
    const proofs = await f.client.proofs("mtdada", nodes, [{ nodeId: "node", sessionId: "old-window", token: "expired" }]);
    expect(proofs).toEqual([{ nodeId: "node", sessionId: "browser-account-a", token: "token-1" }]);
});
