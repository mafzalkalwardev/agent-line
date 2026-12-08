import { execFileSync } from "node:child_process";
import { mkdtemp, readFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  LAPTOP_BRIDGE_PUBLIC_FILE,
  LAPTOP_BRIDGE_SOURCE,
  REFRESH_BRIDGE_PUBLIC_FILE,
  REFRESH_BRIDGE_SOURCE,
  openPhoneFile,
  readLaptopBridgeRelease,
} from "./laptop-bridge";
import { listSetupDownloads, openSetupDownload } from "./setup-downloads";

const LEGACY_NAMES = [
  "2026-12-02-hold2",
  "2026-12-02-hold3",
  "2026-12-02-hold4",
  "2026-12-02-hold5",
  "2026-12-03-capture2",
  "2026-12-03-hold6",
];

function legacyClientWouldInstall(remoteName: string, localName: string): boolean {
  if (remoteName && remoteName <= localName) return false;
  return Boolean(remoteName);
}

describe("laptop bridge release", () => {
  it("compares build numbers in the laptop client", () => {
    execFileSync("python3", ["asterisk/sip-bridge/bridge_version_test.py"], { stdio: "pipe" });
  });

  it("keeps the display name newer than every shipped string, and the number above 6", async () => {
    const release = await readLaptopBridgeRelease();
    expect(release.number).toBeGreaterThan(6);
    expect("2026-12-03-capture2" <= "2026-12-03-hold6").toBe(true);
    expect(legacyClientWouldInstall("2026-12-03-capture2", "2026-12-03-hold6")).toBe(false);
    for (const legacy of LEGACY_NAMES) {
      expect(release.name > legacy).toBe(true);
      expect(legacyClientWouldInstall(release.name, legacy)).toBe(true);
    }
  });

  it("serves the setup guide and /phone from the same file", async () => {
    const release = await readLaptopBridgeRelease();
    const source = await readFile(path.join(process.cwd(), LAPTOP_BRIDGE_SOURCE));
    expect(Buffer.compare(release.bytes, source)).toBe(0);

    const raw = await readFile(path.join(process.cwd(), "scripts", "setup-downloads.manifest.json"), "utf8");
    const manifest = JSON.parse(raw) as {
      files: { id: string; version: string; sha256: string; sizeBytes: number }[];
    };
    const pinned = manifest.files.find((file) => file.id === "laptop-link-py");
    expect(pinned?.version).toBe(release.name);
    expect(pinned?.sha256).toBe(release.sha256);
    expect(pinned?.sizeBytes).toBe(release.bytes.length);

    const listed = await listSetupDownloads();
    const row = listed.find((item) => item.id === "laptop-link-py");
    expect(row).toMatchObject({ version: release.name, sha256: release.sha256, ready: true, sizeBytes: release.bytes.length });

    const download = await openSetupDownload("laptop-link-py");
    expect(download?.filename).toBe(LAPTOP_BRIDGE_PUBLIC_FILE);
    expect(download && Buffer.compare(download.stream, release.bytes)).toBe(0);

    const response = await openPhoneFile(LAPTOP_BRIDGE_PUBLIC_FILE);
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(response.headers.get("x-bridge-build")).toBe(release.name);
    expect(response.headers.get("x-bridge-number")).toBe(String(release.number));
    expect(Buffer.compare(Buffer.from(await response.arrayBuffer()), release.bytes)).toBe(0);
  });

  it("points refresh-bridge.ps1 at the current desk file", async () => {
    const script = await readFile(path.join(process.cwd(), REFRESH_BRIDGE_SOURCE), "utf8");
    expect(script).toContain("UPDATE_URL");
    expect(script).toContain("sip-bridge.py");
    expect(script).not.toMatch(/hold5|capture2|nip\.io|\d+\.\d+\.\d+\.\d+/);
    const response = await openPhoneFile(REFRESH_BRIDGE_PUBLIC_FILE);
    expect(response.status).toBe(200);
    expect(await response.text()).toBe(script);
    const missing = await openPhoneFile("other.txt");
    expect(missing.status).toBe(404);
  });

  it("publishes that same bridge into the phone directory", async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), "agentline-phone-"));
    execFileSync("node", ["scripts/publish-phone-bridge.mjs"], {
      env: { ...process.env, AGENTLINE_PHONE_DIR: dir },
      stdio: "pipe",
    });
    const published = await readFile(path.join(dir, LAPTOP_BRIDGE_PUBLIC_FILE));
    const source = await readFile(path.join(process.cwd(), LAPTOP_BRIDGE_SOURCE));
    expect(Buffer.compare(published, source)).toBe(0);
    const refresh = await readFile(path.join(dir, REFRESH_BRIDGE_PUBLIC_FILE), "utf8");
    const packed = await readFile(path.join(process.cwd(), REFRESH_BRIDGE_SOURCE), "utf8");
    expect(refresh).toBe(packed);
  });
});
