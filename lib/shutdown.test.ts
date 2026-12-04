import { describe, expect, it } from "vitest";
import { SHUTDOWN_DEADLINE_MS, runShutdown } from "./shutdown";

describe("graceful shutdown", () => {
  it("closes streams, AMI, audio, and the database before the process would exit", () => {
    const order: string[] = [];
    runShutdown({
      closeStreams: () => order.push("streams"),
      stopAmi: () => order.push("ami"),
      stopAudio: () => order.push("audio"),
      closeDb: () => order.push("db"),
    });
    expect(order).toEqual(["streams", "ami", "audio", "db"]);
    expect(SHUTDOWN_DEADLINE_MS).toBeLessThanOrEqual(5_000);
  });
});
