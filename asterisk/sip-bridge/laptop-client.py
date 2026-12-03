#!/usr/bin/env python3
"""Run on the laptop that shares Wi-Fi with the Infinix.

Forwards the phone's SIP and RTP through SSH to the desk. Oracle drops UDP,
and TCP 22 is open. Leave this process running.
"""
import argparse
import os
import shutil
import socket
import struct
import subprocess
import sys
import threading
import time
import urllib.request

HEAD = struct.Struct("!BHHH")
PBX_IPS = (b"89.168.127.135", b"10.0.0.22", b"127.0.0.1")
PHONE = "192.168.1.9"
UPDATE_URL = "https://agentline.89.168.127.135.nip.io/phone/sip-bridge.py"
BRIDGE_BUILD = "2026-12-02-capture1"
# Voice SIP Agent packages, preferred first. The ".agentline" build runs the call audio tap in the
# app process (Infinix/Transsion Android 11 rejects RECORD_AUDIO for the Shizuku shell helper).
VSA_PACKAGES = ("io.github.sparkcyf.voicesipagent.agentline", "io.github.sparkcyf.voicesipagent")
VSA_RECEIVER = "io.github.sparkcyf.voicesipagent.app.AdbControlReceiver"
VSA_INSTRUMENTATION = "io.github.sparkcyf.voicesipagent.app.CaptureDelegationInstrumentation"


def lan_ip():
    sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    try:
        sock.connect((PHONE, 9))
        return sock.getsockname()[0]
    finally:
        sock.close()


def rewrite_for_phone(data: bytes, lan: str) -> bytes:
    sep = b"\r\n\r\n"
    if sep not in data:
        return data
    head, body = data.split(sep, 1)
    if b"m=audio " in body or b"v=0" in body:
        out = []
        for line in body.split(b"\r\n"):
            if line.startswith(b"a=candidate") or line.startswith(b"a=ice-"):
                continue
            if line.startswith(b"a=rtcp"):
                # Point RTCP at the laptop so the phone's replies stay on-LAN.
                port = None
                for media in body.split(b"\r\n"):
                    if media.startswith(b"m=audio "):
                        parts = media.split(b" ")
                        if len(parts) >= 2 and parts[1].isdigit():
                            port = int(parts[1]) + 1
                            break
                if port is not None:
                    out.append(b"a=rtcp:" + str(port).encode() + b" IN IP4 " + lan.encode())
                continue
            if line.startswith(b"c=IN IP4 "):
                out.append(b"c=IN IP4 " + lan.encode())
            elif line.startswith(b"o=") and b" IN IP4 " in line:
                out.append(line.rsplit(b" ", 1)[0] + b" " + lan.encode())
            else:
                out.append(line)
        body = b"\r\n".join(out)
        headers = []
        for header in head.split(b"\r\n"):
            if header.lower().startswith(b"content-length:"):
                headers.append(b"Content-Length: " + str(len(body)).encode())
            else:
                headers.append(header)
        head = b"\r\n".join(headers)
    for old in PBX_IPS:
        head = head.replace(old, lan.encode())
    return head + sep + body


class Client:
    def __init__(self, lan):
        self.lan = lan
        self.phone_ip = PHONE
        self.tcp = None
        self.lock = threading.Lock()
        self.stop_event = threading.Event()
        self.threads = []
        self.sent_rtp = 0
        self.recv_rtp = 0
        self.sip = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        self.sip.bind(("0.0.0.0", 5060))
        self.rtp = {}
        for port in range(10000, 10101):
            sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
            try:
                sock.bind(("0.0.0.0", port))
            except OSError:
                sock.close()
                continue
            self.rtp[port] = sock
        # Ephemeral sender: some Windows setups accept replies better this way.
        self.raw = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        print(f"listening on {lan}:5060 and {len(self.rtp)} RTP ports", flush=True)

    def send_frame(self, kind, phone_port, asterisk_port, payload):
        if self.stop_event.is_set():
            return
        packet = HEAD.pack(kind, phone_port & 0xFFFF, asterisk_port & 0xFFFF, len(payload)) + payload
        with self.lock:
            if self.stop_event.is_set():
                return
            self.tcp.sendall(packet)

    def sip_loop(self):
        while not self.stop_event.is_set():
            try:
                data, addr = self.sip.recvfrom(65535)
            except OSError:
                if self.stop_event.is_set():
                    return
                raise
            if addr[0].startswith("192.168.1."):
                self.phone_ip = addr[0]
            if not data:
                continue
            self.send_frame(1, addr[1], 5060, data)

    def rtp_loop(self, port, sock):
        while not self.stop_event.is_set():
            try:
                data, addr = sock.recvfrom(65535)
            except OSError:
                if self.stop_event.is_set():
                    return
                raise
            if addr[0].startswith("192.168.1."):
                self.phone_ip = addr[0]
            self.recv_rtp += 1
            self.send_frame(2, addr[1], port, data)

    def stats_loop(self):
        while not self.stop_event.wait(5):
            msg = f"stats sent={self.sent_rtp} recv={self.recv_rtp} phone={self.phone_ip}"
            try:
                self.send_frame(3, 0, 0, msg.encode())
            except OSError:
                return
            print(msg, flush=True)

    def reader(self):
        buf = b""
        last_audio_fix = 0.0
        while not self.stop_event.is_set():
            try:
                chunk = self.tcp.recv(65535)
            except TimeoutError:
                # A short connect timeout must never tear the tunnel down.
                continue
            except OSError:
                if self.stop_event.is_set():
                    return
                raise
            if not chunk:
                raise SystemExit("bridge connection closed")
            buf += chunk
            while len(buf) >= HEAD.size:
                kind, phone_port, asterisk_port, length = HEAD.unpack_from(buf)
                if length > 20000:
                    raise SystemExit("bad frame from desk")
                if len(buf) < HEAD.size + length:
                    break
                payload = buf[HEAD.size : HEAD.size + length]
                buf = buf[HEAD.size + length :]
                if kind == 3:
                    cmd = payload.decode("ascii", "ignore").strip()
                    print("desk cmd", cmd, flush=True)
                    if cmd == "fix-audio":
                        now = time.monotonic()
                        if now - last_audio_fix >= 30.0:
                            last_audio_fix = now
                            threading.Thread(target=adb_fix_audio, daemon=True).start()
                    continue
                if kind == 1:
                    first = payload.split(b"\r\n", 1)[0]
                    print("desk", first.decode("ascii", "replace"), flush=True)
                    payload = rewrite_for_phone(payload, self.lan)
                    self.sip.sendto(payload, (self.phone_ip, phone_port or 5060))
                elif kind == 2 and phone_port:
                    sock = self.rtp.get(asterisk_port)
                    dest = (self.phone_ip, phone_port)
                    sent = False
                    if sock is not None:
                        try:
                            sock.sendto(payload, dest)
                            sent = True
                        except OSError as exc:
                            print(f"rtp bound send failed {exc} -> {dest}", flush=True)
                    # Also send from an unbound socket so stateful firewalls
                    # that mishandle the bound socket still deliver audio.
                    try:
                        self.raw.sendto(payload, dest)
                        sent = True
                    except OSError as exc:
                        print(f"rtp raw send failed {exc} -> {dest}", flush=True)
                    if sent:
                        self.sent_rtp += 1
                        if self.sent_rtp <= 5 or self.sent_rtp % 250 == 0:
                            print(
                                f"rtp out {self.sent_rtp} via {asterisk_port or 'raw'} -> {dest[0]}:{dest[1]}",
                                flush=True,
                            )
                    elif sock is None:
                        print(f"drop rtp: no socket for asterisk port {asterisk_port}", flush=True)

    def run(self, tcp):
        self.tcp = tcp
        try:
            workers = [(self.sip_loop, ())]
            workers.extend((self.rtp_loop, (port, sock)) for port, sock in self.rtp.items())
            workers.append((self.stats_loop, ()))
            for target, args in workers:
                thread = threading.Thread(target=target, args=args, daemon=True)
                self.threads.append(thread)
                thread.start()
            self.reader()
        finally:
            self.stop()

    def stop(self):
        """Close this session's sockets so reconnects cannot leave stale readers."""
        self.stop_event.set()
        for sock in [self.sip, self.raw, *self.rtp.values()]:
            try:
                sock.close()
            except OSError:
                pass
        if self.tcp is not None:
            try:
                self.tcp.shutdown(socket.SHUT_RDWR)
            except OSError:
                pass
            try:
                self.tcp.close()
            except OSError:
                pass
        deadline = time.monotonic() + 1.0
        for thread in self.threads:
            if thread is not threading.current_thread():
                thread.join(timeout=max(0, deadline - time.monotonic()))


def fix_key(path):
    if os.name == "nt":
        user = os.environ.get("USERNAME", "")
        subprocess.run(
            ["icacls", path, "/inheritance:r", "/grant:r", f"{user}:(R)"],
            check=False,
            capture_output=True,
        )
    else:
        os.chmod(path, 0o600)


def start_ssh(key):
    ssh = shutil.which("ssh")
    if not ssh:
        raise SystemExit("OpenSSH client is not installed")
    proc = subprocess.Popen(
        [
            ssh,
            "-i",
            key,
            "-o",
            "StrictHostKeyChecking=accept-new",
            "-o",
            "ExitOnForwardFailure=yes",
            "-o",
            "ServerAliveInterval=15",
            "-o",
            "ServerAliveCountMax=3",
            "-N",
            "-L",
            "127.0.0.1:17950:127.0.0.1:17950",
            "siprelay@89.168.127.135",
        ],
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
        text=True,
    )
    for _ in range(40):
        if proc.poll() is not None:
            print(proc.stdout.read() if proc.stdout else "", flush=True)
            raise SystemExit(f"ssh exited {proc.returncode}")
        try:
            # 0.3s is only the probe. create_connection leaves that timeout
            # on the socket, and the next idle recv then kills SSH.
            sock = socket.create_connection(("127.0.0.1", 17950), 0.3)
            sock.settimeout(None)
            return proc, sock
        except OSError:
            time.sleep(0.25)
    raise SystemExit("ssh did not open the bridge port")


def vsa_package(adb):
    """The enabled Voice SIP Agent package on the phone (the .agentline build when present)."""
    result = subprocess.run([adb, "shell", "pm", "list", "packages", "-e"], capture_output=True, text=True)
    installed = {line.strip().removeprefix("package:") for line in (result.stdout or "").splitlines()}
    for pkg in VSA_PACKAGES:
        if pkg in installed:
            return pkg
    return VSA_PACKAGES[-1]


def vsa_status(adb, pkg):
    result = subprocess.run(
        [adb, "shell", "am", "broadcast", "-n", f"{pkg}/{VSA_RECEIVER}", "--es", "op", "status"],
        capture_output=True,
        text=True,
    )
    return (result.stdout or result.stderr or "").strip()


def ensure_capture_delegation(adb, pkg):
    """Start the shell-permission instrumentation once per phone boot (it restarts the app)."""
    if not pkg.endswith(".agentline"):
        return
    if "app_capture=on" in vsa_status(adb, pkg):
        print("app capture already on", flush=True)
        return
    print("starting capture delegation (gateway app restarts)", flush=True)
    subprocess.run(
        [
            adb, "shell",
            f"setsid nohup am instrument -w {pkg}/{VSA_INSTRUMENTATION} >/dev/null 2>&1 </dev/null &",
        ],
        capture_output=True,
        text=True,
    )
    for _ in range(30):
        time.sleep(1)
        line = vsa_status(adb, pkg)
        if "app_capture=on" in line:
            print("app capture on", flush=True)
            return
    print("app capture still off; check: adb logcat -s VoiceSipAgent", flush=True)


def adb_fix_audio():
    """Re-apply Direct telephony without restarting SIP or toggling takeover."""
    adb = shutil.which("adb")
    if not adb:
        print("adb not found; skip fix-audio", flush=True)
        return
    receiver = f"{vsa_package(adb)}/{VSA_RECEIVER}"

    def broadcast(args):
        result = subprocess.run(
            [adb, "shell", "am", "broadcast", "-n", receiver, *args],
            capture_output=True,
            text=True,
        )
        line = (result.stdout or result.stderr).strip()
        print(line, flush=True)

    print("fix-audio (no takeover)", flush=True)
    broadcast(["--es", "op", "provision", "--ei", "audio_method", "2"])
    broadcast(["--es", "op", "earpiece-mute", "--ez", "on", "false"])
    broadcast(["--es", "op", "status"])


def adb_quote(password, lan):
    adb = shutil.which("adb")
    if not adb:
        print("adb not found; bridge is up but the phone was not reconfigured", flush=True)
        return
    pkg = vsa_package(adb)
    print(f"phone app {pkg}", flush=True)
    ensure_capture_delegation(adb, pkg)
    receiver = f"{pkg}/{VSA_RECEIVER}"

    def broadcast(args):
        result = subprocess.run(
            [adb, "shell", "am", "broadcast", "-n", receiver, *args],
            capture_output=True,
            text=True,
        )
        line = (result.stdout or result.stderr).strip()
        print(line, flush=True)
        return line

    broadcast(
        [
            "--es",
            "op",
            "provision",
            "--es",
            "server",
            lan,
            "--ei",
            "port",
            "5060",
            "--es",
            "transport",
            "udp",
            "--es",
            "srtp",
            "off",
            "--es",
            "domain",
            "89.168.127.135",
            "--es",
            "user",
            "infinix",
            "--es",
            "password",
            password,
            "--es",
            "target",
            "infinix",
        ]
    )
    # Desk slot 1 maps to Android SIM slot 0 (Zong). "refuse" blocked outbound GSM.
    broadcast(["--es", "op", "default-sim", "--es", "sim", "0"])
    # Infinix/Transsion: Direct telephony + unmute is required for media bridge.
    broadcast(["--es", "op", "provision", "--ei", "audio_method", "2"])
    broadcast(["--es", "op", "earpiece-mute", "--ez", "on", "false"])
    broadcast(["--es", "op", "takeover", "--ez", "on", "true"])
    broadcast(["--es", "op", "status"])


def open_windows_firewall():
    """Let the phone's SIP and RTP reach this laptop.

    Inbound UDP from the Infinix is dropped unless these rules exist.
    netsh is silent when it is not elevated, so a denial asks once via UAC.
    """
    if os.name != "nt":
        return
    rules = [
        ["netsh", "advfirewall", "firewall", "delete", "rule", "name=AgentLine SIP bridge"],
        ["netsh", "advfirewall", "firewall", "delete", "rule", "name=AgentLine SIP bridge out"],
        [
            "netsh", "advfirewall", "firewall", "add", "rule",
            "name=AgentLine SIP bridge",
            "dir=in", "action=allow", "protocol=UDP",
            "localport=5060,10000-10100",
            "remoteip=192.168.1.0/24",
            "profile=any", "enable=yes",
        ],
        [
            "netsh", "advfirewall", "firewall", "add", "rule",
            "name=AgentLine SIP bridge out",
            "dir=out", "action=allow", "protocol=UDP",
            "remoteip=192.168.1.0/24",
            "profile=any", "enable=yes",
        ],
    ]
    denied = False
    for cmd in rules:
        result = subprocess.run(cmd, capture_output=True, text=True)
        text = ((result.stdout or "") + (result.stderr or "")).strip()
        if text and "No rules match the specified criteria" not in text:
            print("firewall", text, flush=True)
        lowered = text.lower()
        if result.returncode != 0 and (
            "elevation" in lowered or "access is denied" in lowered
        ):
            denied = True
    if not denied:
        print("firewall udp 5060,10000-10100 open for 192.168.1.0/24", flush=True)
        return
    path = os.path.join(os.environ.get("TEMP", "."), "agentline-firewall.ps1")
    with open(path, "w", encoding="utf-8") as handle:
        handle.write(
            "netsh advfirewall firewall delete rule name=\"AgentLine SIP bridge\"\r\n"
            "netsh advfirewall firewall delete rule name=\"AgentLine SIP bridge out\"\r\n"
            "netsh advfirewall firewall add rule name=\"AgentLine SIP bridge\" "
            "dir=in action=allow protocol=UDP localport=5060,10000-10100 "
            "remoteip=192.168.1.0/24 profile=any enable=yes\r\n"
            "netsh advfirewall firewall add rule name=\"AgentLine SIP bridge out\" "
            "dir=out action=allow protocol=UDP remoteip=192.168.1.0/24 "
            "profile=any enable=yes\r\n"
        )
    print("firewall needs administrator; approve the one Windows prompt", flush=True)
    safe = path.replace("'", "''")
    subprocess.run(
        [
            "powershell",
            "-NoProfile",
            "-Command",
            "Start-Process -FilePath powershell.exe -Verb RunAs -Wait -ArgumentList "
            f"'-NoProfile','-ExecutionPolicy','Bypass','-File','{safe}'",
        ],
        check=False,
    )
    print("firewall elevation finished", flush=True)


def maybe_self_update():
    path = os.path.abspath(sys.argv[0])
    try:
        with urllib.request.urlopen(UPDATE_URL, timeout=8) as resp:
            remote = resp.read()
        local = open(path, "rb").read()
        if remote and remote != local and b"def rewrite_for_phone" in remote:
            open(path, "wb").write(remote)
            print("updated sip-bridge.py from desk; restarting", flush=True)
            os.execv(sys.executable, [sys.executable, path, *sys.argv[1:]])
    except Exception as exc:
        print("self-update skipped", exc, flush=True)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--key", required=True)
    parser.add_argument("--no-update", action="store_true")
    parser.add_argument("--no-firewall", action="store_true")
    args = parser.parse_args()
    if not args.no_update:
        maybe_self_update()
    password = os.environ.get("SIP_PASSWORD", "")
    if not password:
        raise SystemExit("Set SIP_PASSWORD")
    lan = lan_ip()
    if not lan.startswith("192.168.1."):
        raise SystemExit(f"This computer's route to the phone is {lan}, not the 192.168.1.x Wi-Fi")
    print(f"laptop address {lan}", flush=True)
    print(f"bridge build {BRIDGE_BUILD}", flush=True)
    fix_key(args.key)
    if not args.no_firewall:
        open_windows_firewall()
    provisioned = False
    while True:
        proc = None
        sock = None
        client = None
        try:
            proc, sock = start_ssh(args.key)
            print("connected to the desk", flush=True)
            client = Client(lan)
            if not provisioned:
                provisioned = True
                threading.Thread(target=adb_quote, args=(password, lan), daemon=True).start()
            client.run(sock)
        except SystemExit as exc:
            print(exc, flush=True)
        except Exception as exc:
            print("bridge error", exc, flush=True)
        finally:
            if client is not None:
                client.stop()
            elif sock is not None:
                try:
                    sock.close()
                except OSError:
                    pass
            if proc is not None:
                try:
                    proc.terminate()
                except OSError:
                    pass
        print("reconnecting in 2s", flush=True)
        time.sleep(2)


if __name__ == "__main__":
    main()
