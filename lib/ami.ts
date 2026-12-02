import net from "node:net";
import { EventEmitter } from "node:events";

export type AmiFrame = Record<string, string>;

export function parseAmiFrames(buffer: string): { frames: AmiFrame[]; rest: string } {
  const frames: AmiFrame[] = [];
  let rest = buffer.replace(/\n/g, "\r\n").replace(/\r\r\n/g, "\r\n");
  while (true) {
    const splitAt = rest.indexOf("\r\n\r\n");
    if (splitAt === -1) break;
    const raw = rest.slice(0, splitAt);
    rest = rest.slice(splitAt + 4);
    const frame: AmiFrame = {};
    for (const line of raw.split("\r\n")) {
      const colon = line.indexOf(":");
      if (colon === -1) continue;
      frame[line.slice(0, colon).trim()] = line.slice(colon + 1).trim();
    }
    if (Object.keys(frame).length > 0) frames.push(frame);
  }
  return { frames, rest };
}

export function formatAmiAction(fields: Record<string, string>, variables?: Record<string, string>): string {
  let out = "";
  for (const [key, value] of Object.entries(fields)) out += `${key}: ${value}\r\n`;
  for (const [key, value] of Object.entries(variables ?? {})) out += `Variable: ${key}=${value}\r\n`;
  return `${out}\r\n`;
}

interface Pending {
  resolve: (frame: AmiFrame) => void;
  reject: (error: Error) => void;
  timer: NodeJS.Timeout;
}

export class AmiClient extends EventEmitter {
  private socket: net.Socket | null = null;
  private buffer = "";
  private pending = new Map<string, Pending>();
  private sequence = 1;
  private loggedIn = false;
  private loginSent = false;
  private stopped = false;
  private reconnectTimer: NodeJS.Timeout | null = null;

  constructor(
    private readonly options: { host: string; port: number; username: string; secret: string },
  ) {
    super();
  }

  start(): void {
    this.stopped = false;
    this.connect();
  }

  stop(): void {
    this.stopped = true;
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    this.socket?.destroy();
    this.rejectAll(new Error("AMI stopped"));
  }

  action(
    fields: Record<string, string>,
    variables?: Record<string, string>,
    timeoutMs = 8000,
    prepare?: (actionId: string) => void,
  ): Promise<AmiFrame> {
    if (!this.socket || !this.loggedIn) return Promise.reject(new Error("AMI is not connected"));
    const actionId = `a${this.sequence++}`;
    prepare?.(actionId);
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(actionId);
        reject(new Error("AMI timed out"));
      }, timeoutMs);
      this.pending.set(actionId, { resolve, reject, timer });
      this.socket?.write(formatAmiAction({ ...fields, ActionID: actionId }, variables));
    });
  }

  private connect(): void {
    if (this.stopped) return;
    const socket = net.connect({ host: this.options.host, port: this.options.port });
    this.socket = socket;
    this.buffer = "";
    this.loggedIn = false;
    this.loginSent = false;
    socket.setEncoding("utf8");
    socket.on("data", (chunk: string) => this.onData(chunk));
    socket.on("error", () => undefined);
    socket.on("close", () => {
      this.loggedIn = false;
      this.loginSent = false;
      this.rejectAll(new Error("AMI connection closed"));
      this.emit("down");
      this.scheduleReconnect();
    });
  }

  private scheduleReconnect(): void {
    if (this.stopped || this.reconnectTimer) return;
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      this.connect();
    }, 3000);
  }

  private onData(chunk: string): void {
    this.buffer += chunk;
    if (!this.loginSent && this.buffer.includes("Asterisk Call Manager")) {
      const lineEnd = this.buffer.indexOf("\n");
      if (lineEnd === -1) return;
      this.buffer = this.buffer.slice(lineEnd + 1).replace(/^\r?\n/, "");
      this.loginSent = true;
      this.socket?.write(
        formatAmiAction({
          Action: "Login",
          Username: this.options.username,
          Secret: this.options.secret,
          Events: "on",
          ActionID: "login",
        }),
      );
    }
    const parsed = parseAmiFrames(this.buffer);
    this.buffer = parsed.rest;
    for (const frame of parsed.frames) this.onFrame(frame);
  }

  private onFrame(frame: AmiFrame): void {
    const actionId = frame.ActionID;
    if (actionId && frame.Response && this.pending.has(actionId)) {
      const pending = this.pending.get(actionId)!;
      this.pending.delete(actionId);
      clearTimeout(pending.timer);
      if (frame.Response === "Success") pending.resolve(frame);
      else pending.reject(new Error(frame.Message || "AMI action failed"));
      return;
    }
    if (actionId === "login" && frame.Response) {
      if (frame.Response === "Success") {
        this.loggedIn = true;
        this.emit("ready");
      } else {
        this.emit("down");
        this.socket?.destroy();
      }
      return;
    }
    if (frame.Event) this.emit("event", frame);
  }

  private rejectAll(error: Error): void {
    for (const pending of this.pending.values()) {
      clearTimeout(pending.timer);
      pending.reject(error);
    }
    this.pending.clear();
  }
}
