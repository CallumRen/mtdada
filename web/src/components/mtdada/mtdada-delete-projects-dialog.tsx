import { App, Button, Modal } from "antd";
import { useState } from "react";
import { useTranslation } from "react-i18next";

import { useAssetStore } from "@/stores/use-asset-store";
import { useMtdadaUiStore } from "@/stores/mtdada/use-mtdada-ui-store";
import { deleteMtdadaProjectsWithRemoteSync } from "@/services/user-data-sync";

export function MtdadaDeleteProjectsDialog() {
    const { t } = useTranslation();
    const { message } = App.useApp();
    const ids = useMtdadaUiStore((state) => state.deleteProjectIds);
    const setDeleteIds = useMtdadaUiStore((state) => state.setDeleteProjectIds);
    const removeSelectedIds = useMtdadaUiStore((state) => state.removeSelectedProjectIds);
    const cleanupImages = useAssetStore((state) => state.cleanupImages);
    const [deleting, setDeleting] = useState(false);
    const confirm = async () => {
        setDeleting(true);
        try {
            await deleteMtdadaProjectsWithRemoteSync(ids);
            void cleanupImages();
            removeSelectedIds(ids);
            setDeleteIds([]);
        } catch (error) {
            message.error(error instanceof Error ? t("mtdadaA.deleteProjects.failedWithReason", { reason: error.message }) : t("mtdadaA.deleteProjects.failed"));
        } finally {
            setDeleting(false);
        }
    };

    return (
        <Modal
            title={t("mtdadaA.deleteProjects.title")}
            open={ids.length > 0}
            centered
            onCancel={() => setDeleteIds([])}
            footer={
                <>
                    <Button onClick={() => setDeleteIds([])}>{t("common.cancel")}</Button>
                    <Button danger type="primary" loading={deleting} onClick={() => void confirm()}>
                        {t("common.delete")}
                    </Button>
                </>
            }
        >
            <p className="text-sm text-stone-500">{t("mtdadaA.deleteProjects.body", { count: ids.length })}</p>
        </Modal>
    );
}
