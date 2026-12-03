import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { RECORDING_WARN_USAGE_BYTES, recordingDiskWarning } from "./recordings";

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