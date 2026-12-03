import crypto from "node:crypto";
import http from "node:http";
import net from "node:net";
import { formatUuid } from "./audio-id";
import { AUDIO_KIND, FRAME_BYTES, HANGUP_KIND, UUID_KIND, decodePackets, encodePacket, silenceFrame } from "./audio-packet";

const AUDIO_PORT = 9092;
const BROWSER_PORT = 9093;
const WS_GUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11";
const quiet = silenceFrame();

interface BrowserPeer {
  socket: net.Socket;
  buffer: Buffer;
}

interface Room {
  asterisk?: net.Socket;
  browsers: Set<BrowserPeer>;
  mic: Buffer;
  pump?: NodeJS.Timeout;
  frames: number;
  peak: number;
  upFrames: number;
  upPeak: number;
}

const rooms = new Map<string, Room>();
let tcp: net.Server | null = null;
let web: http.Server | null = null;

function roomFor(uuid: string): Room {
  const existing = rooms.get(uuid);
  if (existing) return existing;
  const created: Room = { browsers: new Set(), mic: Buffer.alloc(0), frames: 0, peak: 0, upFrames: 0, upPeak: 0 };
  rooms.set(uuid, created);
  return created;
}

function pump(room: Room): void {
  const socket = room.asterisk;
  if (!socket || socket.destroyed) return;
  let frame: Buffer;
  if (room.mic.length >= FRAME_BYTES) {
    frame = room.mic.subarray(0, FRAME_BYTES);
    room.mic = Buffer.from(room.mic.subarray(FRAME_BYTES));
    room.upFrames += 1;
    for (let i = 0; i + 1 < frame.length; i += 32) {
      const sample = Math.abs(frame.readInt16LE(i));
      if (sample > room.upPeak) room.upPeak = sample;
    }
    if (room.upFrames === 25 || room.upFrames % 250 === 0) {
      console.log(`audio upstream frames ${room.upFrames} peak ${room.upPeak}`);
    }
  } else {
    frame = quiet;
  }
  if (socket.writableLength < 65536) socket.write(encodePacket(AUDIO_KIND, frame));
}

/** Tell Asterisk to leave AudioSocket when the desk ends a call. */
export function hangupCallAudio(callUuid: string): void {
  const room = rooms.get(callUuid);
  if (!room) return;
  if (room.asterisk) releaseAsterisk(room.asterisk);
  if (room.pump) clearInterval(room.pump);
  room.pump = undefined;
  room.asterisk = undefined;
  rooms.delete(callUuid);
}

function startPump(room: Room): void {
  if (room.pump) return;
  room.pump = setInterval(() => pump(room), 20);
}

function sendToBrowsers(room: Room, payload: Buffer): void {
  room.frames += 1;
  for (let i = 0; i + 1 < payload.length; i += 32) {
    const sample = Math.abs(payload.readInt16LE(i));
    if (sample > room.peak) room.peak = sample;
  }
  if (room.frames === 25 || room.frames % 250 === 0) console.log(`audio level frames ${room.frames} peak ${room.peak}`);
  for (const peer of room.browsers) sendFrame(peer.socket, 0x2, payload);
}

function bytes(input: Buffer | string | Uint8Array): Buffer {
  return (typeof input === "string" ? Buffer.from(input) : Buffer.from(input)) as Buffer;
}

/**
 * A newer AudioSocket (the answered Infinix leg) took this call's audio.
 * Hang the older one up cleanly. Leaving it open but no longer pumped makes
 * Asterisk's AudioSocket hit its 2 s idle timeout and hang up its channel,
 * which drops the whole call about 3 s after pickup.
 */
export function releaseAsterisk(socket: net.Socket): void {
  if (socket.destroyed) return;
  try {
    socket.end(encodePacket(HANGUP_KIND, Buffer.alloc(0)));
  } catch {
    socket.destroy();
  }
}

function attachAsterisk(socket: net.Socket): void {
  let buffer = Buffer.alloc(0);
  let uuid = "";
  socket.on("data", (chunk) => {
    buffer = Buffer.concat([buffer, bytes(chunk)]) as typeof buffer;
    const decoded = decodePackets(buffer);
    buffer = bytes(decoded.rest) as typeof buffer;
    for (const packet of decoded.packets) {
      if (!uuid && packet.type === UUID_KIND && packet.payload.length >= 16) {
        uuid = formatUuid(packet.payload);
        const room = roomFor(uuid);
        const previous = room.asterisk;
        room.asterisk = socket;
        if (previous && previous !== socket) releaseAsterisk(previous);
        startPump(room);
        console.log(`phone audio ${uuid}`);
        continue;
      }
      if (uuid && packet.type === AUDIO_KIND && packet.payload.length > 0) {
        sendToBrowsers(roomFor(uuid), packet.payload);
      }
    }
  });
  const leave = () => {
    if (!uuid) return;
    const room = rooms.get(uuid);
    if (!room || room.asterisk !== socket) return;
    room.asterisk = undefined;
    if (room.pump) clearInterval(room.pump);
    room.pump = undefined;
    if (room.browsers.size === 0) rooms.delete(uuid);
  };
  socket.on("close", leave);
  socket.on("error", leave);
}

function sendFrame(socket: net.Socket, opcode: number, payload: Buffer): void {
  if (socket.destroyed) return;
  const header = payload.length < 126 ? Buffer.alloc(2) : Buffer.alloc(4);
  header[0] = 0x80 | opcode;
  if (payload.length < 126) header[1] = payload.length;
  else {
    header[1] = 126;
    header.writeUInt16BE(payload.length, 2);
  }
  socket.write(Buffer.concat([header, payload]));
}

function takeFrames(buffer: Buffer): { frames: { opcode: number; payload: Buffer }[]; rest: Buffer } {
  const frames: { opcode: number; payload: Buffer }[] = [];
  let offset = 0;
  while (buffer.length - offset >= 2) {
    const opcode = buffer[offset] & 0x0f;
    const masked = (buffer[offset + 1] & 0x80) !== 0;
    let length = buffer[offset + 1] & 0x7f;
    let header = 2;
    if (length === 126) {
      if (buffer.length - offset < 4) break;
      length = buffer.readUInt16BE(offset + 2);
      header = 4;
    } else if (length === 127) {
      if (buffer.length - offset < 10) break;
      const wide = buffer.readBigUInt64BE(offset + 2);
      if (wide > 1_000_000n) return { frames, rest: Buffer.alloc(0) };
      length = Number(wide);
      header = 10;
    }
    const maskLen = masked ? 4 : 0;
    if (buffer.length - offset < header + maskLen + length) break;
    const maskAt = offset + header;
    const start = maskAt + maskLen;
    const raw = buffer.subarray(start, start + length);
    const payload = Buffer.alloc(length);
    if (masked) {
      for (let i = 0; i < length; i += 1) payload[i] = raw[i] ^ buffer[maskAt + (i & 3)];
    } else {
      raw.copy(payload);
    }
    frames.push({ opcode, payload });
    offset = start + length;
  }
  return { frames, rest: Buffer.from(buffer.subarray(offset)) };
}

function tokenFromCookie(header: string | undefined): string | null {
  const part = (header ?? "")
    .split(";")
    .map((item) => item.trim())
    .find((item) => item.startsWith("agent_line="));
  if (!part) return null;
  try {
    return decodeURIComponent(part.slice("agent_line=".length));
  } catch {
    return null;
  }
}

function acceptUpgrade(socket: net.Socket, key: string): void {
  const accept = crypto.createHash("sha1").update(key + WS_GUID).digest("base64");
  socket.write(
    `HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`,
  );
}

export function stopCallAudio(): void {
  for (const room of rooms.values()) {
    if (room.pump) clearInterval(room.pump);
    room.asterisk?.destroy();
    for (const peer of room.browsers) peer.socket.destroy();
  }
  rooms.clear();
  tcp?.close();
  web?.close();
  tcp = null;
  web = null;
}

export function startCallAudio(authorize: (token: string | null, callUuid: string) => boolean): void {
  if (tcp || web) return;
  tcp = net.createServer(attachAsterisk);
  tcp.on("error", (error) => console.error("call audio tcp", error.message));
  tcp.listen(AUDIO_PORT, "127.0.0.1");

  web = http.createServer((_req, res) => {
    res.writeHead(426);
    res.end();
  });
  web.on("upgrade", (req, socket) => {
    const url = new URL(req.url || "/", "http://127.0.0.1");
    const callUuid = url.searchParams.get("call") || "";
    const key = req.headers["sec-websocket-key"];
    if (url.pathname !== "/call-audio" || typeof key !== "string" || !authorize(tokenFromCookie(req.headers.cookie), callUuid)) {
      socket.end("HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n");
      return;
    }
    const peerSocket = socket as net.Socket;
    acceptUpgrade(peerSocket, key);
    console.log(`browser audio ${callUuid}`);
    const peer: BrowserPeer = { socket: peerSocket, buffer: Buffer.alloc(0) };
    const room = roomFor(callUuid);
    room.browsers.add(peer);
    peerSocket.on("data", (chunk) => {
      peer.buffer = Buffer.concat([peer.buffer, bytes(chunk)]) as typeof peer.buffer;
      const parsed = takeFrames(peer.buffer);
      peer.buffer = bytes(parsed.rest) as typeof peer.buffer;
      for (const frame of parsed.frames) {
        if (frame.opcode === 0x8) {
          peerSocket.end();
          return;
        }
        if (frame.opcode === 0x9) {
          sendFrame(peerSocket, 0x0a, frame.payload);
          continue;
        }
        if (frame.opcode === 0x2 && frame.payload.length > 0) {
          room.mic = Buffer.concat([room.mic, frame.payload]);
          if (room.mic.length > 16000) room.mic = bytes(room.mic.subarray(room.mic.length - 3200)) as typeof room.mic;
        }
      }
    });
    const leave = () => {
      room.browsers.delete(peer);
      if (!room.asterisk && room.browsers.size === 0) rooms.delete(callUuid);
    };
    peerSocket.on("close", leave);
    peerSocket.on("error", leave);
  });
  web.on("error", (error) => console.error("call audio web", error.message));
  web.listen(BROWSER_PORT, "127.0.0.1");
}
