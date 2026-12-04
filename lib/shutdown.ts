/** How long systemd may wait is 90s. This process leaves before that. */
export const SHUTDOWN_DEADLINE_MS = 5_000;

export type ShutdownHooks = {
  closeStreams: () => void;
  stopAmi: () => void;
  stopAudio: () => void;
  closeDb: () => void;
};

/** Closes the long-lived handles that otherwise keep the Node process up after SIGTERM. */
export function runShutdown(hooks: ShutdownHooks): void {
  hooks.closeStreams();
  hooks.stopAmi();
  hooks.stopAudio();
  hooks.closeDb();
}

let installed = false;

export function installShutdown(hooks: ShutdownHooks, exit: (code: number) => void = (code) => process.exit(code)): void {
  if (installed) return;
  installed = true;
  const stop = () => {
    const timer = setTimeout(() => exit(1), SHUTDOWN_DEADLINE_MS);
    timer.unref?.();
    try {
      runShutdown(hooks);
      clearTimeout(timer);
      exit(0);
    } catch {
      clearTimeout(timer);
      exit(1);
    }
  };
  process.once("SIGTERM", stop);
  process.once("SIGINT", stop);
}
