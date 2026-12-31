import { expect, test } from "bun:test";
import { defaultFeatureAvailability as features } from "../src/stores/use-user-store";

test("internal workspace defaults show creation and use managed channels", () => {
    expect(features).toEqual({
        imageWorkbenchEnabled: true,
        videoWorkbenchEnabled: true,
        taskCenterEnabled: true,
        frontendModelsEnabled: false,
    });
});
