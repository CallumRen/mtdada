import { useSyncExternalStore } from "react";
import { useParams } from "react-router";
import { PencilLine } from "lucide-react";
import { useTranslation } from "react-i18next";
import { mtdadaEditLeases } from "@/services/mtdada-edit-leases";

export function useMtdadaTextLease(nodeId: string, mtdadaId?: string) {
    const params = useParams<{ id: string }>();
    const id = mtdadaId || params.id || "";
    useSyncExternalStore(mtdadaEditLeases.subscribe, mtdadaEditLeases.snapshot, () => 0);
    return {
        ...mtdadaEditLeases.state(id, nodeId),
        pending: mtdadaEditLeases.pending(id, nodeId),
        input: () => mtdadaEditLeases.input(id, nodeId),
    };
}

export function MtdadaTextLeaseIndicator({ nodeId, mtdadaId }: { nodeId: string; mtdadaId?: string }) {
    const { t } = useTranslation();
    const state = useMtdadaTextLease(nodeId, mtdadaId);
    if (!state.typing) return null;
    return (
        <span className="inline-flex max-w-full items-center gap-1 text-[var(--fs-tiny)] text-muted-foreground">
            <PencilLine className={state.typing ? "size-3 shrink-0 motion-safe:animate-pulse" : "size-3 shrink-0"} />
            <span className="truncate">{state.remote ? t("mtdadaC.textLease.remoteTyping") : t("mtdadaC.textLease.typing")}</span>
        </span>
    );
}
