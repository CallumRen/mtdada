import { expect, test } from "bun:test";

test("Docker builds the frontend with the repository Bun version and lockfile", async () => {
    const manifest = await Bun.file(new URL("../package.json", import.meta.url)).json();
    const dockerfile = await Bun.file(new URL("../../Dockerfile", import.meta.url)).text();
    expect(dockerfile).toContain("FROM oven/bun:" + manifest.packageManager.split("@")[1]);
    expect(dockerfile).toContain("bun install --frozen-lockfile");
    expect(dockerfile).toContain("COPY plugin-packages/*.mtdada-plugin ./plugin-packages/");
});
