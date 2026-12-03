# Call reliability plan

## Goal

Shop staff can place and receive calls through Asterisk and the attached GSM phone. A call stays established until the browser Hang up action or the remote party ends it. Two-way audio must be proven independently from call setup.

## Findings

- On answered call #48, Asterisk accepted SIP and sent media to the Infinix, but handset RTP uplink stopped around 161 packets. The laptop bridge forwards the RTP payload without decoding or altering its codec.
- On the tested Infinix X697 / Android 11, Voice SIP Agent 0.4.3 reported that it could not create its 16 kHz `AudioRecord`. That is consistent with Android's restriction on capturing cellular call audio: `VOICE_CALL`, `VOICE_UPLINK`, and `VOICE_DOWNLINK` require `CAPTURE_AUDIO_OUTPUT`, a privileged system permission. A relay or portal code change cannot grant this permission to a third-party app.
- A later answered call on the same phone/app using the built-in SIP stack (8 kHz) failed the same way: four `Cannot create AudioRecord` errors after the phone's cellular leg answered, followed by `audio setup failed` and local `NETWORK_ERROR` hangup. The bridge reported both legs connected first. Device status was app 0.4.3, Shizuku 13.5.4, Direct telephony, `audioReady=true`, earpiece mute off. This makes another test with the current setup unproductive.
- Upstream Voice SIP Agent docs say Call redirection is Android 13+; this device runs Android 11. The available capture method change is therefore not supported here. The next supported path is a model/firmware verified to expose the tap, or a GSM/SIP gateway. Do not pursue root/system permission workarounds as a product dependency.
- Root cause of both capture failures (2026-12-02): Transsion firmware allows RECORD_AUDIO only for uids with the foreground-microphone capability, and the Shizuku helper (uid 2000) never has it. A patched in-app tap with shell-delegated CAPTURE_AUDIO_OUTPUT is installed and opens TYPE_TELEPHONY capture while idle. It awaits one answered call. Details and re-arm steps: `docs/INFINIX_IN_APP_CAPTURE.md`. This is a handset-specific bridge, not the product dependency.
- Later call #59 did not reach answer: the phone rang, returned SIP 480 after about 35 seconds, and sent no RTP. That call-answer failure cannot be diagnosed as a media failure from this attempt. Latest GitHub main removes the disruptive VPS audio watchdog; do not add it back.
- The portal previously searched for and hung up every channel categorized as an Agent Line channel, and treated an Asterisk CLI query failure as an empty channel list. Hang up now targets the channel recorded for that call, and a failed query does not count as confirmation that the call ended.

## Milestones

1. **Call lifetime and exact hang-up**
   - Keep the Asterisk connected-call absolute timeout disabled for `line-call` and `line-hold`.
   - Keep the exact Asterisk channel returned for that call's AMI originate and use a unique dialplan-context match only as a recovery fallback.
   - Hang up only the tracked channel; mark the record/desk idle only after Asterisk confirms that channel is gone.
   - Acceptance: an answered test call stays up for at least 60 seconds; browser Hang up clears its specific Asterisk call and returns the line to idle; another unrelated line remains untouched. First verify the phone answers (SIP 200); a 480/no-answer attempt is not a media test.

2. **Handset audio source**
   - Use a GSM/SIP gateway that exposes the cellular leg as SIP/RTP, or an Android handset/app whose call audio tap is supported by its OS/vendor and verified in a sustained call. The current X697/Android 11 + Voice SIP Agent 0.4.3 configuration has failed both PJSUA2 16 kHz and built-in 8 kHz capture; do not repeat calls until this path changes.
   - Do not use hidden/root/system-permission workarounds as a product requirement.
   - Acceptance: phone uplink RTP continues beyond 250 packets, downlink is present, and audio is intelligible in both directions.

3. **Browser audio**
   - With phone uplink stable, verify the AudioSocket/WebSocket path and nonzero browser receive peak, then verify microphone audio reaches the phone.
   - Acceptance: two-way sound during the same 60 second call, without relying only on packet counters.

4. **Closeout**
   - Capture sanitized Asterisk, bridge, and browser evidence; update issues #7 and #8 only when their acceptance checks pass.

## Current status

Source changes in this branch address exact-channel hang-up/query confirmation. Latest GitHub source intentionally keeps the VPS repair watchdog removed. The current Android handset capture path is blocked after two capture methods failed; first change to a supported handset or GSM/SIP gateway. Then resume #7: sustain and verify RTP for 60 seconds, browser Hang up, confirm the specific channel clears. Only after that proceed to #8 browser audio. Do not close #7/#8 or call the desk production-ready until milestones 1–3 are proven.
