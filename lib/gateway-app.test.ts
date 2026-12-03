import { createHash } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { readGatewayAppManifest } from "./gateway-app";

describe("gateway app manifest", () => {
  it("reports version, sha256, and size only when the file matches", async () => {
    const root = path.join(os.tmpdir(), `gw-apk-${process.pid}-${Date.now()}`);
    const dir = path.join(root, "data", "downloads");
    await mkdir(dir, { recursive: true });
    const bytes = Buffer.from("apk-bytes");
    const sha256 = createHash("sha256").update(bytes).digest("hex");
    await writeFile(path.join(dir, "agentline-gateway.apk"), bytes);
    await writeFile(
      path.join(dir, "agentline-gateway.json"),
      JSON.stringify({ version: "1.0.0", versionCode: 9, sha256, size: bytes.length }),
    );
    const manifest = await readGatewayAppManifest(root);
    expect(manifest).toMatchObject({
      ready: true,
      version: "1.0.0",
      versionCode: 9,
      sha256,
      size: bytes.length,
      downloadPath: "/downloads/agentline-gateway.apk",
    });
    await writeFile(path.join(dir, "agentline-gateway.apk"), Buffer.from("tampered"));
    expect((await readGatewayAppManifest(root)).ready).toBe(false);
  });
});
