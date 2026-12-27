import { createContext, useContext } from "react";

import type { MtdadaNodeData, MtdadaNodeMetadata } from "@/types/mtdada";

// 批次子图操作条（下载/创建副本/删除）与主图位下载需要调用画布级动作，
// 但画布节点经 MtdadaProjectWorldLayers 渲染、不便逐个透传 handler，
// 通过 Context 注入，避免改动 world-layers。无 Provider 时静默降级为 no-op。
export type MtdadaNodeActionContextValue = {
    upload?: (node: MtdadaNodeData) => void;
    download?: (node: MtdadaNodeData) => void;
    duplicate?: (node: MtdadaNodeData) => void;
    deleteNode?: (node: MtdadaNodeData) => void;
    /** 合并式更新节点 metadata；扩展节点（如调色）在自己的面板里改参数时用。 */
    updateMetadata?: (nodeId: string, patch: MtdadaNodeMetadata) => void;
    /** 更新单个节点；媒体尺寸回写使用它，避免触发全量节点时间戳归并。 */
    updateNode?: (nodeId: string, update: (node: MtdadaNodeData) => MtdadaNodeData) => void;
    /** 图层管理需要读取子层名称和缩略图，不把完整节点列表透传到每个画布节点。 */
    getNode?: (nodeId: string) => MtdadaNodeData | undefined;
    /** 合并延迟提交媒体测量结果，避免首屏图片同时解码时反复刷新画布。 */
    updateMediaNode?: (nodeId: string, update: (node: MtdadaNodeData) => MtdadaNodeData) => void;
    /** 改节点宽高；图片首次量到真实尺寸后按比例校正节点用。 */
    resizeNode?: (nodeId: string, size: { width: number; height: number }) => void;
    /** 打开节点级肖像排查工作台；任务生命周期由画布页面持有。 */
    /** 打开节点级 AI 审美批改报告。 */
    openArtCritique?: (node: MtdadaNodeData) => void;
    /** 全景节点导出截图：上传 dataUrl 并在源节点右侧创建派生图片节点。 */
    addPanoramaCaptureNode?: (node: MtdadaNodeData, dataUrl: string, title: string) => Promise<void> | void;
    extractLayerMaterials?: (node: MtdadaNodeData) => Promise<void> | void;
    /** 展开或收起图片组的画布子节点。 */
    toggleBatchExpanded?: (rootId: string) => void;
    /** 打开媒体版本面板；只读页面不提供，节点角标随之隐藏。 */
    openMediaVersions?: (node: MtdadaNodeData) => void;
    /** 短剧侧已有更新版本的节点（关联短剧的精修画布）；集合内容不变时引用保持不变。 */
    dramaStaleNodeIds?: ReadonlySet<string>;
    /** 把节点换成短剧当前的媒体，原画面进入版本历史。 */
    refreshFromDrama?: (node: MtdadaNodeData) => void;
};

export const MtdadaNodeActionContext = createContext<MtdadaNodeActionContextValue>({});

export function useMtdadaNodeActions() {
    return useContext(MtdadaNodeActionContext);
}
