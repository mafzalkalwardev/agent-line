# Agent Line Gateway

This directory is a fork of [Voice SIP Agent](https://github.com/sparkcyf/android-voice-sip-agent) by sparkcyf.

The upstream project is GPL-2.0. Its `LICENSE` and `THIRD_PARTY_NOTICES.md` stay in force for this tree. Agent Line changes are under the same license.

The in-app call-audio tap (`InProcessCallAudio`, `CaptureDelegationInstrumentation`) is the fix for Transsion firmware (Infinix, Tecno, itel). Those builds only allow call recording while the app itself holds the foreground microphone, so a Shizuku shell process fails with `Cannot create AudioRecord`.

The Shizuku client API (`dev.rikka.shizuku`) is Apache-2.0, from [RikkaApps/Shizuku](https://github.com/RikkaApps/Shizuku). This app uses that client. It does not vendor the Shizuku server. Pairing still happens in the Shizuku app, on the phone, with the wireless-debugging code Android shows. No computer is required after that.

Application id: `com.induswebagency.agentline.gateway`. It installs beside the upstream Voice SIP Agent package.

Operator steps, ports, and the provisioning API are in `docs/GATEWAY_APP.md` at the repository root.
