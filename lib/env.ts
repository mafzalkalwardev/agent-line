import fs from "node:fs";
import path from "node:path";

let loaded = false;

export function loadLocalEnv(): void {
  if (loaded) return;
  loaded = true;
  readEnvFile(path.join(process.cwd(), ".env"), false);
  readEnvFile(path.join(process.cwd(), "data", "gateway.env"), true);
}

function readEnvFile(file: string, override: boolean): void {
  if (!fs.existsSync(file)) return;
  const text = fs.readFileSync(file, "utf8");
  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq < 1) continue;
    const key = trimmed.slice(0, eq).trim();
    const value = trimmed.slice(eq + 1).trim();
    if (override || process.env[key] === undefined) process.env[key] = value;
  }
}

export function gatewayConfig(): { host: string; port: string; username: string; password: string } {
  return {
    host: process.env.GATEWAY_HOST?.trim() ?? "",
    port: process.env.GATEWAY_PORT?.trim() || "5060",
    username: process.env.GATEWAY_USERNAME?.trim() ?? "",
    password: process.env.GATEWAY_SIP_PASSWORD ?? "",
  };
}
