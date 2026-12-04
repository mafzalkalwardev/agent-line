import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { RUNTIME_VERSION, getRuntime } from "./runtime";

beforeAll(() => {
  process.env.DATABASE_PATH = path.join(os.tmpdir(), `agent-line-runtime-${process.pid}.db`);
  process.env.AGENT_LINE_DISABLE_AMI = "1";
  process.env.AGENT_LINE_DISABLE_AUDIO = "1";
  process.env.SESSION_SECRET ||= "runtime-singleton-test";
});

describe("getRuntime", () => {
  it("returns the same instance across calls", () => {
    const live = path.join(process.cwd(), "asterisk", "generated", "pjsip_agents.conf");
    const before = fs.existsSync(live) ? fs.readFileSync(live, "utf8") : null;
    const first = getRuntime();
    const second = getRuntime();
    expect(first).toBe(second);
    expect(first.version).toBe(RUNTIME_VERSION);
    expect(second.version).toBe(RUNTIME_VERSION);
    const override = process.env.AGENT_LINE_ASTERISK_ROOT;
    expect(override && override !== process.cwd()).toBeTruthy();
    expect(fs.existsSync(path.join(override!, "asterisk", "generated", "pjsip_agents.conf"))).toBe(true);
    const after = fs.existsSync(live) ? fs.readFileSync(live, "utf8") : null;
    expect(after).toBe(before);
  });
});
