import { readFile, stat } from "node:fs/promises";
import path from "node:path";
import { readLaptopBridgeRelease } from "./laptop-bridge";

export type SetupDownloadId =
  | "voice-sip-agent-apk"
  | "shizuku-apk"
  | "voice-sip-agent-source"
  | "voice-sip-agent-license"
  | "shizuku-license"
  | "third-party-notices"
  | "laptop-link-py"
  | "laptop-link-bat"
  | "phone-fix-bat";

type ManifestFile = {
  id: SetupDownloadId;
  filename: string;
  contentType: string;
  version: string;
  sha256?: string | null;
  sizeBytes?: number | null;
  upstreamUrl?: string;
  sourcePath?: string;
};

type Manifest = {
  version: number;
  voiceSipAgent: { release: string; packageName: string };
  shizuku: { release: string };
  files: ManifestFile[];
};

const MANIFEST_PATH = path.join(process.cwd(), "scripts", "setup-downloads.manifest.json");
const DOWNLOAD_DIR = path.join(process.cwd(), "data", "setup-downloads");

let cachedManifest: Manifest | null = null;

async function loadManifest(): Promise<Manifest> {
  if (cachedManifest) return cachedManifest;
  const raw = await readFile(MANIFEST_PATH, "utf8");
  cachedManifest = JSON.parse(raw) as Manifest;
  return cachedManifest;
}

export async function listSetupDownloads(): Promise<
  {
    id: SetupDownloadId;
    filename: string;
    version: string;
    sizeBytes: number | null;
    sha256: string | null;
    ready: boolean;
    packageName?: string;
  }[]
> {
  const manifest = await loadManifest();
  const rows = [];
  for (const file of manifest.files) {
    if (file.id === "laptop-link-py") {
      const release = await readLaptopBridgeRelease();
      rows.push({
        id: file.id,
        filename: file.filename,
        version: release.name,
        sizeBytes: release.bytes.length,
        sha256: release.sha256,
        ready: true,
      });
      continue;
    }
    const dest = path.join(DOWNLOAD_DIR, file.filename);
    let ready = false;
    let sizeBytes = file.sizeBytes ?? null;
    try {
      const info = await stat(dest);
      ready = info.isFile();
      sizeBytes = info.size;
    } catch {
      ready = false;
    }
    rows.push({
      id: file.id,
      filename: file.filename,
      version: file.version,
      sizeBytes,
      sha256: file.sha256 ?? null,
      ready,
      packageName: file.id === "voice-sip-agent-apk" ? manifest.voiceSipAgent.packageName : undefined,
    });
  }
  return rows;
}

export async function openSetupDownload(
  id: string,
): Promise<{ stream: Buffer; filename: string; contentType: string } | null> {
  const manifest = await loadManifest();
  const file = manifest.files.find((row) => row.id === id);
  if (!file) return null;
  if (file.id === "laptop-link-py") {
    const release = await readLaptopBridgeRelease();
    return { stream: release.bytes, filename: file.filename, contentType: file.contentType };
  }
  const dest = path.join(DOWNLOAD_DIR, file.filename);
  try {
    const stream = await readFile(dest);
    return { stream, filename: file.filename, contentType: file.contentType };
  } catch {
    return null;
  }
}

export async function setupDownloadMeta(): Promise<{
  voiceSipAgent: Manifest["voiceSipAgent"];
  shizuku: Manifest["shizuku"];
}> {
  const manifest = await loadManifest();
  return { voiceSipAgent: manifest.voiceSipAgent, shizuku: manifest.shizuku };
}