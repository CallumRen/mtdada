import { useTranslation } from "react-i18next";
import { CloudCheck, LoaderCircle } from "lucide-react";
import { useSyncProgressStore } from "@/stores/use-sync-progress-store";
import "./mtdada-sync-status.css";

export function MtdadaSyncStatus({ projectId }: { projectId: string }) {
    const { t } = useTranslation();
    const progress = useSyncProgressStore((state) => state.syncingProjects[projectId]);
    const saving = progress?.phase === "pending" || progress?.phase === "saving" || progress?.phase === "uploading" || progress?.localPhase === "pending" || progress?.localPhase === "error" || progress?.phase === "error" || Boolean(progress?.errorKind);
    const tone = saving ? "pending" : progress?.phase === "done" ? "done" : "idle";
    const label = saving ? t("mtdadaPage.syncStatus.syncing") : progress?.phase === "done" ? t("mtdadaPage.syncStatus.synced") : t("mtdadaPage.syncStatus.notSynced");
    return (
        <span className={`mtdada-sync-status-trigger mtdada-sync-status-trigger--${tone} inline-flex size-8 items-center justify-center rounded-full`} role="status" aria-label={label} title={label}>
            {saving ? <LoaderCircle className="size-4 animate-spin motion-reduce:animate-none" /> : <CloudCheck className="size-4" />}
        </span>
    );
}
