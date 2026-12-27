import type { MtdadaProject } from "@/stores/mtdada/use-mtdada-store";
import type { MtdadaDrawingEngine } from "@/lib/mtdada/mtdada-drawing-engine";

export type MtdadaExportFile = {
    app: "mtdada";
    version: 3 | 4;
    exportedAt: string;
    projects: MtdadaProjectExportItem[];
};

export type MtdadaProjectExportItem = {
    project: MtdadaProject;
    files: MtdadaExportAsset[];
    drawingDocuments?: MtdadaDrawingExport[];
};

export type MtdadaDrawingExport = {
    version: 1 | 2;
    engine?: MtdadaDrawingEngine;
    drawingId: string;
    previewPath?: string;
    snapshot: unknown;
    revision: number;
    updatedAt: string;
    shapeCount: number;
    pageCount: number;
    generationRender?: {
        path: string;
        pageId: string;
        width: number;
        height: number;
        mimeType: string;
        background: "white";
    };
};

export type MtdadaExportAsset = {
    storageKey: string;
    path: string;
    mimeType: string;
    bytes: number;
};
