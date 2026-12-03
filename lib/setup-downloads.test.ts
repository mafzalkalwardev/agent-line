import { readFile } from "node:fs/promises";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { VOICE_SIP_AGENT_PACKAGE, VOICE_SIP_AGENT_VERSION } from "./setup-guide-content";

describe("setup downloads manifest", () => {
  it("pins Voice SIP Agent package our bridge expects", async () => {
    const raw = await readFile(path.join(process.cwd(), "scripts", "setup-downloads.manifest.json"), "utf8");
    const manifest = JSON.parse(raw) as { voiceSipAgent: { release: string; packageName: string } };
    expect(manifest.voiceSipAgent.release).toBe(`v${VOICE_SIP_AGENT_VERSION}`);
    expect(manifest.voiceSipAgent.packageName).toBe(VOICE_SIP_AGENT_PACKAGE);
  });
});