# Third-party notices (setup downloads)

Files served from Admin → Setup guide are pinned builds of upstream open-source projects. Checksums are in `scripts/setup-downloads.manifest.json`.

## Voice SIP Agent

- Project: sparkcyf/android-voice-sip-agent (GPL-3.0)
- Pinned release: v0.4.3
- Package expected by our laptop link: `io.github.sparkcyf.voicesipagent`
- APK and matching source archive are offered from the portal for compliance.

## Shizuku

- Project: RikkaApps/Shizuku
- Pinned release: v13.5.4
- Used by Voice SIP Agent for privileged APIs on the shop phone.

## Android Debug Bridge (adb)

- Not shipped from this portal.
- The laptop link looks for `adb` on PATH (optional USB tuning). Install Google Android SDK Platform-Tools separately (Apache 2.0).

## Python

- Not shipped from this portal.
- Windows laptops need Python 3 for the laptop link script.