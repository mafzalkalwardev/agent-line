#!/usr/bin/env node
/**
 * Copy the Gateway APK into data/downloads for the portal.
 * Does not print or store SIP passwords. The APK is not committed.
 *
 *   node scripts/fetch-gateway-apk.mjs
 *   node scripts/fetch-gateway-apk.mjs --run 47146689245
 *   node scripts/fetch-gateway-apk.mjs --file /path/to/app-debug.apk
 */
import { createHash } from "node:crypto";
import { execFile } from "node:child_process";
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

const exec = promisify(execFile);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const outDir = path.join(root, "data", "downloads");
const apkName = "agentline-gateway.apk";
const repo = process.env.GITHUB_REPOSITORY || "mafzalkalwardev/agent-line";

function arg(name) {
  const index = process.argv.indexOf(name);
  return index === -1 ? "" : process.argv[index + 1] || "";
}

async function versionFromGradle() {
  const file = path.join(root, "android/agentline-gateway/app/build.gradle.kts");
  const text = await readFile(file, "utf8");
  const version = text.match(/versionName\s*=\s*"([^"]+)"/)?.[1] || "0.0.0";
  const versionCode = Number(text.match(/versionCode\s*=\s*(\d+)/)?.[1] || 0);
  return { version, versionCode };
}

async function downloadRun(runId) {
  const dest = path.join(outDir, "src");
  await mkdir(dest, { recursive: true });
  await exec("gh", ["run", "download", runId, "--repo", repo, "--name", "agentline-gateway-debug", "--dir", dest], {
    cwd: root,
  });
  return dest;
}

async function latestSuccessfulRun() {
  const { stdout } = await exec(
    "gh",
    [
      "run",
      "list",
      "--repo",
      repo,
      "--workflow",
      "android-gateway.yml",
      "--status",
      "success",
      "--limit",
      "1",
      "--json",
      "databaseId,headSha,conclusion",
    ],
    { cwd: root },
  );
  const rows = JSON.parse(stdout);
  if (!rows[0]?.databaseId) throw new Error("No successful android-gateway run.");
  return String(rows[0].databaseId);
}

async function findApk(dir) {
  const entries = await readdir(dir, { recursive: true });
  const apk = entries.find((name) => String(name).endsWith(".apk"));
  if (!apk) throw new Error(`No APK in ${dir}`);
  return path.join(dir, String(apk));
}

async function main() {
  const fileArg = arg("--file");
  const runArg = arg("--run");
  let source = fileArg;
  let sourceRun = runArg;
  if (!source) {
    sourceRun = runArg || (await latestSuccessfulRun());
    const dir = await downloadRun(sourceRun);
    source = await findApk(dir);
  }
  const bytes = await readFile(source);
  const sha256 = createHash("sha256").update(bytes).digest("hex");
  const { version, versionCode } = await versionFromGradle();
  await mkdir(outDir, { recursive: true });
  await writeFile(path.join(outDir, apkName), bytes);
  const manifest = {
    version,
    versionCode,
    sha256,
    size: bytes.length,
    filename: apkName,
    sourceRun: sourceRun || null,
  };
  await writeFile(path.join(outDir, "agentline-gateway.json"), `${JSON.stringify(manifest, null, 2)}\n`);
  console.log(`${apkName} ${version} (${versionCode})`);
  console.log(`sha256 ${sha256}`);
  console.log(`size ${bytes.length}`);
  console.log(`wrote ${outDir}`);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
