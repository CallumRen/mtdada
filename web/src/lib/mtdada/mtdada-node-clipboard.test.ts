import assert from "node:assert/strict";
import test from "node:test";

import { mtdadaNodesClipboardHtml, mtdadaNodesClipboardMarker, mtdadaNodesClipboardPlainText, extractMtdadaNodesMarker, isMtdadaNodesClipboardPlainText } from "./mtdada-node-clipboard";

test("plain text is the brand sentence, not the internal marker", () => {
    assert.equal(mtdadaNodesClipboardPlainText("马蹄哒哒"), "当前内容只能在马蹄哒哒画布中粘贴，如需复制图片，请使用右键菜单中“复制为图片”");
    assert.equal(mtdadaNodesClipboardPlainText(" 某品牌 "), "当前内容只能在某品牌画布中粘贴，如需复制图片，请使用右键菜单中“复制为图片”");
    assert.equal(mtdadaNodesClipboardPlainText(""), "当前内容只能在马蹄哒哒画布中粘贴，如需复制图片，请使用右键菜单中“复制为图片”");
});

test("marker round-trips through custom format and html comment", () => {
    const marker = mtdadaNodesClipboardMarker(3, 123);
    assert.equal(marker, "mtdada-nodes:123:3");
    assert.equal(extractMtdadaNodesMarker({ custom: marker }), marker);
    assert.equal(extractMtdadaNodesMarker({ html: mtdadaNodesClipboardHtml(marker, mtdadaNodesClipboardPlainText("马蹄哒哒")) }), marker);
    assert.equal(extractMtdadaNodesMarker({ plain: marker }), marker);
    assert.equal(extractMtdadaNodesMarker({ plain: mtdadaNodesClipboardPlainText("马蹄哒哒") }), null);
});

test("plain text recognition covers sentence and legacy marker", () => {
    assert.equal(isMtdadaNodesClipboardPlainText("当前内容只能在马蹄哒哒画布中粘贴，如需复制图片，请使用右键菜单中“复制为图片”"), true);
    assert.equal(isMtdadaNodesClipboardPlainText("当前复制的内容只能在马蹄哒哒画布中识别"), true);
    assert.equal(isMtdadaNodesClipboardPlainText("mtdada-nodes:1:1"), true);
    assert.equal(isMtdadaNodesClipboardPlainText("普通文本"), false);
});
