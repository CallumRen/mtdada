import { create } from "zustand";
import { persist } from "zustand/middleware";

export const MTDADA_PROMPT_FONT_SIZES = [10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20] as const;
export const DEFAULT_MTDADA_PROMPT_FONT_SIZE = 16;

export function normalizeMtdadaPromptFontSize(value: unknown): number {
    return typeof value === "number" && Number.isFinite(value) ? Math.min(20, Math.max(10, Math.round(value))) : DEFAULT_MTDADA_PROMPT_FONT_SIZE;
}

type MtdadaPromptPreferences = {
    fontSize: number;
    setFontSize: (fontSize: number) => void;
};

export const useMtdadaPromptPreferencesStore = create<MtdadaPromptPreferences>()(
    persist(
        (set) => ({
            fontSize: DEFAULT_MTDADA_PROMPT_FONT_SIZE,
            setFontSize: (fontSize) => set({ fontSize: normalizeMtdadaPromptFontSize(fontSize) }),
        }),
        {
            name: "mtdada:board-prompt-preferences",
            partialize: ({ fontSize }) => ({ fontSize }),
            merge: (persisted, current) => ({
                ...current,
                fontSize: normalizeMtdadaPromptFontSize((persisted as Partial<MtdadaPromptPreferences> | null)?.fontSize),
            }),
        },
    ),
);
