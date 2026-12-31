import assert from "node:assert/strict";
import test from "node:test";

// Bun 直接执行 TypeScript 测试时需要保留扩展名；生产 tsconfig 不包含 test/。
import { DEFAULT_VIDEO_PROMPT_MAX_CHARS, defaultModelCapabilityConfig, normalizeVideoValue } from "../src/lib/model-capabilities.ts";
import { imageResolutionTiers } from "../src/lib/image-size-presets.ts";
import { workflowFieldIsRatioChoices } from "../src/lib/model-capabilities-workflow.ts";

test("workflow ratio choices use the direct selection control only for ratio values", () => {
    const field = { fieldName: "aspectRatio", fieldType: "SELECT", options: ["auto", "9:16", "16:9", "21:9"] };
    assert.equal(workflowFieldIsRatioChoices(field), true);
    assert.equal(workflowFieldIsRatioChoices({ ...field, options: ["fast", "quality"] }), false);
});

test("Ark Seedream 5.5 defaults retain official 1K/1.5K/2K sizes without a 4K preset", () => {
    for (const protocol of ["volcengine-ark-image", "volcengine-ark-agent-plan-image"]) {
        const image = defaultModelCapabilityConfig(protocol, "doubao-seedream-5-5-261028").image!;
        assert.equal(image.references.maxImages, 10);
        assert.equal(image.references.maskSupported, false);
        assert.equal(image.maxOutputs, 1);
        assert.equal(image.size.default, "2048x2048");
        assert.equal(image.quality.supported, false);
        assert.equal(image.size.presets!.length, 24);
        assert.deepEqual([...new Set(image.size.presets!.map((p) => p.tier))], ["1k", "1.5k", "2k"]);
        assert.equal(image.size.presets!.find((p) => p.size === "2816x1584")?.tier, "2k");
        assert.ok(imageResolutionTiers(image).includes("1.5k"));
    }
    assert.deepEqual(imageResolutionTiers(defaultModelCapabilityConfig("openai-image").image!), ["1k", "2k", "4k"]);
});

test("text multimodal capability is not guessed from a model name", () => {
    for (const model of ["gpt-4o", "qwen-plus", "doubao-seed"]) {
        const text = defaultModelCapabilityConfig(undefined, model).text!;
        assert.equal(text.references.maxImages, 0);
        assert.equal(text.references.maxVideos, 0);
    }
});

test("MiniMax H3 offers every duration from 4 to 30 seconds", () => {
    const profile = defaultModelCapabilityConfig("minimax-video", "MiniMax-H3").video!;
    assert.deepEqual(
        profile.duration.values,
        Array.from({ length: 27 }, (_, index) => index + 4),
    );
    assert.equal(profile.duration.default, 5);
    for (const seconds of ["4", "15", "16", "20", "30"]) {
        assert.equal(normalizeVideoValue(profile, { seconds, ratio: "16:9", resolution: "768P" }).seconds, seconds);
    }
});

test("百炼可灵按型号选择支持的时长和分辨率", () => {
    for (const [model, max, resolutions] of [
        ["kling/kling-v4-video-generation", 30, ["720p", "1080p", "4k"]],
        ["kling/kling-v4-flash-video-generation", 20, ["720p"]],
        ["kling/kling-v4.5-preview-video-generation", 45, ["480p", "1080p"]],
    ] as const) {
        const video = defaultModelCapabilityConfig("dashscope-kling-video", model).video!;
        assert.equal(video.duration.max, max);
        assert.deepEqual(video.resolutions, resolutions);
    }
});

test("switching to MiniMax H3 replaces an unsupported 720p value with 768P", () => {
    const profile = defaultModelCapabilityConfig("minimax-video", "MiniMax-H3").video!;

    assert.deepEqual(normalizeVideoValue(profile, { seconds: "11", ratio: "16:9", resolution: "720" }), {
        seconds: "11",
        ratio: "16:9",
        resolution: "768P",
    });
});

// 视频提示词由「输入框文本 + 连线内容 + 技能上下文」合成，技能上下文预算为 32000，
// 合成结果远长于用户手输内容。默认上限过小会把正常可用的画布工作流拦在本地预检。
// 这里锁定默认值本身，避免被改回偏小值（前端放行/后端拒绝的判定必须同源）。
test("video prompt default allows a composed mtdada prompt", () => {
    assert.equal(DEFAULT_VIDEO_PROMPT_MAX_CHARS, 8000);
    for (const protocol of [undefined, "newapi", "volcengine-ark-video"]) {
        const profile = defaultModelCapabilityConfig(protocol, "test-model");
        assert.equal(profile.video!.references.promptMaxChars, DEFAULT_VIDEO_PROMPT_MAX_CHARS);
    }
});

test("raising the video default leaves text and image limits untouched", () => {
    // 只放宽视频默认值，避免顺带改变其它能力的判定口径。
    const profile = defaultModelCapabilityConfig("volcengine-ark-video", "doubao-seedance-2-0-fast-260128");
    assert.equal(profile.text!.references.promptMaxChars, 32000);
    assert.equal(profile.image!.references.promptMaxChars, 32000);
});

test("百炼 Vidu 根据型号限制参考图片与输出数量", () => {
    for (const [model, images, outputs] of [
        ["vidu/vidu-image_reference2image", 14, 1],
        ["vidu/viduq3.1-fast_reference2image", 14, 1],
        ["vidu/vidu-i2.5-fos_reference2image", 16, 10],
        ["vidu/vidu-i2.5-solis_reference2image", 16, 10],
    ] as const) {
        const profile = defaultModelCapabilityConfig("dashscope-vidu-image", model).image!;
        assert.equal(profile.references.maxImages, images);
        assert.equal(profile.maxOutputs, outputs);
        assert.equal(profile.references.maxImageBytes, 50 * 1024 * 1024);
        assert.equal(profile.size.allowCustom, false);
        assert.equal(profile.quality.supported, false);
        assert.equal(profile.references.maskSupported, false);
    }
});
