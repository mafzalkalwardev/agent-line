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
    const first = getRuntime();
    const second = getRuntime();
    expect(first).toBe(second);
    expect(first.version).toBe(RUNTIME_VERSION);
    expect(second.version).toBe(RUNTIME_VERSION);
  });
});
