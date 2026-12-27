import { translate } from "@/i18n";
import { useCallback, useEffect, useRef, useState, type Dispatch, type SetStateAction } from "react";
import { App } from "antd";

import { applyMtdadaImageRotation, commitMtdadaImageRotation, canRotateMtdadaImage, imageRotationSourceKey, type ImageRotationDirection } from "@/lib/mtdada/mtdada-image-rotation";
import { createMtdadaImageEditCopy } from "@/lib/mtdada/mtdada-image-edit-copy";
import { getActiveUserScope } from "@/lib/user-scope";
import { prepareMtdadaImageRotation } from "@/services/mtdada-image-rotation";
import type { MtdadaConnection, MtdadaNodeData } from "@/types/mtdada";

export function useMtdadaImageRotation({
    projectId,
    nodesRef,
    setNodes,
    setConnections,
    setSelectedNodeIds,
    readOnly,
}: {
    projectId: string;
    nodesRef: { current: MtdadaNodeData[] };
    setNodes: Dispatch<SetStateAction<MtdadaNodeData[]>>;
    setConnections: Dispatch<SetStateAction<MtdadaConnection[]>>;
    setSelectedNodeIds: Dispatch<SetStateAction<Set<string>>>;
    readOnly: boolean;
}) {
    const { message } = App.useApp();
    const [rotatingNodeId, setRotatingNodeId] = useState<string | null>(null);
    const busyRef = useRef(false);
    const lifetimeRef = useRef(0);
    const writableRef = useRef(!readOnly);
    writableRef.current = !readOnly;
    useEffect(() => {
        lifetimeRef.current += 1;
        return () => {
            lifetimeRef.current += 1;
        };
    }, [projectId]);

    const rotateImageNode = useCallback(
        async (nodeId: string, direction: ImageRotationDirection) => {
            const node = nodesRef.current.find((candidate) => candidate.id === nodeId);
            if (!writableRef.current || !node || !canRotateMtdadaImage(node) || busyRef.current) return;
            busyRef.current = true;
            setRotatingNodeId(nodeId);
            const lifetime = lifetimeRef.current;
            const scope = getActiveUserScope();
            const sourceKey = imageRotationSourceKey(node);
            const valid = () => lifetime === lifetimeRef.current && scope === getActiveUserScope() && writableRef.current;
            const hide = message.loading({ content: translate("mtdadaPage.rotation.rotating"), duration: 0 });
            try {
                const needsCopy = !node.metadata?.imageEditSourceNodeId && direction !== 0;
                // A new copy starts from the current visible orientation, including older rotated nodes.
                const input = needsCopy ? { ...node, metadata: { ...node.metadata, imageRotation: undefined } } : node;
                const result = await prepareMtdadaImageRotation(input, direction, valid);
                if (!result || !valid()) return;
                const latest = nodesRef.current.find((candidate) => candidate.id === nodeId);
                if (!latest || !canRotateMtdadaImage(latest) || imageRotationSourceKey(latest) !== sourceKey) {
                    message.info(translate("mtdadaPage.rotation.imageChanged"));
                    return;
                }
                if (needsCopy) {
                    const copy = createMtdadaImageEditCopy(latest, nodesRef.current);
                    if (!copy) return;
                    setNodes((current) => [...current, applyMtdadaImageRotation(copy.node, result.rotation)]);
                    setConnections((current) => [...current, copy.connection]);
                    setSelectedNodeIds(new Set([copy.node.id]));
                } else setNodes((current) => commitMtdadaImageRotation(current, nodeId, sourceKey, result.rotation));
                if (result.pendingRemoteUpload) message.warning(translate("mtdadaPage.rotation.savedLocally"));
                else message.success(needsCopy ? translate("mtdadaPage.rotation.copyCreated") : direction === 0 ? translate("mtdadaPage.rotation.copyRestored") : translate("mtdadaPage.rotation.copyRotated"));
            } catch (error) {
                if (valid()) message.error(error instanceof Error ? error.message : translate("mtdadaPage.rotation.failed"));
            } finally {
                hide();
                busyRef.current = false;
                setRotatingNodeId(null);
            }
        },
        [message, nodesRef, setNodes, setConnections, setSelectedNodeIds],
    );
    return { rotateImageNode, rotatingNodeId };
}
