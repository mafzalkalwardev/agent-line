#!/usr/bin/env node
/**
 * Fetch pinned setup files at deploy time. Does not commit APKs to git.
 * Verifies SHA-256 for entries that define sha256 in the manifest.
 */
import { createHash } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const manifestPath = path.join(root, "scripts", "setup-downloads.manifest.json");
const outDir = path.join(root, "data", "setup-downloads");

async function sha256File(filePath) {
  const buf = await readFile(filePath);
  return createHash("sha256").update(buf).digest("hex");
}

async function sha256Buffer(buf) {
  return createHash("sha256").update(buf).digest("hex");
}

async function fetchUrl(url) {
  const res = await fetch(url, { redirect: "follow" });
  if (!res.ok) throw new Error(`GET ${url} → ${res.status}`);
  const buf = Buffer.from(await res.arrayBuffer());
  return buf;
}

async function writeVerified(outPath, buf, expectedSha) {
  const hash = await sha256Buffer(buf);
  if (expectedSha && hash !== expectedSha.toLowerCase()) {
    throw new Error(`${path.basename(outPath)} sha256 mismatch: got ${hash}, want ${expectedSha}`);
  }
  await writeFile(outPath, buf);
  return { sha256: hash, sizeBytes: buf.length };
}

async function main() {
  const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
  await mkdir(outDir, { recursive: true });
  const summary = [];

  for (const file of manifest.files) {
    const dest = path.join(outDir, file.filename);
    if (file.upstreamUrl) {
      const buf = await fetchUrl(file.upstreamUrl);
      const meta = await writeVerified(dest, buf, file.sha256 ?? undefined);
      if (!file.sha256) {
        file.sha256 = meta.sha256;
        file.sizeBytes = meta.sizeBytes;
      } else if (file.sizeBytes && meta.sizeBytes !== file.sizeBytes) {
        console.warn(`Size drift for ${file.id}: manifest ${file.sizeBytes}, actual ${meta.sizeBytes}`);
        file.sizeBytes = meta.sizeBytes;
      }
      summary.push({ id: file.id, ok: true, sha256: meta.sha256 });
      continue;
    }
    if (file.sourcePath) {
      const src = path.join(root, file.sourcePath);
      const buf = await readFile(src);
      const meta = await writeVerified(dest, buf, file.sha256 ?? undefined);
      file.sha256 = file.sha256 ?? meta.sha256;
      file.sizeBytes = meta.sizeBytes;
      summary.push({ id: file.id, ok: true, sha256: meta.sha256 });
      continue;
    }
    throw new Error(`File ${file.id} has no upstreamUrl or sourcePath`);
  }

  await writeFile(`${manifestPath}.fetched`, `${new Date().toISOString()}\n${JSON.stringify(summary, null, 2)}\n`);
  console.log(`Setup downloads written to ${outDir}`);
  for (const row of summary) console.log(`  ${row.id} ${row.sha256}`);
  const { publishPhoneBridge } = await import("./publish-phone-bridge.mjs");
  await publishPhoneBridge({ root });
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});