// 源码约束测试的读取辅助：大文件按职责拆分后，约束应覆盖原文件及其拆分出的同组模块。
//
// 用法：moduleGroupSource("pages/assets/index.tsx") 返回原文件与同组模块拼接后的文本。
// 只在「源码断言」类测试里使用；行为测试请直接 import 模块。

import { readFileSync } from "node:fs";
import { resolve } from "node:path";

/** 原文件（相对 src）到拆分出的同组模块。新增拆分时在这里登记。 */
export const SPLIT_MODULE_GROUPS: Record<string, readonly string[]> = {
    "components/mtdada/mtdada-cloud-agent-panel.tsx": ["components/mtdada/mtdada-cloud-agent-panel-parts.tsx", "components/mtdada/mtdada-cloud-agent-events.ts", "lib/mtdada/cloud-agent-events.ts"],
    "components/mtdada/mtdada-cloud-agent-chat-ui.tsx": ["components/mtdada/mtdada-cloud-agent-composer.tsx", "components/mtdada/mtdada-cloud-agent-attachments.ts"],
    "components/mtdada/art-critique/ai-art-critique-modal.tsx": ["components/mtdada/art-critique/ai-art-critique-report.tsx"],
    "components/mtdada/mtdada-resource-mention-textarea.tsx": ["components/mtdada/mtdada-mention-chips.tsx", "components/mtdada/mtdada-mention-editable.ts", "components/mtdada/mtdada-mention-menu.tsx"],
    "components/mtdada/mtdada-node-content.tsx": ["components/mtdada/mtdada-node-media-content.tsx", "components/mtdada/mtdada-node-status-content.tsx"],
    "components/mtdada/mtdada-node-prompt-panel.tsx": ["components/mtdada/mtdada-node-prompt-config.ts", "components/mtdada/mtdada-node-prompt-references.tsx", "components/mtdada/mtdada-node-prompt-resize.tsx"],
    "components/mtdada/mtdada-script-node.tsx": ["components/mtdada/mtdada-script-node-parts.tsx", "components/mtdada/mtdada-script-editor.tsx", "components/mtdada/mtdada-script-editor-model.ts", "components/mtdada/mtdada-script-editor-production.tsx"],
    "lib/art-critique/pipeline.ts": ["lib/art-critique/pipeline-messages.ts", "lib/art-critique/pipeline-parse.ts"],
    "lib/model-capabilities.ts": ["lib/model-capabilities-workflow.ts"],
    "pages/admin/components/admin-announcements-panel.tsx": ["pages/admin/components/admin-announcement-editor.tsx", "pages/admin/components/admin-announcement-results.ts"],
    "pages/admin/components/redemption-codes-panel.tsx": ["pages/admin/components/redemption-codes-modals.tsx"],
    "pages/admin/settings/appearance-settings-page.tsx": ["pages/admin/settings/appearance-settings-parts.tsx"],
    "pages/admin/settings/storage-settings-page.tsx": ["pages/admin/settings/storage-settings-model.ts"],
    "pages/assets/index.tsx": ["pages/assets/asset-library-cards.tsx", "pages/assets/asset-library-format.ts", "pages/assets/asset-library-panels.tsx"],
    "components/mtdada/previs/mtdada-previs-workbench.tsx": ["components/mtdada/previs/previs-inspectors.tsx"],
    "pages/mtdada/project.tsx": ["pages/mtdada/mtdada-clipboard.ts"],
    "pages/create/creation-workspace.tsx": ["pages/create/creation-workspace-history.tsx", "pages/create/creation-workspace-messages.tsx", "pages/create/creation-model-picker.tsx"],
    "services/user-data-sync.ts": ["services/user-data-sync-media.ts"],
    "stores/use-config-store.ts": ["stores/config-model-options.ts", "stores/config-workflow-fields.ts"],
};

const srcRoot = resolve(import.meta.dir, "../../src");

/** 读取 src 下的文件；若它被拆分过，一并读取同组模块。 */
export function moduleGroupSource(relativePath: string): string {
    const normalized = relativePath.replace(/^(\.\.\/)*src\//, "").replace(/^\.\//, "");
    const files = [normalized, ...(SPLIT_MODULE_GROUPS[normalized] ?? [])];
    return files.map((file) => readFileSync(resolve(srcRoot, file), "utf8")).join("\n");
}
