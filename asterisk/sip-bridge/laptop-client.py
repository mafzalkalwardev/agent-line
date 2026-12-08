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
BRIDGE_BUILD = "2026-12-08-build7"
# Display name only. Self-update compares BRIDGE_NUMBER, not this string.
# The name still sorts after every shipped name through 2026-12-03-hold6, so a
# laptop on the old string compare installs this build on its next start.
BRIDGE_NUMBER = 7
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


SHIZUKU_PACKAGE = "moe.shizuku.privileged.api"
# The .agentline setup starts Shizuku from this starter (its shizuku.json allows the .agentline uid).
SHIZUKU_STARTER = "/data/local/tmp/shizuku_starter"
SHIZUKU_START = "/storage/emulated/0/Android/data/moe.shizuku.privileged.api/start.sh"


def adb_run(adb, *args, timeout=25):
    try:
        result = subprocess.run([adb, *args], capture_output=True, text=True, timeout=timeout)
    except (OSError, subprocess.TimeoutExpired) as exc:
        return f"error: {exc}"
    return ((result.stdout or "") + (result.stderr or "")).strip()


def vsa_op(adb, pkg, *args):
    return adb_run(adb, "shell", "am", "broadcast", "-n", f"{pkg}/{VSA_RECEIVER}", "--es", "op", *args)


def package_version(adb, package):
    out = adb_run(adb, "shell", "dumpsys", "package", package)
    for line in out.splitlines():
        if "versionName=" in line:
            return line.strip()
    return "not installed"


def phone_reset(password, lan, restart_shizuku=False, sip_stack=None, report=None):
    """Re-arm the phone after a reboot and check it. Only run when no call is up.

    Infinix/Transsion (Android 11) only lets a uid with the foreground-microphone
    capability record, so the Shizuku helper can never open the call tap and the
    official app hangs up ~3 s after answer. The fix (PR #9) is the patched
    `.agentline` app, which taps call audio in its own process, with shell
    permissions lent by `am instrument -w`. For that app this re-arms it the way
    docs/INFINIX_IN_APP_CAPTURE.md says: start Shizuku with shizuku_starter if it
    is down, run the capture delegation when app_capture is off, provision,
    Direct telephony, earpiece unmuted. It never force-stops the .agentline app
    (that ends the delegation) and never toggles takeover. The old full reset
    (force-stop, relaunch, takeover off/on) only runs for the official app.
    """
    adb = shutil.which("adb")
    if not adb:
        print("[phone] adb not found. Install Google platform-tools and add it to PATH,", flush=True)
        print("[phone] then connect the phone by USB or wireless debugging (adb connect).", flush=True)
        return False
    devices = [line for line in adb_run(adb, "devices").splitlines()[1:] if line.strip().endswith("device")]
    if not devices:
        print("[phone] no phone on adb. Connect USB or wireless debugging and allow it on the phone.", flush=True)
        return False
    log = []

    def note(label, text):
        text = (text or "").strip()
        print(f"[phone] {label}: {text}", flush=True)
        log.append(f"{label}: {text}")

    pkg = vsa_package(adb)
    agentline = pkg.endswith(".agentline")
    note("android", adb_run(adb, "shell", "getprop", "ro.build.version.release"))
    note("model", adb_run(adb, "shell", "getprop", "ro.product.model"))
    note("phone app", f"{pkg} {package_version(adb, pkg)}")
    note("shizuku", package_version(adb, SHIZUKU_PACKAGE))
    before = vsa_op(adb, pkg, "status")
    note("status before", before)
    if restart_shizuku or "shizuku=CONNECTED" not in before:
        starter = adb_run(adb, "shell", "ls", SHIZUKU_STARTER)
        if "No such file" not in starter and "error" not in starter.lower():
            note("shizuku start", adb_run(adb, "shell", SHIZUKU_STARTER, timeout=60)[-400:])
        else:
            note("shizuku start", adb_run(adb, "shell", "sh", SHIZUKU_START, timeout=60)[-400:])
        time.sleep(3)
    if agentline:
        ensure_capture_delegation(adb, pkg)
    else:
        # Official app: a fresh process drops a call-audio helper stuck from an earlier call.
        adb_run(adb, "shell", "am", "force-stop", pkg)
        time.sleep(1)
        adb_run(adb, "shell", "monkey", "-p", pkg, "-c", "android.intent.category.LAUNCHER", "1")
        time.sleep(5)
    if sip_stack:
        note("sip stack", vsa_op(adb, pkg, "sip-stack", "--es", "stack", sip_stack))
    adb_quote(password, lan)
    if not agentline:
        vsa_op(adb, pkg, "takeover", "--ez", "on", "false")
        time.sleep(1)
        vsa_op(adb, pkg, "takeover", "--ez", "on", "true")
    time.sleep(3)
    after = vsa_op(adb, pkg, "status")
    note("status after", after)
    problems = []
    if "shizuku=CONNECTED" not in after:
        problems.append("Shizuku is not connected: start Shizuku on the phone, then open the Voice SIP Agent app once.")
    if agentline and "app_capture=on" not in after:
        problems.append("In-app call capture is off: run the capture delegation again (docs/INFINIX_IN_APP_CAPTURE.md).")
    if "audio_method=2" not in after:
        problems.append("Direct telephony did not stick: set Cellular audio = Direct telephony in Voice SIP Agent.")
    if "audioReady=true" not in after:
        problems.append("Call audio access is not ready: check Shizuku and the app's Phone/Microphone permissions.")
    if "sip=ready" not in after:
        problems.append("SIP is not registered yet: keep this window open and check again in a minute.")
    if not agentline:
        problems.append(
            "The patched .agentline app is not enabled. On Infinix/Transsion the official app cannot record "
            "call audio, so calls drop ~3 s after answer (see docs/INFINIX_IN_APP_CAPTURE.md)."
        )
    note("wifi calling (1 = on)", adb_run(adb, "shell", "settings", "get", "global", "wfc_ims_enabled"))
    if problems:
        for problem in problems:
            print("[phone] FIX: " + problem, flush=True)
    else:
        print("[phone] OK: Shizuku, in-app capture, Direct telephony, earpiece unmuted, SIP ready.", flush=True)
    if report:
        lines = adb_run(adb, "logcat", "-d", "-t", "600", "-s", "VoiceSipAgent:*", timeout=40)
        try:
            with open(report, "w", encoding="utf-8") as handle:
                handle.write(f"bridge build {BRIDGE_BUILD} number {BRIDGE_NUMBER}\n")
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


def parse_bridge_number(source: bytes):
    """Integer build from a bridge script, or None when that script has no number."""
    match = re.search(rb"(?m)^BRIDGE_NUMBER = ([0-9]+)\s*$", source or b"")
    if not match:
        return None
    return int(match.group(1))


def remote_is_newer(remote: bytes, local_number: int = BRIDGE_NUMBER) -> bool:
    """True when the desk copy's build number is strictly greater.

    Build names are not ordered. '2026-12-03-capture2' sorts before
    '2026-12-03-hold6', so a string compare made a hold6 laptop skip a newer file.
    """
    remote_number = parse_bridge_number(remote)
    return remote_number is not None and remote_number > local_number


def maybe_self_update():
    path = os.path.abspath(sys.argv[0])
    try:
        with urllib.request.urlopen(UPDATE_URL, timeout=8) as resp:
            remote = resp.read()
        local = open(path, "rb").read()
        # A missing or lower number is an older desk copy. Do not install it.
        if not remote_is_newer(remote):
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
    print(f"bridge build {BRIDGE_BUILD} number {BRIDGE_NUMBER}", flush=True)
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
