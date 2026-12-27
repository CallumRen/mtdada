import type { MtdadaDrawingRenderDraft } from "@/lib/mtdada/mtdada-drawing-storage";

export type MtdadaDrawingEditorHandle = {
    createSave: () => Promise<{
        snapshot: unknown;
        preview: Blob | null;
        render: MtdadaDrawingRenderDraft | null;
    }>;
};

export type MtdadaDrawingEditorProps = {
    snapshot: unknown;
    colorScheme: "light" | "dark";
    onReady: () => void;
};
