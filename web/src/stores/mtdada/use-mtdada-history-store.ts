import { create } from "zustand";
import { persist, type PersistStorage } from "zustand/middleware";
import { localForageStorageForScope } from "@/lib/localforage-storage";
import type { MtdadaProject } from "@/stores/mtdada/use-mtdada-store";

export type DeletedMtdadaHistoryItem = {
    id: string;
    title: string;
    createdAt: string;
    updatedAt: string;
    deletedAt: string;
    nodeCount: number;
    coverUrl?: string;
};

type MtdadaHistoryStore = {
    deletedProjects: DeletedMtdadaHistoryItem[];
    recordDeletedProjects: (projects: MtdadaProject[]) => void;
    removeDeletedHistoryItem: (id: string) => void;
    clearDeletedHistory: () => void;
};

export const MTDADA_HISTORY_STORE_KEY = "mtdada:deleted_history_store";

const historyStorage: PersistStorage<MtdadaHistoryStore> = {
    getItem: async (name) => {
        const value = await localForageStorageForScope().getItem(name);
        return value ? JSON.parse(value) : null;
    },
    setItem: (name, value) => localForageStorageForScope().setItem(name, JSON.stringify(value)),
    removeItem: (name) => localForageStorageForScope().removeItem(name),
};

export const useMtdadaHistoryStore = create<MtdadaHistoryStore>()(
    persist(
        (set) => ({
            deletedProjects: [],
            recordDeletedProjects: (projects) => {
                const now = new Date().toISOString();
                const newItems: DeletedMtdadaHistoryItem[] = projects.map((p) => ({
                    id: p.id,
                    title: p.title || "未命名画布",
                    createdAt: p.createdAt || p.updatedAt || now,
                    updatedAt: p.updatedAt || now,
                    deletedAt: now,
                    nodeCount: p.nodes?.length || 0,
                }));
                set((state) => {
                    const existingIds = new Set(newItems.map((item) => item.id));
                    const filtered = state.deletedProjects.filter((item) => !existingIds.has(item.id));
                    return {
                        deletedProjects: [...newItems, ...filtered].slice(0, 200),
                    };
                });
            },
            removeDeletedHistoryItem: (id) =>
                set((state) => ({
                    deletedProjects: state.deletedProjects.filter((item) => item.id !== id),
                })),
            clearDeletedHistory: () => set({ deletedProjects: [] }),
        }),
        {
            name: MTDADA_HISTORY_STORE_KEY,
            storage: historyStorage,
        },
    ),
);
