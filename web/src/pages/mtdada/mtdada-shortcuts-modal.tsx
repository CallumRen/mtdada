import { useTranslation } from "react-i18next";
import { useEffect, useMemo, useRef, useState } from "react";
import { AppModal } from "@/components/ui/product/app-modal";
import { Command, Search } from "lucide-react";
import { Kbd } from "@/components/ui/base/kbd";

import {
    MTDADA_SHORTCUT_CATEGORIES,
    MTDADA_SHORTCUTS,
    filterMtdadaShortcuts,
    type MtdadaShortcutCategoryId,
    type MtdadaShortcutItem,
} from "@/lib/mtdada/mtdada-shortcuts";

type ShortcutCategoryFilter = MtdadaShortcutCategoryId | "all";

export function MtdadaShortcutsModal({ open, onClose }: { open: boolean; onClose: () => void }) {
    const { t } = useTranslation();
    const inputRef = useRef<HTMLInputElement>(null);
    const [query, setQuery] = useState("");
    const [category, setCategory] = useState<ShortcutCategoryFilter>("all");

    useEffect(() => {
        if (!open) return;
        setQuery("");
        setCategory("all");
    }, [open]);

    const results = useMemo(() => filterMtdadaShortcuts(query, category), [category, query]);
    const categoryCounts = useMemo(
        () => new Map(MTDADA_SHORTCUT_CATEGORIES.map((entry) => [entry.id, MTDADA_SHORTCUTS.filter((shortcut) => shortcut.category === entry.id).length])),
        [],
    );

    return (
        <AppModal
            className="workspace-modal workspace-modal-wide mtdada-shortcuts-modal"
            open={open}
            onCancel={onClose}
            footer={null}
            title={null}
            centered
            keyboard
            width="min(860px, calc(100vw - 24px))"
            flush
            afterOpenChange={(visible) => {
                if (visible) window.requestAnimationFrame(() => inputRef.current?.focus());
            }}
        >
            <div className="mtdada-shortcuts-shell">
                <header className="mtdada-shortcuts-header">
                    <div className="mtdada-shortcuts-heading">
                        <span className="mtdada-shortcuts-heading-icon" aria-hidden>
                            <Command />
                        </span>
                        <span>
                            <strong>{t("mtdadaPage.shortcuts.title")}</strong>
                            <small>{t("mtdadaPage.shortcuts.subtitle")}</small>
                        </span>
                    </div>
                    <label className="mtdada-shortcuts-search">
                        <Search aria-hidden />
                        <input
                            ref={inputRef}
                            value={query}
                            onChange={(event) => setQuery(event.target.value)}
                            placeholder={t("mtdadaPage.shortcuts.searchPlaceholder")}
                            aria-label={t("mtdadaPage.shortcuts.searchLabel")}
                        />
                        {query ? (
                            <button type="button" onClick={() => setQuery("")} aria-label={t("mtdadaPage.shortcuts.clearSearch")}>
                                {t("mtdadaPage.shortcuts.clear")}
                            </button>
                        ) : null}
                    </label>
                </header>

                <div className="mtdada-shortcuts-body">
                    <nav className="mtdada-shortcuts-categories" aria-label={t("mtdadaPage.shortcuts.categories")}>
                        <CategoryButton label={t("mtdadaPage.shortcuts.all")} count={MTDADA_SHORTCUTS.length} active={category === "all"} onClick={() => setCategory("all")} />
                        {MTDADA_SHORTCUT_CATEGORIES.map((entry) => (
                            <CategoryButton
                                key={entry.id}
                                label={entry.label}
                                count={categoryCounts.get(entry.id) || 0}
                                active={category === entry.id}
                                onClick={() => setCategory(entry.id)}
                            />
                        ))}
                    </nav>

                    <main className="mtdada-shortcuts-results" aria-live="polite">
                        {results.length ? (
                            <div className="mtdada-shortcuts-list">
                                {results.map((shortcut) => (
                                    <ShortcutRow key={shortcut.id} shortcut={shortcut} showCategory={category === "all" || Boolean(query)} />
                                ))}
                            </div>
                        ) : (
                            <div className="mtdada-shortcuts-empty">
                                <Search aria-hidden />
                                <strong>{t("mtdadaPage.shortcuts.emptyTitle")}</strong>
                                <span>{t("mtdadaPage.shortcuts.emptyHint")}</span>
                            </div>
                        )}
                    </main>
                </div>

                <footer className="mtdada-shortcuts-footer">
                    <span>{t("mtdadaPage.shortcuts.total", { count: results.length })}</span>
                    <span className="mtdada-shortcuts-close-hint"><Kbd>Esc</Kbd> {t("common.close")}</span>
                </footer>
            </div>
        </AppModal>
    );
}

function CategoryButton({ label, count, active, onClick }: { label: string; count: number; active: boolean; onClick: () => void }) {
    return (
        <button type="button" className={active ? "is-active" : undefined} aria-pressed={active} onClick={onClick}>
            <span>{label}</span>
            <small>{count}</small>
        </button>
    );
}

function ShortcutRow({ shortcut, showCategory }: { shortcut: MtdadaShortcutItem; showCategory: boolean }) {
    const { t } = useTranslation();
    const categoryLabel = MTDADA_SHORTCUT_CATEGORIES.find((entry) => entry.id === shortcut.category)?.label;

    return (
        <article className="mtdada-shortcuts-row">
            <div className="mtdada-shortcuts-row-copy">
                <span className="mtdada-shortcuts-row-title">
                    <strong>{shortcut.title}</strong>
                    {showCategory ? <small>{categoryLabel}</small> : null}
                </span>
                <p>{shortcut.description}</p>
            </div>
            <div className="mtdada-shortcuts-keys" aria-label={shortcut.keys.map((combination) => combination.join(t("mtdadaPage.shortcuts.keyPlus"))).join(t("mtdadaPage.shortcuts.keyOr"))}>
                {shortcut.keys.map((combination, combinationIndex) => (
                    <span key={`${shortcut.id}-${combination.join("-")}`} className="mtdada-shortcuts-combination">
                        {combinationIndex ? <em>{t("common.or")}</em> : null}
                        {combination.map((key, keyIndex) => (
                            <span key={`${key}-${keyIndex}`} className="mtdada-shortcuts-key-part">
                                {keyIndex ? <i>+</i> : null}
                                <Kbd>{key}</Kbd>
                            </span>
                        ))}
                    </span>
                ))}
            </div>
        </article>
    );
}
