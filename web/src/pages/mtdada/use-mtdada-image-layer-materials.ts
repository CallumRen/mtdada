import { translate } from "@/i18n";
import { useCallback, useEffect, useRef, type Dispatch, type SetStateAction } from "react";
import { nanoid } from "nanoid";
import { MtdadaNodeType, type MtdadaConnection, type MtdadaNodeData } from "@/types/mtdada";
import { imageMetadata } from "@/lib/mtdada/mtdada-generation-task-sync";
import { findAvailableGenerationGroupPosition, imageGenerationChildPosition, imageGenerationGroupSize } from "@/lib/mtdada/mtdada-generation-layout";
import { fitImageMaterialNodeSize } from "@/lib/mtdada/mtdada-node-size";
import { cropImageLayerMaterial } from "@/services/mtdada-image-layer-source";
import { uploadImage } from "@/services/image-storage";
import { ensureMtdadaNodeAsset } from "@/services/project-asset-sync";

export function useMtdadaImageLayerMaterials({
    projectId,
    domainProjectId,
    enabled,
    nodes,
    nodesRef,
    setNodes,
    setConnections,
}: {
    projectId: string;
    domainProjectId?: string;
    enabled: boolean;
    nodes: MtdadaNodeData[];
    nodesRef: { current: MtdadaNodeData[] };
    setNodes: Dispatch<SetStateAction<MtdadaNodeData[]>>;
    setConnections: Dispatch<SetStateAction<MtdadaConnection[]>>;
}) {
    const jobs = useRef(new Set<string>());
    const epoch = useRef(0);
    useEffect(() => {
        epoch.current++;
        jobs.current.clear();
        return () => {
            epoch.current++;
        };
    }, [projectId]);
    const extractLayerMaterials = useCallback(
        async (root: MtdadaNodeData) => {
            if (!enabled || jobs.current.has(root.id)) return;
            const group = root.metadata?.imageLayerGroup;
            if (!group) return;
            const children = group.layers
                .map((layer) => nodesRef.current.find((node) => node.id === layer.nodeId))
                .filter((node): node is MtdadaNodeData => Boolean(node?.metadata?.content && node.metadata.status === "success" && node.metadata.imageLayer?.kind !== "base"));
            if (!children.length) {
                setNodes((current) =>
                    current.map((node) =>
                        node.id === root.id ? { ...node, metadata: { ...node.metadata, imageLayerMaterials: { ...node.metadata?.imageLayerMaterials, status: "error", error: translate("mtdadaPage.layerMaterials.noAcceptedLayers") } } } : node,
                    ),
                );
                return;
            }
            const scope = epoch.current;
            jobs.current.add(root.id);
            setNodes((current) => current.map((node) => (node.id === root.id ? { ...node, metadata: { ...node.metadata, imageLayerMaterials: { ...node.metadata?.imageLayerMaterials, status: "loading", error: undefined } } } : node)));
            const active = () => scope === epoch.current && nodesRef.current.some((node) => node.id === root.id);
            try {
                const materials: MtdadaNodeData[] = [];
                const groupId = nanoid();
                const errors: string[] = [];
                // 每次只解码一个完整图层，限制浏览器内存占用，不调用模型。
                for (const child of children) {
                    if (!active()) return;
                    try {
                        const cropped = await cropImageLayerMaterial({ dataUrl: child.metadata!.content!, storageKey: child.metadata?.storageKey });
                        const image = await uploadImage(cropped.dataUrl);
                        if (image.pendingRemoteUpload) throw new Error(translate("mtdadaPage.layerMaterials.notSavedToServer"));
                        if (!active()) return;
                        const size = fitImageMaterialNodeSize(image.width, image.height);
                        const material: MtdadaNodeData = {
                            id: nanoid(),
                            type: MtdadaNodeType.Image,
                            title: translate("mtdadaPage.layerMaterials.titleMaterial", { title: child.title || translate("mtdadaPage.common.layer") }),
                            position: { x: 0, y: 0 },
                            ...size,
                            metadata: { ...imageMetadata(image), batchRootId: groupId, imageLayerMaterial: { sourceLayerId: child.id, sourceGroupId: root.id, bounds: cropped.bounds } },
                        };
                        try {
                            const asset = await ensureMtdadaNodeAsset({ mtdadaId: projectId, domainProjectId, node: material, source: "mtdada-manual" });
                            material.metadata!.assetId = asset.assetId;
                        } catch (error) {
                            errors.push(translate("mtdadaPage.common.assetWriteFailed", { error: error instanceof Error ? error.message : translate("mtdadaPage.common.unknownError") }));
                        }
                        materials.push(material);
                    } catch (error) {
                        errors.push(translate("mtdadaPage.layerMaterials.layerError", { title: child.title || translate("mtdadaPage.common.layer"), error: error instanceof Error ? error.message : translate("mtdadaPage.layerMaterials.extractFailed") }));
                    }
                }
                if (!active()) return;
                if (!materials.length) throw new Error(errors.join("；") || translate("mtdadaPage.layerMaterials.noMaterials"));
                // 编辑或删除后的旧异步结果不能作为当前图层的素材显示。
                const live = nodesRef.current.find((node) => node.id === root.id);
                if (
                    children.some((child) => !nodesRef.current.some((node) => node.id === child.id && node.metadata?.content === child.metadata?.content && node.metadata?.storageKey === child.metadata?.storageKey)) ||
                    live?.metadata?.imageLayerGroup?.layers.map((layer) => layer.nodeId).join() !== group.layers.map((layer) => layer.nodeId).join()
                )
                    throw new Error(translate("mtdadaPage.layerMaterials.layersChanged"));
                const cell = { width: Math.max(...materials.map((node) => node.width)), height: Math.max(...materials.map((node) => node.height)) };
                const position = findAvailableGenerationGroupPosition(nodesRef.current, { x: root.position.x + root.width + 96, y: root.position.y }, imageGenerationGroupSize(cell, cell, materials.length));
                materials.forEach((node, index) => {
                    node.position = imageGenerationChildPosition(position, cell.width, cell, index);
                });
                const materialRoot: MtdadaNodeData = {
                    id: groupId,
                    type: MtdadaNodeType.Image,
                    title: translate("mtdadaPage.layerMaterials.titleGroup", { count: materials.length }),
                    position,
                    width: materials[0].width,
                    height: materials[0].height,
                    metadata: {
                        ...imageMetadata({
                            url: materials[0].metadata!.content!,
                            storageKey: materials[0].metadata!.storageKey!,
                            width: materials[0].metadata!.naturalWidth!,
                            height: materials[0].metadata!.naturalHeight!,
                            bytes: materials[0].metadata!.bytes!,
                            mimeType: "image/png",
                        }),
                        isBatchRoot: true,
                        imageBatchExpanded: false,
                        batchChildIds: materials.map((node) => node.id),
                        primaryImageId: materials[0].id,
                    },
                };
                setNodes((current) => [
                    ...current.map((node): MtdadaNodeData =>
                        node.id === root.id ? { ...node, metadata: { ...node.metadata, imageLayerMaterials: { ...node.metadata?.imageLayerMaterials, status: "ready", groupId, ...(errors.length ? { error: errors.join("；") } : {}) } } } : node,
                    ),
                    materialRoot,
                    ...materials,
                ]);
                setConnections((current) => [...current, { id: nanoid(), fromNodeId: root.id, toNodeId: groupId }, ...materials.map((node) => ({ id: nanoid(), fromNodeId: groupId, toNodeId: node.id }))]);
            } catch (error) {
                if (active())
                    setNodes((current) =>
                        current.map((node) =>
                            node.id === root.id
                                ? {
                                      ...node,
                                      metadata: { ...node.metadata, imageLayerMaterials: { ...node.metadata?.imageLayerMaterials, status: "error", error: error instanceof Error ? error.message : translate("mtdadaPage.layerMaterials.materialsFailed") } },
                                  }
                                : node,
                        ),
                    );
            } finally {
                if (scope === epoch.current) jobs.current.delete(root.id);
            }
        },
        [domainProjectId, enabled, nodesRef, projectId, setConnections, setNodes],
    );
    useEffect(() => {
        if (!enabled) return;
        for (const node of nodes)
            if (node.metadata?.imageLayerMaterials?.auto && !node.metadata.imageLayerMaterials.status && node.metadata.imageLayerGroup?.compositeStatus === "ready" && node.metadata.status !== "loading") void extractLayerMaterials(node);
    }, [enabled, extractLayerMaterials, nodes]);
    return extractLayerMaterials;
}
