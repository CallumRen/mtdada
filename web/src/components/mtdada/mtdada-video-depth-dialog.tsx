import { useMemo, useState } from "react";

import { AppModal } from "@/components/ui/product/app-modal";
import { Select } from "@/components/ui/base/select";
import { listVideoProcessingModels } from "@/lib/mtdada/mtdada-video-processing";
import { videoDepthSourceError, type VideoDepthParams } from "@/lib/mtdada/mtdada-video-depth";
import { MEDIAKIT_DEPTH_MAX_SOURCE_SECONDS, modelCapabilityConfigFor } from "@/lib/model-capabilities";
import { modelDisplayName, type AiConfig } from "@/stores/use-config-store";
import type { MtdadaNodeData } from "@/types/mtdada";

type Props = { node: MtdadaNodeData; open: boolean; config: AiConfig; onClose: () => void; onConfirm: (params: VideoDepthParams) => void };

export function MtdadaVideoDepthDialog(props: Props) {
    return props.open ? <DepthEditor key={props.node.id} {...props} /> : null;
}

function DepthEditor({ node, config, onClose, onConfirm }: Props) {
    const models = useMemo(() => listVideoProcessingModels(config, "depth"), [config]);
    const [model, setModel] = useState(models[0] || "");
    const maxSeconds = modelCapabilityConfigFor(config, model).video?.processing?.maxSourceSeconds || MEDIAKIT_DEPTH_MAX_SOURCE_SECONDS;
    const sourceError = videoDepthSourceError(node, maxSeconds);
    const ready = Boolean(models.includes(model) && !sourceError);

    return (
        <AppModal
            open
            centered
            title="相对深度视频"
            width={520}
            onCancel={onClose}
            okText="开始处理"
            okButtonProps={{ disabled: !ready }}
            onOk={() => ready && onConfirm({ model })}
            footer={(_, { OkBtn, CancelBtn }) => (
                <div className="flex items-center justify-between gap-3">
                    <div className="flex shrink-0 gap-2">
                        <CancelBtn />
                        <OkBtn />
                    </div>
                </div>
            )}
        >
            <p className="mb-4 text-sm text-muted-foreground">逐帧生成相对深度视频，用于动作与运镜参考。确认后创建连接原视频的结果节点，原视频保留。</p>
            <p className="mb-4 text-sm text-muted-foreground">源视频最长 {maxSeconds} 秒，分辨率不超过 2K。输出为 HEVC 视频，部分浏览器可能无法直接播放，可下载使用。</p>
            {node.metadata?.durationMs ? <p className="mb-4 text-sm">源视频：{(node.metadata.durationMs / 1000).toFixed(1)} 秒</p> : null}
            {models.length > 1 ? <Select aria-label="深度处理模型" className="mb-4 w-full" value={model} onChange={setModel} options={models.map((value) => ({ value, label: modelDisplayName(config, value) }))} /> : null}
            {!models.length ? (
                <p role="alert" className="text-sm text-destructive">
                    管理员尚未配置可用的相对深度模型。
                </p>
            ) : null}
            {sourceError ? (
                <p role="alert" className="text-sm text-destructive">
                    {sourceError}
                </p>
            ) : null}
        </AppModal>
    );
}
