export type MtdadaStarterMode = "guided" | "freeform";

export type MtdadaEmptyStateKind = "none" | "guided" | "freeform" | "linked";

export function resolveMtdadaEmptyStateKind({
    nodeCount,
    shortDramaEnabled,
    isProjectLinked,
    starterMode,
}: {
    nodeCount: number;
    shortDramaEnabled: boolean;
    isProjectLinked: boolean;
    starterMode?: MtdadaStarterMode;
}): MtdadaEmptyStateKind {
    if (nodeCount > 0) return "none";
    if (!shortDramaEnabled) return "freeform";
    if (isProjectLinked) return "linked";
    return starterMode === "freeform" ? "freeform" : "guided";
}
