import { useState } from "react";

import { MtdadaCollageDialog } from "@/components/mtdada/mtdada-collage-dialog";
import { DEFAULT_COLLAGE_CONFIG, reconcileCollageSlots } from "@/lib/mtdada/mtdada-collage";
import type { PixelSize } from "@/lib/mtdada/image-operation-plan";
import type { MtdadaNodeData } from "@/types/mtdada";

type MtdadaImageCollageDialogProps = {
    sources: MtdadaNodeData[];
    onSave: (blob: Blob, size: PixelSize) => Promise<void>;
    onClose: () => void;
};

export function MtdadaImageCollageDialog({ sources, onSave, onClose }: MtdadaImageCollageDialogProps) {
    const [config, setConfig] = useState(() =>
        reconcileCollageSlots(
            DEFAULT_COLLAGE_CONFIG,
            sources.map(({ id }) => id),
        ),
    );

    return (
        <MtdadaCollageDialog
            config={config}
            sources={sources}
            canSave
            onChange={setConfig}
            onClose={onClose}
            onSave={async (_config, blob, size) => {
                await onSave(blob, size);
                onClose();
            }}
        />
    );
}
