import { closeDatabase } from "./db";
import { getRuntime } from "./runtime";
import { installShutdown } from "./shutdown";

/** Wired from instrumentation.ts so `next start` exits on SIGTERM instead of waiting for SIGKILL. */
export function installProcessShutdown(): void {
  installShutdown({
    closeStreams: () => getRuntime().shutdown(),
    stopAmi: () => undefined,
    stopAudio: () => undefined,
    closeDb: () => closeDatabase(),
  });
}
