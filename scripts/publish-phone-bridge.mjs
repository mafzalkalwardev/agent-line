#!/usr/bin/env node
/**
 * Copy the laptop bridge and its refresh script into the public phone directory.
 * Both are the repo files. Skips when that directory is not on this machine.
 */
import { copyFile, stat } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const defaultRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

export async function publishPhoneBridge({ root = defaultRoot, phoneDir } = {}) {
  const explicit = Boolean(phoneDir || process.env.AGENTLINE_PHONE_DIR);
  const target = phoneDir || process.env.AGENTLINE_PHONE_DIR || "/var/www/agentline-phone";
  try {
    const info = await stat(target);
    if (!info.isDirectory()) throw new Error(`${target} is not a directory`);
  } catch (error) {
    if (error && error.code === "ENOENT" && !explicit) {
      console.log(`Phone web root ${target} is absent; the portal still serves /phone from the repo files.`);
      return { published: false, phoneDir: target };
    }
    throw error;
  }
  const bridge = path.join(root, "asterisk", "sip-bridge", "laptop-client.py");
  const refresh = path.join(root, "setup-packs", "refresh-bridge.ps1");
  await copyFile(bridge, path.join(target, "sip-bridge.py"));
  await copyFile(refresh, path.join(target, "refresh-bridge.ps1"));
  console.log(`Published the current laptop bridge to ${target}`);
  return { published: true, phoneDir: target };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  publishPhoneBridge().catch((error) => {
    console.error(error);
    process.exit(1);
  });
}
