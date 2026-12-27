import { create } from "zustand";
import type { MtdadaTransferMode, TransferTarget } from "@/services/api/mtdada-transfer";

type TransferState = {
    exportChoice: { resolve: (mode: MtdadaTransferMode | null) => void; initialMode: MtdadaTransferMode; warning?: string } | null;
    importRequest: { file?: File; target?: TransferTarget; resumeId?: string } | null;
    chooseExport: (signal?: AbortSignal, initialMode?: MtdadaTransferMode, warning?: string) => Promise<MtdadaTransferMode | null>;
    openImport: (request: NonNullable<TransferState["importRequest"]>) => void;
    closeImport: () => void;
    resolveExport: (mode: MtdadaTransferMode | null) => void;
};

export const useMtdadaTransferStore = create<TransferState>((set, get) => ({
    exportChoice: null,
    importRequest: null,
    chooseExport: (signal, initialMode = "internal", warning) =>
        new Promise((resolve) => {
            if (signal?.aborted) {
                resolve(null);
                return;
            }
            get().exportChoice?.resolve(null);
            const finish = (mode: MtdadaTransferMode | null) => {
                signal?.removeEventListener("abort", cancel);
                // 旧选择结束或旧会话中止时，只能关闭自己的弹窗。
                if (get().exportChoice?.resolve === finish) set({ exportChoice: null });
                resolve(mode);
            };
            const cancel = () => finish(null);
            signal?.addEventListener("abort", cancel, { once: true });
            set({ exportChoice: { resolve: finish, initialMode, warning } });
        }),
    resolveExport: (mode) => {
        get().exportChoice?.resolve(mode);
    },
    openImport: (request) => set({ importRequest: request }),
    closeImport: () => set({ importRequest: null }),
}));
