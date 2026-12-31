import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { moduleGroupSource } from "./helpers/module-group-source";

function source(path: string) {
    return readFileSync(resolve(import.meta.dir, path), "utf8");
}


describe("mtdada resource mention editor", () => {
    test("refreshes async reference previews even when prompt text has not changed", () => {
        const component = moduleGroupSource("components/mtdada/mtdada-resource-mention-textarea.tsx");
        const unchangedTextBranch = component.match(/if \(currentValue === value && lastRenderedValueRef.current === value\) \{([^}]+)\}/)?.[1] || "";
        expect(unchangedTextBranch).toContain("syncInlineMentionPreviews(editor, activeReferences)");
        // syncInlineMentionPreviews 随拆分移到 mtdada-mention-chips.tsx；只截取该函数本体做断言。
        const chips = source("../src/components/mtdada/mtdada-mention-chips.tsx");
        const syncStart = chips.indexOf("function syncInlineMentionPreviews(");
        const sync = chips.slice(syncStart, chips.indexOf("\n}\n", syncStart) + 2);
        expect(sync).toContain('byId.get(chip.dataset.mentionReferenceId || "")');
        expect(sync).toContain('preview.getAttribute("src") !== src');
        expect(sync).toContain("preview.replaceWith(createInlinePreview(reference))");
        expect(sync).not.toContain("replaceChildren");
        expect(sync).not.toContain("onChange(");
    });

    test("uses stable component classes for inline media references", () => {
        const component = moduleGroupSource("components/mtdada/mtdada-resource-mention-textarea.tsx");

        expect(component).toContain("chip.className = `mtdada-resource-inline-mention");
        expect(component).toContain("mtdada-resource-inline-preview is-${reference.kind}");
        expect(component).not.toContain("size-[1.18em]");
    });

    test("clamps native media dimensions so video previews cannot cover prompt text", () => {
        const css = source("../src/styles/globals.css");
        const previewRule = css.match(/\.mtdada-resource-inline-preview \{[^}]+}/)?.[0] || "";

        expect(previewRule).toContain("width: var(--mtdada-mention-chip-preview-size)");
        expect(previewRule).toContain("min-width: var(--mtdada-mention-chip-preview-size)");
        expect(previewRule).toContain("max-width: var(--mtdada-mention-chip-preview-size)");
        expect(previewRule).toContain("height: var(--mtdada-mention-chip-preview-size)");
        expect(previewRule).toContain("flex: 0 0 var(--mtdada-mention-chip-preview-size)");
        expect(previewRule).toContain("object-fit: cover");
    });

    test("exposes inline image references as replacement drop targets", () => {
        const component = moduleGroupSource("components/mtdada/mtdada-resource-mention-textarea.tsx");
        const css = source("../src/styles/globals.css");

        expect(component).toContain("activeDropReferenceId?: string | null");
        expect(component).toContain("onReferenceFilesDrop?:");
        expect(component).toContain("chip.dataset.mentionReferenceId = reference.id");
        expect(component).toContain('chip.classList.toggle("is-replace-target"');
        expect(component).toContain("onReferenceFilesDrop(reference, files)");
        expect(css).toContain(".mtdada-resource-inline-mention.is-replace-target");
        expect(css).toContain('content: "替换"');
    });

    test("resolves storage-backed previews and renders a visible loading spinner", () => {
        const editor = moduleGroupSource("components/mtdada/mtdada-resource-mention-textarea.tsx");
        const panel = moduleGroupSource("components/mtdada/mtdada-node-prompt-panel.tsx");
        const configComposer = source("../src/components/mtdada/mtdada-config-composer.tsx");
        const project = moduleGroupSource("pages/mtdada/project.tsx");

        expect(editor).toContain("useResolvedMtdadaResourceReferences");
        expect(panel).toContain("<LoaderCircle className=");
        expect(panel).toContain("animate-spin motion-reduce:animate-none");
        expect(panel).not.toContain("isRunning ? theme.accent.danger");
        expect(configComposer).toContain("MtdadaResourceMentionTextarea");
        expect(configComposer).toContain("composerReferences(inputs)");
        expect(configComposer).not.toContain("contentEditable");
        expect(project).not.toContain("removeMtdadaResourceMention");
    });

    test("keeps editable mention prompts separate from normalized generation prompts", () => {
        const imageExecutor = source("../src/pages/mtdada/mtdada-image-generation-executor.ts");
        const mediaExecutors = source("../src/pages/mtdada/mtdada-media-generation-executors.ts");
        const textExecutor = source("../src/pages/mtdada/mtdada-text-generation-executor.ts");
        const generationExecutor = source("../src/pages/mtdada/use-mtdada-generation-executor.ts");

        expect(imageExecutor.match(/mtdadaGenerationPromptMetadata\(prompt, effectivePrompt\)/g)?.length).toBeGreaterThanOrEqual(3);
        expect(imageExecutor).toContain("imageBatchExpanded: count > 1 ? true : undefined");
        expect(imageExecutor).toContain("imageGenerationReferenceConnections");
        expect(imageExecutor).toContain("retireImageBatchChildren");
        expect(mediaExecutors.match(/mtdadaGenerationPromptMetadata\(prompt, effectivePrompt\)/g)?.length).toBe(2);
        expect(textExecutor.match(/mtdadaGenerationPromptMetadata\(prompt, effectivePrompt\)/g)?.length).toBe(2);
        expect(generationExecutor).toContain("composerContent: prompt");
        expect(generationExecutor).toContain("mtdadaGenerationPromptMetadata(prompt, statusPrompt)");
    });

    test("anchors the mention menu to the caret instead of the textarea edge", () => {
        const component = moduleGroupSource("components/mtdada/mtdada-resource-mention-textarea.tsx");

        expect(component).toContain("cursorOffset={mention.end}");
        expect(component).toContain("mentionCaretRect(anchor, cursorOffset)");
        expect(component).toContain("textareaCaretRect(anchor, cursorOffset)");
        expect(component).toContain('transform: position.showAbove ? "translateY(-100%)" : undefined');
        expect(component).toContain('window.addEventListener("scroll", updatePosition, true)');
    });
});
