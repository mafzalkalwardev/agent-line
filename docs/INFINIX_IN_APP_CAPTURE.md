# Infinix X697 call-audio capture fix (in-app tap + shell delegation)

Status 2026-12-02 7:07pm ET: installed on the handset, idle, **not yet proven on an answered call**.
#7/#8 stay open until an answered call holds 60 s with phone RTP > 250.

## Device
Infinix X697, Android 11 (SDK 30), MT6781, build X697-H812ABC-R-OP-230914V1716, patch 2023-09-05.
User build, locked bootloader, no root.

## Root cause
Every `AudioRecord` (MIC, VOICE_DOWNLINK, VOICE_UPLINK, VOICE_CALL; 8 and 16 kHz) failed with
`Cannot create AudioRecord`. The logcat line before it is
`ServiceUtilities: Request denied by app op: 27` → `getInputForAttr permission denied: recording not allowed for uid 2000`.

Transsion patched `AppOpsService.UidState.evalMode` (seen by decompiling the phone's `services.jar`).
RECORD_AUDIO (op 27) is allowed only when the uid has `PROCESS_CAPABILITY_FOREGROUND_MICROPHONE`.
Voice SIP Agent records from its Shizuku helper (shell, uid 2000). That helper is a cached
background process with capability `---`, so it can never record. Changing the app-op mode does nothing,
because it is already `allow`.

## Fix
- A patched Voice SIP Agent (`docs/patches/voice-sip-agent-0.4.3-in-app-capture.patch`) opens the
  call tap **inside the gateway app process**. That process holds RECORD_AUDIO and runs a
  `microphone`-type foreground service, so its uid shows `state=fgsvc capability=--M`.
- The privileged permissions `CAPTURE_AUDIO_OUTPUT` and `MODIFY_PHONE_STATE` are lent to the app by shell.
  `CaptureDelegationInstrumentation` is started from adb with `am instrument -w` and calls
  `UiAutomation.adoptShellPermissionIdentity(CAPTURE_AUDIO_OUTPUT, MODIFY_PHONE_STATE)`.
  RECORD_AUDIO is left out on purpose, so the app-op is still checked against the app's own uid.
- audioserver caches permission results per uid until it restarts. The instrumentation therefore
  primes the cache with a VOICE_DOWNLINK record (`warm-up #1: voice-downlink record ok`) before any call.
- The build is installed side by side as `io.github.sparkcyf.voicesipagent.agentline`, because the
  official release's signing key is not available. The official app is disabled, not uninstalled.

Measured with no call active: VOICE_DOWNLINK, VOICE_UPLINK and VOICE_CALL open at 8 kHz and 16 kHz
on device 18 (TYPE_TELEPHONY). Uplink injection (AudioTrack → TELEPHONY_TX) is only exercised during a real call.

## Re-arm after every phone reboot (before the first call)
```
adb shell /data/local/tmp/shizuku_starter
adb shell "setsid nohup am instrument -w io.github.sparkcyf.voicesipagent.agentline/io.github.sparkcyf.voicesipagent.app.CaptureDelegationInstrumentation >/dev/null 2>&1 </dev/null &"
adb shell am broadcast -n io.github.sparkcyf.voicesipagent.agentline/io.github.sparkcyf.voicesipagent.app.AdbControlReceiver --es op status
```
The status must show `sip=ready ... app_capture=on ... audio_method=2:direct`.
`laptop-client.py` (build `2026-12-08-build7`, number 7) runs the instrument step automatically when `app_capture` is not on. Its startup re-arm never force-stops the `.agentline` app (that ends the delegation) and never toggles takeover; it starts Shizuku with `shizuku_starter` only when status lacks `shizuku=CONNECTED`.
If the gateway process is killed, the delegation ends with it. Run the instrument command again.

## One-time setup (already done on the handset)
```
adb install -r voice-sip-agent-agentline-debug.apk
adb shell pm grant io.github.sparkcyf.voicesipagent.agentline android.permission.RECORD_AUDIO   # also READ_PHONE_STATE, READ_PHONE_NUMBERS, CALL_PHONE, moe.shizuku.manager.permission.API_V23
# add {"uid":<new uid>,"flags":2,"packages":["io.github.sparkcyf.voicesipagent.agentline"]} to /data/local/tmp/shizuku/shizuku.json, then restart shizuku_starter
# copy SIP config: --es op export on the old app, then import on the new one (never print it)
adb shell am force-stop io.github.sparkcyf.voicesipagent
adb shell pm disable-user --user 0 io.github.sparkcyf.voicesipagent
adb shell cmd role add-role-holder --user 0 android.app.role.DIALER io.github.sparkcyf.voicesipagent.agentline
```

## Rollback
```
adb shell pm enable io.github.sparkcyf.voicesipagent
adb shell cmd role add-role-holder --user 0 android.app.role.DIALER io.github.sparkcyf.voicesipagent
adb uninstall io.github.sparkcyf.voicesipagent.agentline
adb shell cp /data/local/tmp/shizuku.json.bak-20261202 /data/local/tmp/shizuku/shizuku.json
```

## Caveat
This relies on adb/shell permission delegation on one specific handset, not on a supported Android API.
It is a bridge to acceptance on the current hardware. The long-term product path in
`docs/CALL_RELIABILITY_PLAN.md` (verified handset or GSM/SIP gateway) still stands.
