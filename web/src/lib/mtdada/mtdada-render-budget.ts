export const MTDADA_MAX_RENDERED_NODES = 720;
export const MTDADA_MAX_RENDERED_CONNECTIONS = 5000;

export function mtdadaNodeRenderPadding(previouslyRendered: boolean) {
    return previouslyRendered ? 384 : 192;
}

export function mtdadaNodeRenderBudget(scale: number) {
    if (scale < 0.14) return 280;
    if (scale < 0.28) return 420;
    return MTDADA_MAX_RENDERED_NODES;
}
