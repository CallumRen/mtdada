import { useMemo, useRef, useState } from "react";
import { Button } from "antd";
import { useTranslation } from "react-i18next";
import { X } from "lucide-react";
import { mtdadaThemes } from "@/lib/mtdada-theme";
import { isMtdadaWorkflowProvider } from "@/lib/mtdada/mtdada-workflow";
import { useActiveTheme } from "@/stores/mtdada/use-mtdada-theme-store";
import { useMtdadaPromptPreferencesStore } from "@/stores/mtdada/use-mtdada-prompt-preferences-store";
import { MtdadaPromptFontSizeControl } from "./mtdada-prompt-font-size-control";
import type { MtdadaResourceReference } from "@/lib/mtdada/mtdada-resource-references";
import type { MtdadaGenerationMode, MtdadaNodeMetadata, MtdadaWorkspaceMode } from "@/types/mtdada";
import { normalizeGenerationNodeMentionTokens, type NodeGenerationInput } from "./mtdada-node-generation";
import { MtdadaPresetPicker, type MtdadaPromptPreset } from "./mtdada-preset-picker";
import { MtdadaVideoPromptTools } from "./mtdada-video-prompt-tools";
import { MtdadaResourceMentionTextarea } from "./mtdada-resource-mention-textarea";
import { getEditableSelection, setEditableSelection } from "./mtdada-mention-editable";
import { composerReferences, insertComposerPreset } from "./mtdada-composer-references";

type ComposerProps = {
    nodeId: string;
    mtdadaId: string;
    value: string;
    inputs: NodeGenerationInput[];
    skillReferences?: MtdadaResourceReference[];
    generationMode?: MtdadaGenerationMode;
    metadata?: MtdadaNodeMetadata;
    onChange: (value: string) => boolean | void;
    onMetadataChange?: (patch: Partial<MtdadaNodeMetadata>) => void;
    onClose: () => void;
    workspaceMode?: MtdadaWorkspaceMode;
};

export function MtdadaConfigComposer({ nodeId, mtdadaId, value, inputs, skillReferences = [], generationMode = "image", metadata, onChange, onMetadataChange, onClose, workspaceMode = "professional" }: ComposerProps) {
    const { t } = useTranslation();
    const readOnly = Boolean(metadata?.locked);
    const fontSize = useMtdadaPromptPreferencesStore((state) => state.fontSize);
    const theme = mtdadaThemes[useActiveTheme()];
    const container = useRef<HTMLDivElement>(null);
    const caret = useRef<{ start: number; end: number } | null>(null);
    const [presetsOpen, setPresetsOpen] = useState(false);
    const references = useMemo(() => composerReferences(inputs, skillReferences), [inputs, skillReferences]);
    const prompt = useMemo(() => normalizeGenerationNodeMentionTokens(value, inputs), [value, inputs]);
    const simple = workspaceMode === "simple";
    const workflow = generationMode === "video" && isMtdadaWorkflowProvider(metadata);
    const updatePrompt = (next: string) => {
        if (readOnly) return false;
        if (next === prompt) return true;
        return onChange(next);
    };

    const rememberCaret = () => {
        const editor = container.current?.querySelector<HTMLElement>("[contenteditable='true'],textarea");
        caret.current = editor instanceof HTMLTextAreaElement ? { start: editor.selectionStart, end: editor.selectionEnd } : getEditableSelection(editor || null);
    };
    const insertPreset = (preset: MtdadaPromptPreset) => {
        const position = caret.current || { start: prompt.length, end: prompt.length };
        const next = insertComposerPreset(prompt, position.start, position.end, preset.prompt);
        if (updatePrompt(next.text) === false) return;
        setPresetsOpen(false);
        requestAnimationFrame(() => {
            const editor = container.current?.querySelector<HTMLElement>("[contenteditable='true'],textarea");
            editor?.focus();
            if (editor instanceof HTMLTextAreaElement) editor.setSelectionRange(next.caret, next.caret);
            else if (editor) setEditableSelection(editor, next.caret);
        });
    };
    const frameOptions = references.filter((ref) => ref.kind === "image" && ref.previewUrl).map((ref) => ({ nodeId: ref.nodeId, label: ref.label, title: ref.title, previewUrl: ref.previewUrl }));
    return (
        <section
            data-mtdada-no-zoom
            className="mtdada-config-composer rounded-xl bg-surface-active p-4"
            style={{ background: theme.spatial.elevated, color: theme.node.text }}
            onPointerDown={(event) => event.stopPropagation()}
            onMouseDown={(event) => event.stopPropagation()}
            onWheel={(event) => event.stopPropagation()}
        >
            <header className="mb-3 flex items-start justify-between gap-3">
                <div className="min-w-0">
                    <h3 className="text-xs font-semibold">{simple ? t("mtdadaA.configComposer.quickTitle") : t("mtdadaA.configComposer.assembleTitle")}</h3>
                    <p className="mt-1 text-xs opacity-60">{workflow ? t("mtdadaA.configComposer.workflowHint") : t("mtdadaA.configComposer.mentionHint")}</p>
                </div>
                <div className="flex shrink-0 items-center gap-1">
                    <MtdadaPromptFontSizeControl />
                    {!simple ? <MtdadaPresetPicker mode={generationMode} skillReferences={skillReferences} open={presetsOpen} onOpenChange={setPresetsOpen} onSelect={insertPreset} /> : null}
                    <Button size="small" type="text" aria-label={t("mtdadaA.configComposer.close")} icon={<X className="size-4" />} onClick={onClose} />
                </div>
            </header>
            {generationMode === "video" && onMetadataChange && !simple ? (
                <div className="mb-3">
                    <MtdadaVideoPromptTools
                        metadata={metadata}
                        frameOptions={frameOptions}
                        referenceMode={workflow ? "all" : "frames"}
                        referenceSummary={{
                            imageCount: inputs.filter((input) => input.type === "image" || input.type === "character").length,
                            videoCount: inputs.filter((input) => input.type === "video").length,
                            audioCount: inputs.filter((input) => input.type === "audio").length,
                        }}
                        onMetadataChange={onMetadataChange}
                    />
                </div>
            ) : null}
            <div
                ref={container}
                className="mtdada-config-composer-editor rounded-lg"
                style={{ background: theme.node.fill, height: Math.max(160, Math.ceil(fontSize * 1.6) * 6 + 24), maxHeight: "min(42vh,360px)" }}
                onBlurCapture={rememberCaret}
                onKeyUpCapture={rememberCaret}
                onPointerUpCapture={rememberCaret}
            >
                <MtdadaResourceMentionTextarea
                    aria-label={t("mtdadaA.configComposer.editorLabel")}
                    value={prompt}
                    references={references}
                    readOnly={readOnly}
                    onChange={updatePrompt}
                    sendOnEnter={false}
                    placeholder={t("mtdadaA.configComposer.placeholder")}
                    className="min-h-40 max-h-[min(42vh,360px)] w-full px-4 py-3"
                    style={{ fontSize, lineHeight: 1.6 }}
                    onKeyDown={(event) => {
                        event.stopPropagation();
                        if (!readOnly && event.key === "/" && !simple && !event.nativeEvent.isComposing)
                            requestAnimationFrame(() => {
                                rememberCaret();
                                setPresetsOpen(true);
                            });
                    }}
                />
            </div>
        </section>
    );
}
