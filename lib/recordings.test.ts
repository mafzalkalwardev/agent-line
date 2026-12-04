import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { RECORDING_WARN_USAGE_BYTES, asteriskCanWriteDir, asteriskIdsFromPasswd, recordingDiskWarning, recordingWriteWarning } from "./recordings";

describe("recording disk warning", () => {
  it("warns when usage exceeds threshold", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "agent-line-rec-"));
    try {
      const result = recordingDiskWarning(dir, RECORDING_WARN_USAGE_BYTES + 1);
      expect(result.warn).toBe(true);
      expect(result.message).toMatch(/recordings use/i);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it("warns when asterisk cannot write the recording directory", () => {
    expect(asteriskIdsFromPasswd("root:x:0:0:root:/root:/bin/bash\nasterisk:x:115:120::/var/lib/asterisk:/bin/false\n")).toEqual({
      uid: 115,
      gid: 120,
    });
    expect(asteriskCanWriteDir(0o755, 1000, 1000, 115, 120)).toBe(false);
    expect(asteriskCanWriteDir(0o2775, 1000, 120, 115, 120)).toBe(true);
    expect(recordingWriteWarning({
      dir: "/opt/agent-line/data/recordings",
      exists: true,
      mode: 0o755,
      uid: 1000,
      gid: 1000,
      asteriskUid: 115,
      asteriskGid: 120,
    })).toMatch(/not writable by user asterisk/);
    expect(recordingWriteWarning({
      dir: "/opt/agent-line/data/recordings",
      exists: true,
      mode: 0o2775,
      uid: 1000,
      gid: 120,
      asteriskUid: 115,
      asteriskGid: 120,
    })).toBeNull();
  });

  it("stays quiet for small usage", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "agent-line-rec-"));
    try {
      const result = recordingDiskWarning(dir, 1024);
      expect(result.warn).toBe(false);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});