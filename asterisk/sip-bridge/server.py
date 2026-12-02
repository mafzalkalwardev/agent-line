#!/usr/bin/env python3
"""Carry the Infinix SIP and RTP over one localhost TCP connection.

Oracle drops inbound UDP, so the laptop sends datagrams here through an SSH
local forward. Asterisk still speaks UDP on this machine.

The phone registers at its LAN address (seen on REGISTER). Asterisk would
otherwise advertise this host's public address, and the handset then sends
RTP into a black hole and drops the GSM call a few seconds after answer.
"""
import socket
import struct
import threading
import time

AST_SIP = ("127.0.0.1", 5060)
SIP_PORT = 25060
RTP_PORT = 20050
RTCP_PORT = 20051
LISTEN = ("127.0.0.1", 17950)
HEAD = struct.Struct("!BHHH")
PUBLIC = b"89.168.127.135"
LAN_FALLBACK = "192.168.1.3"


def audio_port(data: bytes):
    for line in data.split(b"\r\n"):
        if line.startswith(b"m=audio "):
            parts = line.split(b" ")
            if len(parts) >= 2 and parts[1].isdigit():
                return int(parts[1])
    return None


def sdp_summary(data: bytes):
    parts = []
    for line in data.split(b"\r\n"):
        if (
            line.startswith(b"c=IN IP4 ")
            or line.startswith(b"m=audio ")
            or line.startswith(b"a=rtcp")
        ):
            parts.append(line.decode("ascii", "ignore"))
    return " ".join(parts)


def request_host(data: bytes):
    first = data.split(b"\r\n", 1)[0]
    parts = first.split(b" ")
    if len(parts) < 2 or not parts[1].lower().startswith(b"sip:"):
        return None
    host = parts[1][4:].split(b";", 1)[0]
    if host.startswith(b"["):
        return None
    if b":" in host:
        host = host.rsplit(b":", 1)[0]
    text = host.decode("ascii", "ignore")
    pieces = text.split(".")
    if len(pieces) != 4 or not all(piece.isdigit() and 0 <= int(piece) <= 255 for piece in pieces):
        return None
    if text in ("127.0.0.1", "0.0.0.0"):
        return None
    return text


def rewrite_sdp(data: bytes, new_ip: str, new_audio_port):
    sep = b"\r\n\r\n"
    if sep not in data:
        return data
    head, body = data.split(sep, 1)
    if b"m=audio " not in body and b"v=0" not in body:
        return data
    out = []
    rtcp_port = (new_audio_port + 1) if new_audio_port is not None else None
    for line in body.split(b"\r\n"):
        if line.startswith(b"a=candidate") or line.startswith(b"a=ice-"):
            continue
        if line.startswith(b"a=rtcp"):
            # Keep RTCP on the relay, never the phone's unreachable LAN address.
            if rtcp_port is not None:
                out.append(b"a=rtcp:" + str(rtcp_port).encode() + b" IN IP4 " + new_ip.encode())
            continue
        if line.startswith(b"c=IN IP4 "):
            out.append(b"c=IN IP4 " + new_ip.encode())
        elif line.startswith(b"o=") and b" IN IP4 " in line:
            out.append(line.rsplit(b" ", 1)[0] + b" " + new_ip.encode())
        elif new_audio_port is not None and line.startswith(b"m=audio "):
            parts = line.split(b" ")
            if len(parts) >= 2:
                parts[1] = str(new_audio_port).encode()
            out.append(b" ".join(parts))
        else:
            out.append(line)
    new_body = b"\r\n".join(out)
    headers = []
    for header in head.split(b"\r\n"):
        if header.lower().startswith(b"content-length:"):
            headers.append(b"Content-Length: " + str(len(new_body)).encode())
        else:
            headers.append(header)
    return b"\r\n".join(headers) + sep + new_body


def rewrite_outgoing(data: bytes, lan_ip: str):
    rewritten = rewrite_sdp(data, lan_ip, None)
    target = lan_ip.encode()
    lines = rewritten.split(b"\r\n")
    out = []
    for line in lines:
        if line.lower().startswith(b"contact:") and PUBLIC in line:
            out.append(line.replace(PUBLIC, target))
        else:
            out.append(line)
    return b"\r\n".join(out)


class Bridge:
    def __init__(self):
        self.lock = threading.Lock()
        self.client = None
        self.phone_sip_port = 5060
        self.phone_rtp_port = None
        self.asterisk_rtp_port = None
        self.phone_lan_ip = LAN_FALLBACK
        self.rtp_to_phone = 0
        self.rtp_from_phone = 0
        self.rtcp_to_phone = 0
        self.rtcp_from_phone = 0
        self.last_fix_audio = 0.0
        self.in_call = False
        self.sip = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        self.sip.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        self.sip.bind(("127.0.0.1", SIP_PORT))
        self.rtp = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        self.rtp.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        self.rtp.bind(("127.0.0.1", RTP_PORT))
        self.rtcp = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        self.rtcp.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        self.rtcp.bind(("127.0.0.1", RTCP_PORT))

    def send_client(self, kind, phone_port, asterisk_port, payload):
        # SIP, RTP, and RTCP threads share one TCP socket. sendall must be
        # atomic or frames interleave and the laptop feeds the phone garbage.
        packet = HEAD.pack(kind, phone_port & 0xFFFF, (asterisk_port or 0) & 0xFFFF, len(payload)) + payload
        with self.lock:
            client = self.client
            if client is None:
                return
            try:
                client.sendall(packet)
            except OSError as exc:
                print("client send failed", exc, flush=True)
                self.client = None

    def sip_loop(self):
        while True:
            data, _addr = self.sip.recvfrom(65535)
            port = audio_port(data)
            if port:
                self.asterisk_rtp_port = port
                print("asterisk media port", port, flush=True)
            data = rewrite_outgoing(data, self.phone_lan_ip)
            first = data.split(b"\r\n", 1)[0][:120]
            summary = sdp_summary(data)
            print("asterisk sip", first, flush=True)
            if summary:
                print("asterisk sdp", summary, flush=True)
            self.send_client(1, self.phone_sip_port, 5060, data)

    def rtp_loop(self):
        while True:
            data, _addr = self.rtp.recvfrom(65535)
            if self.phone_rtp_port:
                self.rtp_to_phone += 1
                if self.rtp_to_phone == 1 or self.rtp_to_phone % 250 == 0:
                    print(
                        "rtp to phone",
                        self.rtp_to_phone,
                        "from phone",
                        self.rtp_from_phone,
                        "bytes",
                        len(data),
                        flush=True,
                    )
                self.send_client(2, self.phone_rtp_port, self.asterisk_rtp_port or 0, data)

    def rtcp_loop(self):
        while True:
            data, _addr = self.rtcp.recvfrom(65535)
            if self.phone_rtp_port:
                self.rtcp_to_phone += 1
                if self.rtcp_to_phone == 1 or self.rtcp_to_phone % 50 == 0:
                    print("rtcp to phone", self.rtcp_to_phone, flush=True)
                self.send_client(
                    2,
                    (self.phone_rtp_port + 1) & 0xFFFF,
                    ((self.asterisk_rtp_port or 0) + 1) & 0xFFFF,
                    data,
                )

    def handle(self, conn):
        buf = b""
        try:
            while True:
                with self.lock:
                    if self.client is not conn:
                        break
                try:
                    chunk = conn.recv(65535)
                except OSError:
                    with self.lock:
                        if self.client is not conn:
                            break
                    raise
                if not chunk:
                    break
                buf += chunk
                while len(buf) >= HEAD.size:
                    kind, phone_port, asterisk_port, length = HEAD.unpack_from(buf)
                    if length > 20000 or kind not in (1, 2, 3):
                        print("bad frame", kind, length, flush=True)
                        return
                    if len(buf) < HEAD.size + length:
                        break
                    payload = buf[HEAD.size : HEAD.size + length]
                    buf = buf[HEAD.size + length :]
                    if kind == 3:
                        print("laptop", payload.decode("ascii", "ignore")[:200], flush=True)
                        continue
                    if kind == 1:
                        if not payload:
                            continue
                        self.phone_sip_port = phone_port or self.phone_sip_port
                        host = request_host(payload)
                        if payload.startswith(b"REGISTER ") and host and host != self.phone_lan_ip:
                            self.phone_lan_ip = host
                            print("phone lan", host, flush=True)
                        media = audio_port(payload)
                        if media:
                            self.phone_rtp_port = media
                            print("phone media port", media, flush=True)
                        payload = rewrite_sdp(payload, "127.0.0.1", RTP_PORT)
                        first = payload.split(b"\r\n", 1)[0][:120]
                        summary = sdp_summary(payload)
                        print("phone sip", first, flush=True)
                        if summary:
                            print("phone sdp", summary, flush=True)
                        if first.startswith(b"SIP/2.0 200"):
                            self.rtp_to_phone = 0
                            self.rtp_from_phone = 0
                            self.rtcp_to_phone = 0
                            self.rtcp_from_phone = 0
                            self.in_call = True
                            self.last_fix_audio = 0.0
                        if first.startswith(b"BYE ") or first.startswith(b"SIP/2.0 6"):
                            self.in_call = False
                        self.sip.sendto(payload, AST_SIP)
                    else:
                        if phone_port:
                            # Odd ports are RTCP (RTP+1). Keep RTP port even.
                            if phone_port % 2 == 1:
                                self.rtcp_from_phone += 1
                                if self.rtcp_from_phone == 1 or self.rtcp_from_phone % 50 == 0:
                                    print("rtcp from phone", self.rtcp_from_phone, flush=True)
                            else:
                                if self.phone_rtp_port != phone_port:
                                    print(
                                        "phone rtp port update",
                                        self.phone_rtp_port,
                                        "->",
                                        phone_port,
                                        flush=True,
                                    )
                                self.phone_rtp_port = phone_port
                                self.rtp_from_phone += 1
                                if self.rtp_from_phone == 1 or self.rtp_from_phone % 250 == 0:
                                    print(
                                        "rtp from phone",
                                        self.rtp_from_phone,
                                        "to phone",
                                        self.rtp_to_phone,
                                        "bytes",
                                        len(payload),
                                        flush=True,
                                    )
                                # Phone uplink often stalls ~130–160 pkts when the
                                # Voice SIP Agent tap drops. Ask the laptop once.
                                now = time.monotonic()
                                if (
                                    self.in_call
                                    and 120 < self.rtp_from_phone < 220
                                    and self.rtp_to_phone > 400
                                    and now - self.last_fix_audio > 8.0
                                ):
                                    self.last_fix_audio = now
                                    print("phone uplink stalled, desk fix-audio", flush=True)
                                    self.send_client(3, 0, 0, b"fix-audio")
                        dest = asterisk_port or self.asterisk_rtp_port
                        if dest:
                            if dest % 2 == 1:
                                self.rtcp.sendto(payload, ("127.0.0.1", dest))
                            else:
                                self.rtp.sendto(payload, ("127.0.0.1", dest))
        finally:
            with self.lock:
                if self.client is conn:
                    self.client = None
                    conn.close()
                    print("laptop disconnected", flush=True)
                else:
                    # A replacement connection owns the relay now. Closing an
                    # old handler must not clear or report the new connection.
                    conn.close()

    def media_watch(self):
        while True:
            time.sleep(3)
            if (
                self.in_call
                and self.rtp_from_phone > 0
                and self.rtp_from_phone < 200
                and self.rtp_to_phone > 500
                and time.monotonic() - self.last_fix_audio > 8.0
            ):
                self.last_fix_audio = time.monotonic()
                print("watchdog fix-audio", flush=True)
                self.send_client(3, 0, 0, b"fix-audio")

    def serve(self):
        threading.Thread(target=self.sip_loop, daemon=True).start()
        threading.Thread(target=self.rtp_loop, daemon=True).start()
        threading.Thread(target=self.rtcp_loop, daemon=True).start()
        threading.Thread(target=self.media_watch, daemon=True).start()
        server = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
        server.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        server.bind(LISTEN)
        server.listen(2)
        print("listening", LISTEN, "lan", self.phone_lan_ip, flush=True)
        while True:
            conn, addr = server.accept()
            print("laptop connected", addr, flush=True)
            with self.lock:
                old = self.client
                self.client = conn
            if old is not None:
                try:
                    old.close()
                except OSError:
                    pass
            threading.Thread(target=self.handle, args=(conn,), daemon=True).start()


if __name__ == "__main__":
    Bridge().serve()
