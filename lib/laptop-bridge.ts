import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";

/** Single source for the laptop bridge script. */
export const LAPTOP_BRIDGE_SOURCE = "asterisk/sip-bridge/laptop-client.py";
export const REFRESH_BRIDGE_SOURCE = "setup-packs/refresh-bridge.ps1";
export const LAPTOP_BRIDGE_PUBLIC_FILE = "sip-bridge.py";
export const REFRESH_BRIDGE_PUBLIC_FILE = "refresh-bridge.ps1";

const BUILD_NAME = /^BRIDGE_BUILD = "([^"]+)"/m;
const BUILD_NUMBER = /^BRIDGE_NUMBER = ([0-9]+)\s*$/m;

export type LaptopBridgeRelease = {
  name: string;
  number: number;
  bytes: Buffer;
  sha256: string;
};

export async function readLaptopBridgeRelease(root = process.cwd()): Promise<LaptopBridgeRelease> {
  const bytes = await readFile(path.join(root, LAPTOP_BRIDGE_SOURCE));
  const text = bytes.toString("utf8");
  const name = text.match(BUILD_NAME)?.[1];
  const numberText = text.match(BUILD_NUMBER)?.[1];
  if (!name || numberText === undefined) {
    throw new Error("laptop bridge is missing BRIDGE_BUILD or BRIDGE_NUMBER");
  }
  return {
    name,
    number: Number(numberText),
    bytes,
    sha256: createHash("sha256").update(bytes).digest("hex"),
  };
}

export async function readRefreshBridgeScript(root = process.cwd()): Promise<Buffer> {
  return readFile(path.join(root, REFRESH_BRIDGE_SOURCE));
}

export async function openPhoneFile(file: string, root = process.cwd()): Promise<Response> {
  if (file === LAPTOP_BRIDGE_PUBLIC_FILE) {
    const release = await readLaptopBridgeRelease(root);
    return phoneFileResponse(release.bytes, LAPTOP_BRIDGE_PUBLIC_FILE, "text/x-python; charset=utf-8", {
      "X-Bridge-Build": release.name,
      "X-Bridge-Number": String(release.number),
    });
  }
  if (file === REFRESH_BRIDGE_PUBLIC_FILE) {
    const bytes = await readRefreshBridgeScript(root);
    return phoneFileResponse(bytes, REFRESH_BRIDGE_PUBLIC_FILE, "text/plain; charset=utf-8");
  }
  return new Response("Not found.", { status: 404, headers: { "Cache-Control": "no-store" } });
}

function phoneFileResponse(bytes: Buffer, filename: string, contentType: string, extra: Record<string, string> = {}): Response {
  return new Response(new Uint8Array(bytes), {
    status: 200,
    headers: {
      "Content-Type": contentType,
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Cache-Control": "no-store",
      ...extra,
    },
  });
}
