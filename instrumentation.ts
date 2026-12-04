export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { installProcessShutdown } = await import("./lib/process-shutdown");
  installProcessShutdown();
}
