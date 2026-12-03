import { createHash } from "node:crypto";
import { readFile, stat } from "node:fs/promises";
import path from "node:path";

export const GATEWAY_APK_FILENAME = "agentline-gateway.apk";
export const GATEWAY_APK_DOWNLOAD_PATH = "/downloads/agentline-gateway.apk";

export interface GatewayAppManifest {
  ready: boolean;
  version: string | null;
  versionCode: number | null;
  sha256: string | null;
  size: number | null;
  filename: string;
  downloadPath: string;
}

interface StoredManifest {
  version?: string;
  versionCode?: number;
  sha256?: string;
  size?: number;
  filename?: string;
}

export function gatewayDownloadDir(root = process.cwd()): string {
  return path.join(root, "data", "downloads");
}

export async function readGatewayAppManifest(root = process.cwd()): Promise<GatewayAppManifest> {
  const dir = gatewayDownloadDir(root);
  const apkPath = path.join(dir, GATEWAY_APK_FILENAME);
  const manifestPath = path.join(dir, "agentline-gateway.json");
  const empty: GatewayAppManifest = {
    ready: false,
    version: null,
    versionCode: null,
    sha256: null,
    size: null,
    filename: GATEWAY_APK_FILENAME,
    downloadPath: GATEWAY_APK_DOWNLOAD_PATH,
  };
  let stored: StoredManifest;
  try {
    stored = JSON.parse(await readFile(manifestPath, "utf8")) as StoredManifest;
  } catch {
    return empty;
  }
  let bytes: Buffer;
  try {
    const info = await stat(apkPath);
    if (!info.isFile()) return { ...empty, version: stored.version ?? null, versionCode: stored.versionCode ?? null };
    bytes = await readFile(apkPath);
  } catch {
    return { ...empty, version: stored.version ?? null, versionCode: stored.versionCode ?? null };
  }
  const sha256 = createHash("sha256").update(bytes).digest("hex");
  const ready = Boolean(stored.sha256) && stored.sha256 === sha256 && bytes.length === (stored.size ?? bytes.length);
  return {
    ready,
    version: stored.version ?? null,
    versionCode: stored.versionCode ?? null,
    sha256: ready ? sha256 : null,
    size: ready ? bytes.length : null,
    filename: GATEWAY_APK_FILENAME,
    downloadPath: GATEWAY_APK_DOWNLOAD_PATH,
  };
}

export async function readGatewayApk(root = process.cwd()): Promise<Buffer | null> {
  const manifest = await readGatewayAppManifest(root);
  if (!manifest.ready) return null;
  return readFile(path.join(gatewayDownloadDir(root), GATEWAY_APK_FILENAME));
}
