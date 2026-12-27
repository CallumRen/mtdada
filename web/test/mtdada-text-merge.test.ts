import { expect, test } from "bun:test";
import { mtdadaTextEdits, mergeMtdadaRichText, mergeMtdadaText } from "../src/lib/mtdada/mtdada-text-merge";

test("same-position typing keeps committed text followed by competing input", () => {
    expect(mergeMtdadaText("镜头：", "镜头：推近", "镜头：升格")).toBe("镜头：推近升格");
    expect(mergeMtdadaText("", "A", "B")).toBe("AB");
    expect(mergeMtdadaText("hello", "hello!", "hello!")).toBe("hello!");
});

test("multiple edits and concurrent deletions do not remove the other device's insertion", () => {
    expect(mergeMtdadaText("abcdef", "aBcdeF", "abCdEf")).toBe("aBCdEF");
    expect(mergeMtdadaText("abcdef", "abXYcdef", "af")).toBe("aXYf");
    expect(mergeMtdadaText("abc", "aRc", "aLc")).toBe("aRLc");
    expect(mergeMtdadaText("abc", "ac", "ac")).toBe("ac");
    expect(mergeMtdadaText("Original prompt", "Remote prompt", "Local prompt")).toBe("RemoteLocal prompt");
    expect(mergeMtdadaText("Original prompt", "Remote prompt", "Local! prompt")).toBe("RemoteLocal! prompt");
});

test("emoji replacements keep complete Unicode characters", () => {
    expect(mergeMtdadaText("🍎", "🍏", "🍊")).toBe("🍏🍊");
    expect(mergeMtdadaText("x😀y", "x😄y", "x😃y")).toBe("x😄😃y");
});

test("a pending draft merged against an advanced baseline does not duplicate remote text", () => {
    const merged = mergeMtdadaText("", "A", "B");
    expect(merged).toBe("AB");
    expect(mergeMtdadaText("A", "AC", merged + "D")).toBe("ACBD");
    expect(mergeMtdadaText("AC", "AC", "ACBD")).toBe("ACBD");
});

test("large documents keep distant modifications and diff applies exactly", () => {
    const base = "0123456789\n".repeat(10000);
    const remote = base.slice(0, 5) + "甲" + base.slice(5);
    const local = base.slice(0, -5) + "乙" + base.slice(-5);
    expect(mergeMtdadaText(base, remote, local)).toBe(remote.slice(0, -5) + "乙" + remote.slice(-5));
    for (const [before, after] of [["🍎🍏😀", "🍋🍏😃"], ["abcdef", "aBcdeF"], ["", "abc"], ["abc", ""]]) {
        let applied = before!;
        for (const edit of mtdadaTextEdits(before!, after!).reverse()) applied = applied.slice(0, edit.from) + edit.insert + applied.slice(edit.to);
        expect(applied).toBe(after!);
    }
});

const rich = (text: string, marks: { type: string }[] = []) => ({ type: "doc", content: [{ type: "paragraph", content: text ? [{ type: "text", text, ...(marks.length ? { marks } : {}) }] : [] }] });

test("rich text concurrent typing retains text, structure and both insertions' formatting", () => {
    const merged = mergeMtdadaRichText(rich(""), rich("甲", [{ type: "bold" }]), rich("乙", [{ type: "italic" }]));
    expect(merged.content).toBe("甲乙");
    expect(merged.richText).toMatchObject({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "甲", marks: [{ type: "bold" }] }, { type: "text", text: "乙", marks: [{ type: "italic" }] }] }] });
});

test("rich text local deletion preserves concurrent inserted text and remote formatting", () => {
    const merged = mergeMtdadaRichText(rich("abcdef"), rich("abXYcdef", [{ type: "bold" }]), rich("af"));
    expect(merged.content).toBe("aXYf");
    expect(merged.richText).toMatchObject(rich("aXYf", [{ type: "bold" }]));
});

test("independent mark edits merge without duplicating unchanged text", () => {
    const merged = mergeMtdadaRichText(rich("abc"), rich("abc", [{ type: "bold" }]), rich("abc", [{ type: "italic" }]));
    expect(merged.content).toBe("abc");
    expect(merged.richText).toMatchObject(rich("abc", [{ type: "bold" }, { type: "italic" }]));
});

test("rich text emoji replacements and paragraph additions preserve valid documents", () => {
    expect(mergeMtdadaRichText(rich("x😀y"), rich("x😄y"), rich("x😃y")).content).toBe("x😄😃y");
    const base = rich("start");
    const remote = { ...base, content: [...base.content, ...rich("甲").content] };
    const local = { ...base, content: [...base.content, ...rich("乙").content] };
    expect(mergeMtdadaRichText(base, remote, local).content).toBe("start\n甲\n乙");
});

test("local block formatting survives a remote text insertion", () => {
    const local = { type: "doc", content: [{ ...rich("abc").content[0], attrs: { textAlign: "center" } }] };
    expect(mergeMtdadaRichText(rich("abc"), rich("abc远"), local).richText).toMatchObject({ content: [{ attrs: { textAlign: "center" } }] });
});
