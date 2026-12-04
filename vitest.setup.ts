import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const asteriskRoot = fs.mkdtempSync(path.join(os.tmpdir(), "agent-line-asterisk-"));
process.env.AGENT_LINE_ASTERISK_ROOT = asteriskRoot;
process.env.AGENT_LINE_DISABLE_AMI ||= "1";
process.env.AGENT_LINE_DISABLE_AUDIO ||= "1";
if (!process.env.DATABASE_PATH) {
  process.env.DATABASE_PATH = path.join(os.tmpdir(), `agent-line-test-${process.pid}.db`);
}
