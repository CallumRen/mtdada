import { applyMtdadaConnectionPromptSync, buildMtdadaNodeMentionReferenceMap, buildMtdadaResourceReferences, type MtdadaResourceKind } from "./mtdada-resource-references";
import { MtdadaNodeType, type MtdadaConnection, type MtdadaNodeData, type MtdadaNodeTypeId } from "@/types/mtdada";

export function getDisallowedMtdadaReferenceTypes(targetType: MtdadaNodeTypeId) {
    switch (targetType) {
        case MtdadaNodeType.Image:
            return [MtdadaNodeType.Video, MtdadaNodeType.Audio];
        case MtdadaNodeType.Audio:
            return [MtdadaNodeType.Image, MtdadaNodeType.Video];
        default:
            return [];
    }
}

export function isMtdadaReferenceTypeAllowed(disallowedTypes: readonly MtdadaNodeTypeId[], kind: MtdadaResourceKind) {
    return !disallowedTypes.some((type) => type === kind);
}

export function mtdadaResourceMentionConfigId(nodes: MtdadaNodeData[], connections: MtdadaConnection[], targetId: string) {
    return connections.find((edge) => edge.fromNodeId === targetId && nodes.find((node) => node.id === edge.toNodeId)?.type === MtdadaNodeType.Config)?.toNodeId;
}

export function mtdadaResourceMentionReceiverId(nodes: MtdadaNodeData[], connections: MtdadaConnection[], targetId: string) {
    const configId = mtdadaResourceMentionConfigId(nodes, connections, targetId);
    if (!configId) return targetId;
    const configNode = nodes.find((node) => node.id === configId);
    const configReferences = configNode && buildMtdadaNodeMentionReferenceMap(nodes, connections, [configNode]).get(configId);
    return configReferences?.some((reference) => reference.nodeId !== targetId) ? configId : targetId;
}

export function mtdadaReferenceCycleNodeIds(connections: MtdadaConnection[], receiverId: string) {
    const outgoing = new Map<string, string[]>();
    for (const { fromNodeId, toNodeId } of connections) {
        const targets = outgoing.get(fromNodeId);
        if (targets) targets.push(toNodeId);
        else outgoing.set(fromNodeId, [toNodeId]);
    }
    const pending = [receiverId];
    const visited = new Set<string>();
    while (pending.length) {
        const id = pending.pop()!;
        if (visited.has(id)) continue;
        visited.add(id);
        for (const targetId of outgoing.get(id) ?? []) pending.push(targetId);
    }
    return visited;
}

export function connectMtdadaResourceMention(nodes: MtdadaNodeData[], connections: MtdadaConnection[], targetId: string, sourceId: string, connectionId: string) {
    const target = nodes.find((node) => node.id === targetId);
    const source = buildMtdadaResourceReferences(nodes, connections).find((reference) => reference.nodeId === sourceId);
    if (!target || !source || sourceId === targetId || target.metadata?.locked) throw new Error("无法引用该素材节点");
    if (!isMtdadaReferenceTypeAllowed(getDisallowedMtdadaReferenceTypes(target.type), source.kind)) throw new Error("当前节点类型不支持该参考素材");
    const receiverId = mtdadaResourceMentionReceiverId(nodes, connections, targetId);
    if (nodes.find((node) => node.id === receiverId)?.metadata?.locked) throw new Error("无法修改锁定节点的引用");
    if (mtdadaReferenceCycleNodeIds(connections, receiverId).has(sourceId)) throw new Error("该引用会形成循环连线");
    const nextConnections = connections.some((edge) => edge.fromNodeId === sourceId && edge.toNodeId === receiverId) ? connections : [...connections, { id: connectionId, fromNodeId: sourceId, toNodeId: receiverId }];
    const nextNodes = applyMtdadaConnectionPromptSync(nodes, connections, nodes, nextConnections);
    const reference = buildMtdadaNodeMentionReferenceMap(nextNodes, nextConnections)
        .get(targetId)
        ?.find((item) => item.nodeId === sourceId);
    if (!reference) throw new Error("素材引用未建立");
    return { nodes: nextNodes, connections: nextConnections, reference };
}
