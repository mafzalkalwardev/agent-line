export const AUDIO_KIND = 0x10;
export const UUID_KIND = 0x01;
export const FRAME_BYTES = 320;

export interface AudioPacket {
  type: number;
  payload: Buffer;
}

export function encodePacket(type: number, payload: Buffer): Buffer {
  const header = Buffer.alloc(3);
  header[0] = type;
  header.writeUInt16BE(payload.length, 1);
  return Buffer.concat([header, payload]);
}

export function decodePackets(buffer: Buffer): { packets: AudioPacket[]; rest: Buffer } {
  const packets: AudioPacket[] = [];
  let offset = 0;
  while (buffer.length - offset >= 3) {
    const type = buffer[offset];
    const length = buffer.readUInt16BE(offset + 1);
    if (buffer.length - offset < 3 + length) break;
    packets.push({ type, payload: Buffer.from(buffer.subarray(offset + 3, offset + 3 + length)) });
    offset += 3 + length;
  }
  return { packets, rest: Buffer.from(buffer.subarray(offset)) };
}

export function silenceFrame(): Buffer {
  // Audible comfort tone. The Infinix drops the GSM call when return RTP
  // has no energy, so this must stay clearly above digital silence.
  const frame = Buffer.alloc(FRAME_BYTES);
  for (let i = 0; i < FRAME_BYTES; i += 2) {
    const sample = Math.round(Math.sin((i / 2) * 0.785) * 12000);
    frame.writeInt16LE(sample, i);
  }
  return frame;
}
