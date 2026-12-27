import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const source = readFileSync(resolve(import.meta.dir, "../src/components/mtdada/mtdada-prompt-optimizer-drawer.tsx"), "utf8");

describe("prompt optimizer drawer instance isolation", () => {
    test("resolves the popover from the current drawer content instead of the first global match", () => {
        expect(source).toContain("const contentRef = useRef<HTMLDivElement | null>(null);");
        expect(source).toContain('contentRef.current?.closest<HTMLElement>(".mtdada-prompt-optimizer-popover")');
        expect(source).toContain('<div ref={contentRef} className={`mtdada-prompt-optimizer-panel');
        expect(source).not.toContain('document.querySelector<HTMLElement>(".mtdada-prompt-optimizer-popover")');
    });
});
