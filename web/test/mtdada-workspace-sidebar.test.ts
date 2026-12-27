import { expect, test } from "bun:test";
import { zhCN as mtdadaAZh } from "../src/i18n/messages/areas/mtdadaA/zh-CN";
import { zhCN as mtdadaCZh } from "../src/i18n/messages/areas/mtdadaC/zh-CN";
import { readFileSync } from "node:fs";
import { mtdadaDockStyle } from "../src/lib/mtdada/mtdada-aceternity-style";
import { mtdadaThemes } from "../src/lib/mtdada-theme";

const component = (name: string) => readFileSync(new URL(`../src/components/mtdada/${name}`, import.meta.url), "utf8");

test("mtdada removes the standalone asset tray while retaining sidebar assets and zoom controls", () => {
    const page = readFileSync(new URL("../src/pages/mtdada/project.tsx", import.meta.url), "utf8");
    expect(page).not.toContain("MtdadaAssetTray");
    expect(page).toContain("<MtdadaZoomControls");
    expect(page).toContain("<MtdadaWorkspacePanel");
    expect(component("mtdada-workspace-panel.tsx")).toContain("<MtdadaWorkspaceAssetPanel");
});

test("workspace keeps a permanent rail and independent task/history entries", () => {
    const source = component("mtdada-workspace-panel.tsx");
    for (const label of ["节点", "素材库", "任务", "历史"]) expect(source).toContain(label);
    expect(source).not.toContain("主页");
    expect(source).not.toContain('id: "tools"');
    expect(source).not.toContain("MtdadaWorkspaceToolPanel");
    expect(source).not.toContain("onInsertTool");
    expect(source).toContain('aria-label="画布工作区菜单"');
    expect(source).toContain("aria-pressed={open && tab === id}");
    expect(source).toContain("<MtdadaWorkspaceHistoryPanel");
    expect(source).toContain("<MtdadaWorkspaceAssetPanel");
    expect(source).toContain('aria-label="画布工作区"');
    expect(source).not.toContain("<AppDrawer");
});

test("asset panel uses scoped paginated data and existing insertion contract", () => {
    const source = component("mtdada-workspace-asset-panel.tsx");
    expect(source).toContain('["mtdada-workspace-assets", userId, category, kind, search]');
    expect(source).toContain("loadAssetLibraryPage");
    expect(source).toContain("assetPickerItemsToInsertPayloads");
    expect(source).toContain("query.fetchNextPage()");
    expect(source).toContain('role="alert"');
    expect(source).toContain("disabled={!insertable || Boolean(inserting)}");
});

test("image style and presets remain visible without the prompt template picker", () => {
    const source = component("mtdada-node-prompt-panel.tsx");
    expect(source).toContain("mtdada-node-tool-controls-inline");
    expect(source).toContain("<MtdadaChooseImageStylePicker");
    expect(source).toContain("<MtdadaNineGridPicker");
    expect(source).toMatch(/dense\s+appearance="quiet"/);
    expect(source).toContain('const showPromptTemplates = !simpleMode && mode !== "image"');
    expect(source).toMatch(/\{showPromptTemplates\s*\?\s*\(?\s*<MtdadaPresetPicker/);
    expect(source).toContain("if (showPromptTemplates &&");
    expect(source).not.toContain('aria-label="生成工具"');
    expect(component("mtdada-choose-image-style-picker.tsx")).toContain('resolvedLabel || t("mtdadaA.toolPicker.style.short")');
    expect(mtdadaAZh.toolPicker.style.short).toBe("风格");
});

test("history explicitly describes its bounded dataset", () => {
    expect(component("mtdada-workspace-history-panel.tsx")).toContain('t("mtdadaC.workspaceHistory.title")');
    expect(mtdadaCZh.workspaceHistory.title).toContain("最近 30 条（含 Agent）");
});

test("cleared tool references do not fall back to the original generation prompt", () => {
    const source = readFileSync(new URL("../src/pages/mtdada/use-mtdada-render-model.ts", import.meta.url), "utf8");
    const toolReferences = source.split("const toolMentionReferencesByNodeId = useMemo")[1].split("const tokens =")[0];
    expect(toolReferences).toContain("const text = nodeGenerationPrompt(node);");
    expect(toolReferences).not.toContain("||");
});

test("workspace starts collapsed and keeps separated navigation and toggle below history", () => {
    const page = readFileSync(new URL("../src/pages/mtdada/project.tsx", import.meta.url), "utf8");
    expect(page).toContain("const [workspaceOpen, setWorkspaceOpen] = useState(false)");
    const panel = component("mtdada-workspace-panel.tsx");
    expect(panel).toContain('className="mtdada-workspace-rail-items"');
    expect(panel.indexOf("mtdada-workspace-rail-toggle")).toBeGreaterThan(panel.indexOf("entries.map"));
    const css = component("mtdada-workspace-panel.css");
    expect(css).toContain("gap: var(--space-1)");
    expect(css).toContain("padding-top: calc(var(--space-2) * 2 + 2 * var(--stroke-1))");
    expect(css).toContain("prefers-reduced-motion: reduce");
});

test("rail inherits mtdada dock colors from the workspace shell", () => {
    const panel = component("mtdada-workspace-panel.tsx");
    expect(panel).toContain("mtdadaThemes[useActiveTheme()]");
    expect(panel).toContain("...mtdadaDockStyle(theme)");
    expect(panel).toContain("background: undefined");
    expect(panel).not.toContain('boxShadow: "none"');
    const railCss = component("mtdada-workspace-panel.css").split(".mtdada-workspace-rail {").slice(1).join(".mtdada-workspace-rail {");
    expect(railCss).not.toContain("var(--muted-foreground)");
    expect(railCss).not.toContain("var(--workspace-navigation)");
    for (const token of ["--dock-command-hover", "--dock-command-active", "--dock-command-active-text"]) expect(railCss).toContain(`var(${token})`);
    for (const theme of Object.values(mtdadaThemes)) {
        const style = mtdadaDockStyle(theme);
        expect(style.background).toBe("var(--dock-surface)");
        expect(style.color).toBe(theme.toolbar.item);
    }
});

test("project heading, rail and inline panel stay in one corner without intercepting the rest of the mtdada", () => {
    const page = readFileSync(new URL("../src/pages/mtdada/project.tsx", import.meta.url), "utf8");
    const panel = component("mtdada-workspace-panel.tsx");
    const styles = component("mtdada-workspace-panel.css");
    expect(page).toContain("<MtdadaViewport");
    expect(page).not.toContain("mtdada-workspace-backdrop");
    expect(page).toContain("mtdada-main-with-workspace");
    expect(styles).toContain(".mtdada-main-with-workspace .mtdada-editor-shell {\n    z-index: 0;");
    expect(page).toContain("heading={projectHeading}");
    expect(page).toContain("projectHeading={dramaMtdada ? projectHeading : undefined}");
    expect(panel).toMatch(/\{heading\}\s*<div\s+className="mtdada-workspace-shell"/);
    expect(panel).not.toContain("screens.lg");
    expect(styles).toMatch(/\.mtdada-workspace-corner \{[^}]*pointer-events: none;/);
    expect(styles).toMatch(/\.mtdada-workspace-corner:not\(\.is-expanded\) \{[^}]*row-gap: var\(--space-2\);/);
    expect(styles).toMatch(/\.mtdada-workspace-corner > .mtdada-topbar-project-cluster,\s*\.mtdada-workspace-shell \{[^}]*pointer-events: auto;/);
    expect(styles).toContain("width: min(100%, var(--mtdada-workspace-open-width))");
    expect(styles).toContain("left: var(--mtdada-workspace-inset)");
    expect(styles).toContain(".mtdada-workspace-zoom-controls");
    expect(styles).toContain(".mtdada-main-with-workspace > .mtdada-project-sidebar {\n        margin-left: var(--space-16);");
    expect(styles).not.toContain(".mtdada-main-with-workspace .mtdada-topbar {");
    expect(panel.match(/className="mtdada-workspace-rail-divider"/g)).toHaveLength(1);
    expect(panel).not.toContain("<strong>工作区</strong>");
    const dividerCss = styles.split(".mtdada-workspace-rail-divider {")[1]?.split("}")[0] ?? "";
    expect(dividerCss).toContain("width: var(--space-6)");
    expect(dividerCss).toContain("background: color-mix(in srgb, currentColor 12%, transparent)");
    expect(styles).not.toContain("border-right: 1px solid var(--dock-border)");
    expect(styles).not.toContain('mtdada-workspace-rail-button[aria-pressed="true"]::before');
    expect(styles).toContain("background: var(--mtdada-workspace-material);");
    expect(styles).toContain(".mtdada-workspace-panel > :is(header, .border-b) {\n    border-bottom: 0 !important;");
    expect(page).toContain('workspaceOpen ? "mtdada-workspace-expanded" : ""');
});
