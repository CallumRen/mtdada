import { saveAs } from "file-saver";
import { MediaPackage, downloadName, packageSegment, referencedStorageKeys } from "@/lib/media-package";
import { loadMtdadaDrawing, loadMtdadaDrawingPreview, loadMtdadaDrawingRender } from "@/lib/mtdada/mtdada-drawing-storage";
import type { MtdadaDrawingExport, MtdadaExportFile, MtdadaProjectExportItem } from "@/types/mtdada-export";
import type { MtdadaProject } from "@/stores/mtdada/use-mtdada-store";

async function addDrawing(archive: MediaPackage, project: MtdadaProject, drawingId: string, directory: string): Promise<MtdadaDrawingExport | null> {
    const document = await loadMtdadaDrawing(project.id, drawingId);
    if (!document) return null;
    const stem = `${directory}/drawings/${packageSegment(drawingId)}`;
    const [preview, generation] = await Promise.all([loadMtdadaDrawingPreview(project.id, drawingId), loadMtdadaDrawingRender(project.id, drawingId)]);
    const saved: MtdadaDrawingExport = { ...document, drawingId };
    if (preview) {
        saved.previewPath = `${stem}.png`;
        archive.put(saved.previewPath, preview);
    }
    if (generation) {
        const { pageId, width, height, mimeType, background } = generation;
        saved.generationRender = { path: `${stem}.generation.png`, pageId, width, height, mimeType, background };
        archive.put(saved.generationRender.path, generation.blob);
    }
    archive.put(`${stem}.json`, JSON.stringify(saved));
    return saved;
}

export async function exportMtdadaProjects(projects: MtdadaProject[], fileName = "画布", options: { includeLocalDrawings?: boolean; onProgress?: (label: string) => void } = {}): Promise<void> {
    const archive = new MediaPackage();
    const items: MtdadaProjectExportItem[] = [];
    // 固定快照，避免读取素材期间的编辑改变导出清单。
    const snapshot = structuredClone(projects);
    const projectIds = new Set<string>();
    for (const project of snapshot) {
        if (projectIds.has(project.id)) throw new Error("不能重复导出同一个画布项目");
        projectIds.add(project.id);
        const directory = `projects/${packageSegment(project.id)}`;
        const label = `画布 ${items.length + 1}/${snapshot.length}`;
        const files = await archive.collect(referencedStorageKeys(project), `${directory}/files`, undefined, (completed, total) => options.onProgress?.(`${label}：正在读取素材 ${completed}/${total}…`));
        const drawingDocuments: MtdadaDrawingExport[] = [];
        if (options.includeLocalDrawings !== false) {
            const ids = new Set(project.nodes.flatMap((node) => (node.type === "drawing" && node.metadata?.drawingId ? [node.metadata.drawingId] : [])));
            for (const drawingId of ids) {
                options.onProgress?.(`${label}：正在读取绘图…`);
                const document = await addDrawing(archive, project, drawingId, directory);
                if (document) drawingDocuments.push(document);
            }
        }
        items.push({ project, files, drawingDocuments });
    }
    const manifest: MtdadaExportFile = { app: "mtdada", version: 4, exportedAt: new Date().toISOString(), projects: items };
    options.onProgress?.("正在打包 ZIP，完成后将开始下载…");
    saveAs(await archive.finish("projects.json", manifest), `${downloadName(fileName)}.zip`);
}
