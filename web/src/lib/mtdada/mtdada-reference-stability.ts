import type { MtdadaResourceReference } from "@/lib/mtdada/mtdada-resource-references";

const EMPTY_REFERENCES: MtdadaResourceReference[] = [];

export function sameMtdadaResourceReference(left: MtdadaResourceReference, right: MtdadaResourceReference) {
    if (left === right) return true;
    const leftKeys = Object.keys(left) as (keyof MtdadaResourceReference)[];
    if (leftKeys.length !== Object.keys(right).length) return false;
    return leftKeys.every((key) => left[key] === right[key]);
}

/**
 * 引用列表每次都会按画布重新生成；内容不变时沿用上一轮数组，
 * 节点 memo 才能只靠引用比较跳过渲染。
 */
export function reuseMtdadaReferenceList(previous: MtdadaResourceReference[] | undefined, next: MtdadaResourceReference[]) {
    if (!next.length) return EMPTY_REFERENCES;
    if (previous && previous.length === next.length && next.every((reference, index) => sameMtdadaResourceReference(previous[index], reference))) return previous;
    return next;
}

export function reuseMtdadaReferenceListMap(previous: ReadonlyMap<string, MtdadaResourceReference[]>, next: Map<string, MtdadaResourceReference[]>) {
    next.forEach((references, nodeId) => next.set(nodeId, reuseMtdadaReferenceList(previous.get(nodeId), references)));
    return next;
}

export function reuseMtdadaReferenceMap(previous: ReadonlyMap<string, MtdadaResourceReference>, next: Map<string, MtdadaResourceReference>) {
    next.forEach((reference, nodeId) => {
        const current = previous.get(nodeId);
        if (current && sameMtdadaResourceReference(current, reference)) next.set(nodeId, current);
    });
    return next;
}
