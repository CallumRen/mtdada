import { useLayoutEffect } from "react";
import { useTranslation } from "react-i18next";
import { useLocation } from "react-router";

import { workspacePageTitleKey } from "@/lib/workspace-page-title";
import { useMtdadaStore } from "@/stores/mtdada/use-mtdada-store";
import { useDocumentTitleStore } from "@/stores/use-document-title-store";

export function useWorkspaceDocumentTitle() {
    const { t } = useTranslation();
    const { pathname, search } = useLocation();
    const [slug, id] = pathname.split("/").filter(Boolean);
    const mtdadaId = slug === "mtdada" ? id || "" : "";
    const mtdadaTitle = useMtdadaStore((state) => (mtdadaId ? state.projects.find((project) => project.id === mtdadaId)?.title?.trim() || "" : ""));
    const titleKey = workspacePageTitleKey(pathname);
    const pageLabel = titleKey ? t(titleKey) : "";
    const section = slug === "settings" ? new URLSearchParams(search).get("section") : null;
    const sectionLabel = section ? t(`settings.sections.${section}.label`, { defaultValue: "" }) : "";
    const title = mtdadaId ? mtdadaTitle || pageLabel : sectionLabel ? `${sectionLabel} · ${pageLabel}` : pageLabel;
    const setPageTitle = useDocumentTitleStore((state) => state.setPageTitle);

    useLayoutEffect(() => setPageTitle(title), [setPageTitle, title]);
    useLayoutEffect(() => () => setPageTitle(""), [setPageTitle]);
}