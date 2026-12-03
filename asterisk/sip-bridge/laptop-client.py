#!/usr/bin/env python3
"""Run on the laptop that shares Wi-Fi with the Infinix.

Forwards the phone's SIP and RTP through SSH to the desk. Oracle drops UDP,
and TCP 22 is open. Leave this process running.
"""
import argparse
import os
import re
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
BRIDGE_BUILD = "2026-12-03-hold6"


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


def adb_fix_audio():
    """Re-apply Direct telephony without restarting SIP or toggling takeover."""
    adb = shutil.which("adb")
    if not adb:
        print("adb not found; skip fix-audio", flush=True)
        return
    receiver = "io.github.sparkcyf.voicesipagent/io.github.sparkcyf.voicesipagent.app.AdbControlReceiver"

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
    receiver = "io.github.sparkcyf.voicesipagent/io.github.sparkcyf.voicesipagent.app.AdbControlReceiver"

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


VSA_PACKAGE = "io.github.sparkcyf.voicesipagent"
VSA_RECEIVER = VSA_PACKAGE + "/" + VSA_PACKAGE + ".app.AdbControlReceiver"
SHIZUKU_PACKAGE = "moe.shizuku.privileged.api"
SHIZUKU_START = "/storage/emulated/0/Android/data/moe.shizuku.privileged.api/start.sh"


def adb_run(adb, *args, timeout=25):
    try:
        result = subprocess.run([adb, *args], capture_output=True, text=True, timeout=timeout)
    except (OSError, subprocess.TimeoutExpired) as exc:
        return f"error: {exc}"
    return ((result.stdout or "") + (result.stderr or "")).strip()


def vsa_op(adb, *args):
    return adb_run(adb, "shell", "am", "broadcast", "-n", VSA_RECEIVER, "--es", "op", *args)


def package_version(adb, package):
    out = adb_run(adb, "shell", "dumpsys", "package", package)
    for line in out.splitlines():
        if "versionName=" in line:
            return line.strip()
    return "not installed"


def phone_reset(password, lan, restart_shizuku=False, sip_stack=None, report=None):
    """Put the phone back into the state calls last stayed up in, then check it.

    Voice SIP Agent hangs the GSM call up ~3 s after answer when it cannot open
    the call-audio tap (4 retries: 300+600+900+1200 ms). The combination the app
    README and our first fix (54b081b) found working: Shizuku running, Direct
    telephony (audio_method 2), earpiece mute off, a fresh app process, and
    takeover re-enabled. Only run this when no call is up: it restarts the app.
    """
    adb = shutil.which("adb")
    if not adb:
        print("[phone] adb not found. Install Google platform-tools and add it to PATH,", flush=True)
        print("[phone] then plug the phone in by USB with USB debugging allowed.", flush=True)
        return False
    devices = [line for line in adb_run(adb, "devices").splitlines()[1:] if line.strip().endswith("device")]
    if not devices:
        print("[phone] no phone on adb. Plug in USB, unlock it, and tap Allow USB debugging.", flush=True)
        return False
    log = []

    def note(label, text):
        text = (text or "").strip()
        print(f"[phone] {label}: {text}", flush=True)
        log.append(f"{label}: {text}")

    note("android", adb_run(adb, "shell", "getprop", "ro.build.version.release"))
    note("model", adb_run(adb, "shell", "getprop", "ro.product.model"))
    note("voice sip agent", package_version(adb, VSA_PACKAGE))
    note("shizuku", package_version(adb, SHIZUKU_PACKAGE))
    before = vsa_op(adb, "status")
    note("status before", before)
    if restart_shizuku or "shizuku=CONNECTED" not in before:
        # Shizuku stops on every reboot. Over USB adb its own start script works.
        note("shizuku start", adb_run(adb, "shell", "sh", SHIZUKU_START, timeout=60)[-400:])
        time.sleep(2)
    # A fresh app process drops a call-audio helper left stuck by an earlier call.
    adb_run(adb, "shell", "am", "force-stop", VSA_PACKAGE)
    time.sleep(1)
    adb_run(adb, "shell", "monkey", "-p", VSA_PACKAGE, "-c", "android.intent.category.LAUNCHER", "1")
    time.sleep(5)
    if sip_stack:
        note("sip stack", vsa_op(adb, "sip-stack", "--es", "stack", sip_stack))
    adb_quote(password, lan)
    # The first build that kept calls up toggled takeover after provisioning so
    # Telecom re-binds the gateway. Safe here because no call is up.
    vsa_op(adb, "takeover", "--ez", "on", "false")
    time.sleep(1)
    vsa_op(adb, "takeover", "--ez", "on", "true")
    time.sleep(3)
    after = vsa_op(adb, "status")
    note("status after", after)
    problems = []
    if "shizuku=CONNECTED" not in after:
        problems.append("Shizuku is not connected: open Shizuku on the phone and tap Start, then open Voice SIP Agent once.")
    if "audio_method=2" not in after:
        problems.append("Direct telephony did not stick: set Cellular audio = Direct telephony in Voice SIP Agent.")
    if "audioReady=true" not in after:
        problems.append("Call audio access is not ready: check Shizuku and the app's Phone/Microphone permissions.")
    if "sip=ready" not in after:
        problems.append("SIP is not registered yet: keep this window open and check again in a minute.")
    # Wi-Fi calling sends the call over IMS (audio mode 3) and the app hangs up a few seconds after answer.
    note("wifi calling (1 = on)", adb_run(adb, "shell", "settings", "get", "global", "wfc_ims_enabled"))
    note("shell record permission", adb_run(adb, "shell", "appops", "get", "com.android.shell", "RECORD_AUDIO"))
    if problems:
        for problem in problems:
            print("[phone] FIX: " + problem, flush=True)
    else:
        print("[phone] OK: Shizuku, Direct telephony, earpiece unmuted, SIP ready.", flush=True)
    if report:
        lines = adb_run(adb, "logcat", "-d", "-t", "600", "-s", "VoiceSipAgent:*", timeout=40)
        try:
            with open(report, "w", encoding="utf-8") as handle:
                handle.write(f"bridge build {BRIDGE_BUILD}\n")
                handle.write("\n".join(log))
                handle.write("\n\nproblems:\n" + ("\n".join(problems) or "none") + "\n")
                handle.write("\n--- recent Voice SIP Agent log ---\n" + lines + "\n")
            print(f"[phone] wrote {report} (has dialed numbers; share it privately)", flush=True)
        except OSError as exc:
            print(f"[phone] could not write {report}: {exc}", flush=True)
    return not problems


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
        match = re.search(rb'BRIDGE_BUILD = "([^"]+)"', remote or b"")
        remote_build = match.group(1).decode("ascii", "ignore") if match else ""
        # Never let an older desk copy overwrite a newer local file (e.g. a fix
        # downloaded from GitHub before the desk is redeployed).
        if remote_build and remote_build <= BRIDGE_BUILD:
            return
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
    parser.add_argument(
        "--phone-only",
        action="store_true",
        help="re-apply the working phone settings over adb, print a check, and exit (no desk link)",
    )
    parser.add_argument("--restart-shizuku", action="store_true", help="restart Shizuku over USB adb first")
    parser.add_argument("--sip-stack", choices=("pjsua2", "builtin"), help="also switch Voice SIP Agent's SIP stack")
    parser.add_argument("--diag", metavar="FILE", help="save the phone check and recent Voice SIP Agent log to FILE")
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
    if args.phone_only:
        ok = phone_reset(password, lan, args.restart_shizuku, args.sip_stack, args.diag)
        raise SystemExit(0 if ok else 1)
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
                # Startup only: no call can be up through a bridge that just started.
                threading.Thread(
                    target=phone_reset,
                    args=(password, lan, args.restart_shizuku, args.sip_stack, args.diag),
                    daemon=True,
                ).start()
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
