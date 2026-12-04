import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { RECORDING_WARN_USAGE_BYTES, asteriskAclAllowsWrite, asteriskCanWriteDir, asteriskIdsFromPasswd, mixMonitorAction, pickRecordingFile, recordingDiskWarning, recordingLookupPaths, recordingNoticePresent, recordingNoticeWarning, recordingWriteWarning } from "./recordings";
import { renderRecordingNotice } from "./asterisk-files";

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
    const acl = "user::rwx\nuser:asterisk:rwx\ngroup::r-x\nother::r-x\n";
    expect(asteriskAclAllowsWrite(acl)).toBe(true);
    expect(recordingWriteWarning({
      dir: "/opt/agent-line/data/recordings",
      exists: true,
      mode: 0o755,
      uid: 1000,
      gid: 1000,
      asteriskUid: 115,
      asteriskGid: 120,
      aclText: acl,
    })).toBeNull();
    expect(recordingWriteWarning({
      dir: "/opt/agent-line/data/recordings",
      exists: true,
      mode: 0o755,
      uid: 1000,
      gid: 1000,
      asteriskUid: 115,
      asteriskGid: 120,
      recentSuccess: true,
    })).toBeNull();
  });

  it("records AudioSocket calls to a wav file without the bridge-only option", () => {
    const action = mixMonitorAction("/opt/agent-line/data/recordings/call-93-1");
    expect(action).toEqual({ File: "/opt/agent-line/data/recordings/call-93-1.wav" });
    expect(action).not.toHaveProperty("Options");
    expect(action).not.toHaveProperty("Format");
    expect(mixMonitorAction("/tmp/call.wav").File).toBe("/tmp/call.wav");
    const paths = recordingLookupPaths("/tmp/call-1.wav");
    expect(paths[0]).toBe("/tmp/call-1.wav");
    expect(paths).toContain("/tmp/call-1.raw");
    expect(pickRecordingFile([
      { path: "/tmp/call-1.wav", bytes: 0 },
      { path: "/tmp/call-1.raw", bytes: 320 },
    ])).toEqual({ path: "/tmp/call-1.raw", bytes: 320 });
    expect(pickRecordingFile([
      { path: "/tmp/call-1.wav", bytes: 640 },
      { path: "/tmp/call-1.raw", bytes: 320 },
    ])?.path).toBe("/tmp/call-1.wav");
    expect(recordingNoticePresent("No such file or directory")).toBe(false);
    expect(recordingNoticePresent("File custom/call-recording-notice found\nFormat: wav\n")).toBe(true);
    expect(recordingNoticeWarning(true, false)).toMatch(/skip that playback/);
    expect(recordingNoticeWarning(false, false)).toBeNull();
    expect(renderRecordingNotice(false)).not.toContain("Playback");
    expect(renderRecordingNotice(true)).toContain("Playback(custom/call-recording-notice)");
    expect(renderRecordingNotice(true)).toContain("STAT(f,");
    // STAT(f,...) yields "0" for a missing file, so an empty-string test never skips.
    expect(renderRecordingNotice(true)).toContain("= 0]?agentline-notice-skip");
    expect(renderRecordingNotice(true)).not.toContain('" = ""');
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