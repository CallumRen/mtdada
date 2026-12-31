import { useMemo } from "react";
import { create } from "zustand";
import { persist } from "zustand/middleware";

import { DEFAULT_CLASSIC_SKIN } from "@/lib/skin-themes";
import { themePackFor } from "@/themes/registry";
import { useAppearanceStore } from "./use-appearance-store";
import { useUserStore } from "./use-user-store";

export type PersonalAppearancePreferences = { skinId: string };
const DEFAULT_PREFERENCES: PersonalAppearancePreferences = { skinId: "" };

type AppearancePreferencesStore = {
    byUser: Record<string, PersonalAppearancePreferences>;
    update: (userId: string, patch: Partial<PersonalAppearancePreferences>) => void;
};

export function personalSkin(skinId: string) {
    return skinId === DEFAULT_CLASSIC_SKIN.id ? DEFAULT_CLASSIC_SKIN : themePackFor(skinId)?.skin;
}

function normalizePreferences(value: unknown): PersonalAppearancePreferences {
    const candidate = value && typeof value === "object" ? (value as Partial<PersonalAppearancePreferences>) : {};
    return {
        skinId: typeof candidate.skinId === "string" && candidate.skinId.length <= 128 ? candidate.skinId : "",
    };
}

export const useAppearancePreferencesStore = create<AppearancePreferencesStore>()(
    persist(
        (set) => ({
            byUser: {},
            update: (userId, patch) => {
                if (!userId) throw new Error("An account is required to save appearance preferences");
                if (patch.skinId && !personalSkin(patch.skinId)) throw new Error("Unknown theme");
                set((state) => {
                    const next = { ...state.byUser[userId], ...patch };
                    return { byUser: { ...state.byUser, [userId]: normalizePreferences(next) } };
                });
            },
        }),
        {
            name: "mtdada:personal-appearance",
            partialize: (state) => ({ byUser: state.byUser }),
            merge: (persisted, current) => {
                const saved = persisted && typeof persisted === "object" ? (persisted as Partial<AppearancePreferencesStore>).byUser : undefined;
                const byUser = saved && typeof saved === "object" && !Array.isArray(saved) ? Object.fromEntries(Object.entries(saved).map(([id, preferences]) => [id, normalizePreferences(preferences)])) : {};
                return { ...current, byUser };
            },
        },
    ),
);

export function usePersonalAppearancePreferences() {
    const userId = useUserStore((state) => state.user?.id);
    return useAppearancePreferencesStore((state) => (userId && Object.hasOwn(state.byUser, userId) ? state.byUser[userId] : DEFAULT_PREFERENCES));
}

export function useEffectiveSkin() {
    const siteSkin = useAppearanceStore((state) => state.appearance.activeSkin);
    const preferences = usePersonalAppearancePreferences();
    return personalSkin(preferences.skinId) ?? siteSkin;
}