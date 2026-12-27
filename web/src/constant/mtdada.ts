import { MtdadaNodeType } from "@/types/mtdada";
import type { MtdadaNodeMetadata } from "@/types/mtdada";

type MtdadaNodeSpec = {
    width: number;
    height: number;
    title: string;
    metadata?: MtdadaNodeMetadata;
};

export const NODE_DEFAULT_SIZE = {
    [MtdadaNodeType.Image]: { width: 720, height: 405, title: "图片" },
    [MtdadaNodeType.Text]: { width: 340, height: 240, title: "Note" },
    [MtdadaNodeType.Drawing]: { width: 440, height: 300, title: "绘图" },
    [MtdadaNodeType.Script]: { width: 920, height: 360, title: "分镜脚本" },
    [MtdadaNodeType.Skill]: { width: 360, height: 220, title: "技能" },
    // 配置节点同时承载模式、渠道、工作流和参数；预留稳定空间，避免控件和错误状态互相挤压。
    [MtdadaNodeType.Config]: { width: 480, height: 390, title: "生成配置" },
    [MtdadaNodeType.Video]: { width: 720, height: 405, title: "视频" },
    [MtdadaNodeType.Audio]: { width: 340, height: 120, title: "Audio" },
    [MtdadaNodeType.Frame]: { width: 760, height: 520, title: "未命名背板" },
    [MtdadaNodeType.Panorama]: { width: 520, height: 300, title: "全景" },
    [MtdadaNodeType.ColorGrade]: { width: 420, height: 360, title: "调色" },
    [MtdadaNodeType.MediaConversion]: { width: 480, height: 460, title: "转换" },
    [MtdadaNodeType.BatchTable]: { width: 1280, height: 560, title: "批量创作表" },
} satisfies Record<MtdadaNodeType, { width: number; height: number; title: string }>;

export const NODE_SPECS = {
    [MtdadaNodeType.Image]: {
        ...NODE_DEFAULT_SIZE[MtdadaNodeType.Image],
        metadata: { content: "", status: "idle" },
    },
    [MtdadaNodeType.Text]: {
        ...NODE_DEFAULT_SIZE[MtdadaNodeType.Text],
        metadata: { content: "", status: "idle", fontSize: 14 },
    },
    [MtdadaNodeType.Drawing]: {
        ...NODE_DEFAULT_SIZE[MtdadaNodeType.Drawing],
        metadata: { status: "success" },
    },
    [MtdadaNodeType.Script]: {
        ...NODE_DEFAULT_SIZE[MtdadaNodeType.Script],
        metadata: {
            status: "idle",
            workflowKind: "script",
            storyboard: {
                rows: [],
                visibleColumns: ["shotNumber", "durationSeconds", "videoMotionPrompt", "dialogue", "assets"],
                referenceNodeIds: [],
            },
        },
    },
    [MtdadaNodeType.Skill]: {
        ...NODE_DEFAULT_SIZE[MtdadaNodeType.Skill],
        metadata: { status: "success" },
    },
    [MtdadaNodeType.Config]: {
        ...NODE_DEFAULT_SIZE[MtdadaNodeType.Config],
        metadata: { content: "", status: "idle", generationMode: "image" },
    },
    [MtdadaNodeType.Video]: {
        ...NODE_DEFAULT_SIZE[MtdadaNodeType.Video],
        metadata: { content: "", status: "idle" },
    },
    [MtdadaNodeType.Audio]: {
        ...NODE_DEFAULT_SIZE[MtdadaNodeType.Audio],
        metadata: { content: "", status: "idle" },
    },
    [MtdadaNodeType.Frame]: {
        ...NODE_DEFAULT_SIZE[MtdadaNodeType.Frame],
        metadata: { frame: { collapsed: false, expandedWidth: NODE_DEFAULT_SIZE[MtdadaNodeType.Frame].width, expandedHeight: NODE_DEFAULT_SIZE[MtdadaNodeType.Frame].height } },
    },
    [MtdadaNodeType.Panorama]: {
        ...NODE_DEFAULT_SIZE[MtdadaNodeType.Panorama],
        metadata: { content: "", status: "idle" },
    },
    [MtdadaNodeType.ColorGrade]: {
        ...NODE_DEFAULT_SIZE[MtdadaNodeType.ColorGrade],
        metadata: { status: "idle" },
    },
    [MtdadaNodeType.MediaConversion]: { ...NODE_DEFAULT_SIZE[MtdadaNodeType.MediaConversion], metadata: { status: "idle" } },
    [MtdadaNodeType.BatchTable]: {
        ...NODE_DEFAULT_SIZE[MtdadaNodeType.BatchTable],
        metadata: {
            status: "idle",
            batchTable: {
                referenceMode: "cells",
                operation: "try_on",
                concurrency: 10,
                referenceColumns: [
                    { id: "reference-1", label: "参考图 1" },
                    { id: "reference-2", label: "参考图 2" },
                    { id: "reference-3", label: "参考图 3" },
                ],
                rows: [],
            },
        },
    },
} satisfies Record<MtdadaNodeType, MtdadaNodeSpec>;

export function getNodeSpec(type: MtdadaNodeType) {
    return NODE_SPECS[type];
}
