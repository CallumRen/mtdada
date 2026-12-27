import type { ReactNode } from "react";
import { Brush, Camera, Copy, Crop, Eraser, FileText, Globe2, Grid2x2, Layers3, Lock, LockOpen, Maximize2, PencilLine, Scaling, SlidersHorizontal, Smile, SquareDashed, Sun, Upload } from "lucide-react";

import type { MtdadaNodeData } from "@/types/mtdada";
import { MTDADA_IMAGE_PRESETS } from "@/lib/mtdada/mtdada-image-presets";
import type { NodeToolbarGroup } from "@/lib/mtdada/tool-registry";
import { translate } from "@/i18n";

type ImageNodeActionToolId =
    | "copyPrompt"
    | "reversePrompt"
    | "replace"
    | "resize"
    | "annotation"
    | "annotationEdit"
    | "textEdit"
    | "regionEdit"
    | "removeBackground"
    | "layerDecomposition"
    | "emotion"
    | "portraitTexture"
    | "crop"
    | "split"
    | "upscale"
    | "superResolve"
    | "angle"
    | "lighting"
    | "panorama"
    | "view"
    | "previs";

type ImageToolHandlers = {
    onUpload: (node: MtdadaNodeData) => void;
    onToggleFreeResize: (node: MtdadaNodeData) => void;
    onAnnotate: (node: MtdadaNodeData) => void;
    onAnnotationEdit: (node: MtdadaNodeData) => void;
    onTextEdit: (node: MtdadaNodeData) => void;
    onRegionEdit: (node: MtdadaNodeData) => void;
    onRemoveBackground: (node: MtdadaNodeData) => void;
    onLayerDecomposition: (node: MtdadaNodeData) => void;
    onEmotion: (node: MtdadaNodeData) => void;
    onPortraitTexture: (node: MtdadaNodeData) => void;
    onCrop: (node: MtdadaNodeData) => void;
    onUpscale: (node: MtdadaNodeData) => void;
    onSuperResolve: (node: MtdadaNodeData) => void;
    onAngle: (node: MtdadaNodeData) => void;
    onLighting: (node: MtdadaNodeData) => void;
    onPanorama: (node: MtdadaNodeData) => void;
    onPrevis: (node: MtdadaNodeData) => void;
    onViewImage: (node: MtdadaNodeData) => void;
    onCopyPrompt: (node: MtdadaNodeData) => void;
    onReversePrompt: (node: MtdadaNodeData) => void;
};

type ImageToolDefinition = {
    id: ImageNodeActionToolId;
    label: string;
    icon: (node: MtdadaNodeData) => ReactNode;
    group: NodeToolbarGroup;
    order: number;
    section?: string;
    description?: string;
    active?: (node: MtdadaNodeData) => boolean;
    run: (node: MtdadaNodeData, handlers: ImageToolHandlers) => void;
};

const imageToolDefinitions: ImageToolDefinition[] = [
    // 平铺：直接改当前图片的高频编辑
    {
        id: "regionEdit",
        label: "mtdadaB.imageTools.regionEditLabel",
        description: "mtdadaB.imageTools.regionEditDesc",
        icon: () => <SquareDashed className="size-3.5" />,
        group: "primary",
        order: 10,
        run: (node, handlers) => handlers.onRegionEdit(node),
    },
    {
        id: "textEdit",
        label: "mtdadaB.imageTools.textEditLabel",
        description: "mtdadaB.imageTools.textEditDesc",
        icon: () => <FileText className="size-3.5" />,
        group: "primary",
        order: 15,
        run: (node, handlers) => handlers.onTextEdit(node),
    },
    // 画面调整：保持镜头不变，用模型改人像、光影或主体
    {
        id: "emotion",
        label: "mtdadaB.imageTools.emotionLabel",
        section: "mtdadaB.imageTools.sectionPortrait",
        description: "mtdadaB.imageTools.emotionDesc",
        icon: () => <Smile className="size-3.5" />,
        group: "adjust",
        order: 10,
        run: (node, handlers) => handlers.onEmotion(node),
    },
    {
        id: "portraitTexture",
        label: "mtdadaB.imageTools.portraitTextureLabel",
        section: "mtdadaB.imageTools.sectionPortrait",
        description: "mtdadaB.imageTools.portraitTextureDesc",
        icon: () => <SlidersHorizontal className="size-3.5" />,
        group: "adjust",
        order: 20,
        run: (node, handlers) => handlers.onPortraitTexture(node),
    },
    {
        id: "lighting",
        label: "mtdadaB.imageTools.lightingLabel",
        section: "mtdadaB.imageTools.sectionLighting",
        description: "mtdadaB.imageTools.lightingDesc",
        icon: () => <Sun className="size-3.5" />,
        group: "adjust",
        order: 30,
        run: (node, handlers) => handlers.onLighting(node),
    },
    {
        id: "removeBackground",
        label: "mtdadaB.imageTools.removeBackgroundLabel",
        section: "mtdadaB.imageTools.sectionSubject",
        description: "mtdadaB.imageTools.removeBackgroundDesc",
        icon: () => <Eraser className="size-3.5" />,
        group: "adjust",
        order: 50,
        run: (node, handlers) => handlers.onRemoveBackground(node),
    },
    {
        id: "layerDecomposition",
        label: "mtdadaB.imageTools.layerDecompositionLabel",
        section: "mtdadaB.imageTools.sectionSubject",
        description: "mtdadaB.imageTools.layerDecompositionDesc",
        icon: () => <Layers3 className="size-3.5" />,
        group: "adjust",
        order: 60,
        run: (node, handlers) => handlers.onLayerDecomposition(node),
    },
    // 镜头：换角度、换时间点或进入 3D 空间
    {
        id: "angle",
        label: "mtdadaB.imageTools.angleLabel",
        section: "mtdadaB.imageTools.sectionView",
        description: "mtdadaB.imageTools.angleDesc",
        icon: () => <Camera className="size-3.5" />,
        group: "camera",
        order: 10,
        run: (node, handlers) => handlers.onAngle(node),
    },
    {
        id: "panorama",
        label: "mtdadaB.imageTools.panoramaLabel",
        section: "mtdadaB.imageTools.sectionView",
        description: "mtdadaB.imageTools.panoramaDesc",
        icon: () => <Globe2 className="size-3.5" />,
        group: "camera",
        order: 20,
        run: (node, handlers) => handlers.onPanorama(node),
    },
    // 图片工具：不调用模型的裁剪、尺寸和标记
    {
        id: "crop",
        label: "mtdadaB.imageTools.cropLabel",
        section: "mtdadaB.imageTools.sectionComposition",
        description: "mtdadaB.imageTools.cropDesc",
        icon: () => <Crop className="size-3.5" />,
        group: "process",
        order: 10,
        run: (node, handlers) => handlers.onCrop(node),
    },
    {
        id: "upscale",
        label: "mtdadaB.imageTools.upscaleLabel",
        section: "mtdadaB.imageTools.sectionComposition",
        description: "mtdadaB.imageTools.upscaleDesc",
        icon: () => <Scaling className="size-3.5" />,
        group: "process",
        order: 20,
        run: (node, handlers) => handlers.onUpscale(node),
    },
    {
        id: "annotation",
        section: "mtdadaB.imageTools.sectionSplitMark",
        description: "mtdadaB.imageTools.annotationDesc",
        label: "mtdadaB.imageTools.annotationLabel",
        icon: () => <PencilLine className="size-3.5" />,
        group: "process",
        order: 40,
        run: (node, handlers) => handlers.onAnnotate(node),
    },
    {
        id: "annotationEdit",
        section: "mtdadaB.imageTools.sectionSplitMark",
        description: "mtdadaB.imageTools.annotationEditDesc",
        label: "mtdadaB.imageTools.annotationEditLabel",
        icon: () => <Brush className="size-3.5" />,
        group: "process",
        order: 45,
        run: (node, handlers) => handlers.onAnnotationEdit(node),
    },
    {
        id: "split",
        label: "mtdadaB.imageTools.splitLabel",
        section: "mtdadaB.imageTools.sectionSplitMark",
        description: "mtdadaB.imageTools.splitDesc",
        icon: () => <Grid2x2 className="size-3.5" />,
        group: "process",
        order: 46,
        run: () => undefined,
    },
    {
        id: "view",
        label: "mtdadaB.imageTools.viewLabel",
        description: "mtdadaB.imageTools.viewDesc",
        icon: () => <Maximize2 className="size-3.5" />,
        group: "utility",
        order: 10,
        run: (node, handlers) => handlers.onViewImage(node),
    },
    {
        id: "replace",
        label: "mtdadaB.imageTools.replaceLabel",
        description: "mtdadaB.imageTools.replaceDesc",
        icon: () => <Upload className="size-3.5" />,
        group: "more",
        section: "mtdadaB.imageTools.sectionAssets",
        order: 45,
        run: (node, handlers) => handlers.onUpload(node),
    },
    {
        id: "copyPrompt",
        section: "mtdadaB.imageTools.sectionGenerationInfo",
        label: "mtdadaB.imageTools.copyPromptLabel",
        description: "mtdadaB.imageTools.copyPromptDesc",
        icon: () => <Copy className="size-3.5" />,
        group: "more",
        order: 50,
        run: (node, handlers) => handlers.onCopyPrompt(node),
    },
    {
        id: "reversePrompt",
        section: "mtdadaB.imageTools.sectionGenerationInfo",
        label: "mtdadaB.imageTools.reversePromptLabel",
        description: "mtdadaB.imageTools.reversePromptDesc",
        icon: () => <FileText className="size-3.5" />,
        group: "more",
        order: 60,
        run: (node, handlers) => handlers.onReversePrompt(node),
    },
    {
        id: "resize",
        label: "mtdadaB.imageTools.resizeLabel",
        description: "mtdadaB.imageTools.resizeDesc",
        section: "mtdadaB.imageTools.sectionNodeManagement",
        active: (node) => !node.metadata?.freeResize,
        icon: (node) => (node.metadata?.freeResize ? <LockOpen className="size-3.5" /> : <Lock className="size-3.5" />),
        group: "more",
        order: 70,
        run: (node, handlers) => handlers.onToggleFreeResize(node),
    },
];

export function buildImageToolbarTools(node: MtdadaNodeData, handlers: ImageToolHandlers) {
    return imageToolDefinitions.map((tool) => ({
        id: tool.id,
        label: translate(tool.label),
        icon: tool.icon(node),
        group: tool.group,
        order: tool.order,
        section: tool.section ? translate(tool.section) : undefined,
        description: tool.description ? translate(tool.description) : undefined,
        active: tool.active?.(node),
        onClick: () => tool.run(node, handlers),
    }));
}

export type NineGridMenuItem = {
    id: string;
    label: string;
    section: string;
    sectionKey: string;
    description: string;
    placeholder?: string;
    toolId: number;
    toolIconName: string;
    ratio: string;
};

export function getNineGridMenuItems(): NineGridMenuItem[] {
    return MTDADA_IMAGE_PRESETS.map((preset) => ({
        id: preset.key,
        label: translate(`mtdadaB.imageTools.${preset.text}Label`),
        section: translate(`mtdadaB.imageTools.${preset.section}`),
        sectionKey: preset.section,
        description: translate(`mtdadaB.imageTools.${preset.text}Desc`),
        placeholder: preset.hasPlaceholder ? translate(`mtdadaB.imageTools.${preset.text}Placeholder`) : undefined,
        toolId: preset.id,
        toolIconName: preset.icon,
        ratio: preset.ratio,
    }));
}
