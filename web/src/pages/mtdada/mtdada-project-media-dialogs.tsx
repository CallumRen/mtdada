import { MtdadaNodeAnnotationDialog, type MtdadaImageAnnotationPayload } from "@/components/mtdada/mtdada-node-annotation-dialog";
import { MtdadaNodeCropDialog, type MtdadaImageCropRect } from "@/components/mtdada/mtdada-node-crop-dialog";
import { MtdadaNodeRegionEditDialog, type MtdadaImageRegionEditPayload } from "@/components/mtdada/mtdada-node-region-edit-dialog";
import { MtdadaNodeUpscaleDialog, type MtdadaImageUpscaleParams } from "@/components/mtdada/mtdada-node-upscale-dialog";
import { MtdadaNodeImageEditDialog, type MtdadaImageEditPayload } from "@/components/mtdada/mtdada-node-image-edit-dialog";
import { MtdadaNodeLayerDecompositionDialog, type MtdadaImageLayerDecompositionPayload } from "@/components/mtdada/mtdada-node-layer-decomposition-dialog";
import { MtdadaNodeTextEditDialog, type MtdadaImageTextEditPayload } from "@/components/mtdada/mtdada-node-text-edit-dialog";
import type { MtdadaNodeData } from "@/types/mtdada";
import type { AiConfig } from "@/stores/use-config-store";

type MtdadaProjectMediaDialogsProps = {
    cropNode: MtdadaNodeData | null;
    annotationNode: MtdadaNodeData | null;
    annotationEditNode: MtdadaNodeData | null;
    regionEditNode: MtdadaNodeData | null;
    imageEditNode: MtdadaNodeData | null;
    layerDecompositionNode: MtdadaNodeData | null;
    textEditNode: MtdadaNodeData | null;
    imageEditPreset?: "remove-background" | null;
    upscaleNode: MtdadaNodeData | null;
    onCloseCrop: () => void;
    onCloseAnnotation: () => void;
    onCloseAnnotationEdit: () => void;
    onCloseRegionEdit: () => void;
    onCloseUpscale: () => void;
    onCloseImageEdit: () => void;
    onCloseLayerDecomposition: () => void;
    onCloseTextEdit: () => void;
    onCrop: (node: MtdadaNodeData, crop: MtdadaImageCropRect) => void;
    onAnnotate: (node: MtdadaNodeData, dataUrl: string) => void;
    onAnnotationEdit: (node: MtdadaNodeData, payload: MtdadaImageAnnotationPayload) => void;
    onRegionEdit: (node: MtdadaNodeData, payload: MtdadaImageRegionEditPayload) => void;
    onUpscale: (node: MtdadaNodeData, params: MtdadaImageUpscaleParams) => void;
    onImageOperation: (node: MtdadaNodeData, payload: MtdadaImageEditPayload) => void;
    onLayerDecomposition: (node: MtdadaNodeData, payload: MtdadaImageLayerDecompositionPayload) => void;
    onDetectText: () => Promise<import("@/components/mtdada/mtdada-node-text-edit-dialog").MtdadaImageTextLine[]>;
    onTextEdit: (node: MtdadaNodeData, payload: MtdadaImageTextEditPayload) => void;
    config: AiConfig;
};

export function MtdadaProjectMediaDialogs({
    cropNode,
    annotationNode,
    annotationEditNode,
    regionEditNode,
    imageEditNode,
    layerDecompositionNode,
    textEditNode,
    imageEditPreset,
    upscaleNode,
    onCloseCrop,
    onCloseAnnotation,
    onCloseAnnotationEdit,
    onCloseRegionEdit,
    onCloseUpscale,
    onCloseImageEdit,
    onCloseLayerDecomposition,
    onCloseTextEdit,
    onCrop,
    onAnnotate,
    onAnnotationEdit,
    onRegionEdit,
    onUpscale,
    onImageOperation,
    onLayerDecomposition,
    onDetectText,
    onTextEdit,
    config,
}: MtdadaProjectMediaDialogsProps) {
    return (
        <>
            {cropNode?.metadata?.content ? <MtdadaNodeCropDialog dataUrl={cropNode.metadata.content} open onClose={onCloseCrop} onConfirm={(crop) => onCrop(cropNode, crop)} /> : null}
            {annotationNode?.metadata?.content ? <MtdadaNodeAnnotationDialog image={{ url: annotationNode.metadata.content, storageKey: annotationNode.metadata.storageKey }} open onClose={onCloseAnnotation} onConfirm={(dataUrl) => { if (typeof dataUrl === "string") onAnnotate(annotationNode, dataUrl); }} /> : null}
            {annotationEditNode?.metadata?.content ? <MtdadaNodeAnnotationDialog image={{ url: annotationEditNode.metadata.content, storageKey: annotationEditNode.metadata.storageKey }} editMode open onClose={onCloseAnnotationEdit} onConfirm={(payload) => { if (typeof payload !== "string") onAnnotationEdit(annotationEditNode, payload); }} /> : null}
            {regionEditNode?.metadata?.content ? <MtdadaNodeRegionEditDialog image={{ url: regionEditNode.metadata.content, storageKey: regionEditNode.metadata.storageKey }} config={{ ...config, model: regionEditNode.metadata.model || config.model, imageModel: regionEditNode.metadata.model || config.imageModel, size: regionEditNode.metadata.size || config.size, quality: regionEditNode.metadata.quality || config.quality, count: String(regionEditNode.metadata.count || config.count) }} open onClose={onCloseRegionEdit} onConfirm={(payload) => onRegionEdit(regionEditNode, payload)} /> : null}
            {upscaleNode?.metadata?.content ? <MtdadaNodeUpscaleDialog dataUrl={upscaleNode.metadata.content} open onClose={onCloseUpscale} onConfirm={(params) => onUpscale(upscaleNode, params)} /> : null}
            {imageEditNode?.metadata?.content ? <MtdadaNodeImageEditDialog dataUrl={imageEditNode.metadata.content} preset={imageEditPreset} config={{ ...config, model: imageEditNode.metadata.model || config.model, imageModel: imageEditNode.metadata.model || config.imageModel, size: imageEditNode.metadata.size || config.size, quality: imageEditNode.metadata.quality || config.quality }} open onClose={onCloseImageEdit} onConfirm={(payload) => onImageOperation(imageEditNode, payload)} /> : null}
            {layerDecompositionNode?.metadata?.content ? <MtdadaNodeLayerDecompositionDialog dataUrl={layerDecompositionNode.metadata.content} sourceSize={layerDecompositionNode.metadata.naturalWidth && layerDecompositionNode.metadata.naturalHeight ? { width: layerDecompositionNode.metadata.naturalWidth, height: layerDecompositionNode.metadata.naturalHeight } : undefined} config={{ ...config, model: layerDecompositionNode.metadata.model || config.model, imageModel: layerDecompositionNode.metadata.model || config.imageModel, size: layerDecompositionNode.metadata.size || config.size, quality: layerDecompositionNode.metadata.quality || config.quality }} open onClose={onCloseLayerDecomposition} onConfirm={(payload) => onLayerDecomposition(layerDecompositionNode, payload)} /> : null}
            {textEditNode?.metadata?.content ? <MtdadaNodeTextEditDialog dataUrl={textEditNode.metadata.content} open onClose={onCloseTextEdit} onDetect={onDetectText} onConfirm={(payload) => onTextEdit(textEditNode, payload)} /> : null}
        </>
    );
}
