import assert from "node:assert/strict";
import test from "node:test";

// @ts-expect-error -- Node 原生 TypeScript 测试运行器需要保留扩展名。
import { MTDADA_EMPTY_VIEWPORT_NOTICE_DELAY_MS, isMtdadaViewportEmpty, nearestMtdadaNodeToViewport, nextMtdadaEmptyViewportNoticeState } from "./mtdada-empty-viewport.ts";

const size = { width: 1000, height: 800 };
const node = (id: string, x: number, y: number, width = 200, height = 100) => ({ id, position: { x, y }, width, height }) as never;

test("视口内有节点相交时不算空视图，完全移开才算", () => {
    const nodes = [node("a", 0, 0)];
    assert.equal(isMtdadaViewportEmpty(nodes, { x: 0, y: 0, k: 1 }, size), false);
    assert.equal(isMtdadaViewportEmpty(nodes, { x: -5000, y: 0, k: 1 }, size), true);
    // 节点边缘刚好贴着视口边缘不算可见。
    assert.equal(isMtdadaViewportEmpty(nodes, { x: -1000, y: 0, k: 1 }, size), true);
});

test("画布本身没有节点时不提醒", () => {
    assert.equal(isMtdadaViewportEmpty([], { x: -5000, y: -5000, k: 1 }, size), false);
    assert.equal(nearestMtdadaNodeToViewport([], { x: 0, y: 0, k: 1 }, size), null);
});

test("返回最近节点按节点中心到视口中心距离", () => {
    const nodes = [node("far", -3000, 0), node("near", 2000, 300), node("mid", 0, -2500)];
    // 视口中心在画布坐标 (500, 400)。
    assert.equal(nearestMtdadaNodeToViewport(nodes, { x: 0, y: 0, k: 1 }, size)?.id, "near");
});

test("空视图停留 0.2 秒后才提醒，路过不弹", () => {
    assert.equal(MTDADA_EMPTY_VIEWPORT_NOTICE_DELAY_MS, 200);
    let state = nextMtdadaEmptyViewportNoticeState("hidden", true, false);
    assert.equal(state, "pending");
    // 0.2 秒内离开空视图：取消，不弹。
    state = nextMtdadaEmptyViewportNoticeState(state, false, false);
    assert.equal(state, "hidden");
    // 停留满延迟：弹出。
    state = nextMtdadaEmptyViewportNoticeState("hidden", true, false);
    state = nextMtdadaEmptyViewportNoticeState(state, true, true);
    assert.equal(state, "shown");
});

test("关闭后本次空视图不再弹，再次进入空视图才弹", () => {
    let state = nextMtdadaEmptyViewportNoticeState("dismissed", true, true);
    assert.equal(state, "dismissed");
    state = nextMtdadaEmptyViewportNoticeState(state, false, false);
    assert.equal(state, "hidden");
    state = nextMtdadaEmptyViewportNoticeState(state, true, false);
    assert.equal(state, "pending");
    state = nextMtdadaEmptyViewportNoticeState(state, true, true);
    assert.equal(state, "shown");
});
