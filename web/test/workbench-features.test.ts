import { expect, test } from "bun:test";
import { defaultFeatureAvailability as features } from "../src/stores/use-user-store";

test("internal workspace defaults show creation and use managed channels", () => {
    expect(features.imageWorkbenchEnabled).toBe(true);
    expect(features.videoWorkbenchEnabled).toBe(true);
    expect(features.taskCenterEnabled).toBe(true);
    expect(features.teamsEnabled).toBe(false);
    expect(features.creditsEnabled).toBe(false);
    expect(features.shortDramaEnabled).toBe(false);
    expect(features.ecommerceEnabled).toBe(false);
    expect(features.localBridgeEnabled).toBe(false);
    expect(features.customChannelsEnabled).toBe(false);
    expect(features.pluginCenterEnabled).toBe(false);
});
