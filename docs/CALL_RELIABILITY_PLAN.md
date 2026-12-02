# Call reliability plan

## Goal

Shop staff can place and receive calls through Asterisk and the attached GSM phone. A call stays established until the browser Hang up action or the remote party ends it. Two-way audio must be proven independently from call setup.

## Findings

- On answered call #48, Asterisk accepted SIP and sent media to the Infinix, but handset RTP uplink stopped around 161 packets. The laptop bridge forwards the RTP payload without decoding or altering its codec.
- On the tested Infinix X697 / Android 11, Voice SIP Agent 0.4.3 reported that it could not create its 16 kHz `AudioRecord`. That is consistent with Android's restriction on capturing cellular call audio: `VOICE_CALL`, `VOICE_UPLINK`, and `VOICE_DOWNLINK` require `CAPTURE_AUDIO_OUTPUT`, a privileged system permission. A relay or portal code change cannot grant this permission to a third-party app.
- Later call #59 did not reach answer: the phone rang, returned SIP 480 after about 35 seconds, and sent no RTP. That call-answer failure cannot be diagnosed as a media failure from this attempt. Latest GitHub main removes the disruptive VPS audio watchdog; do not add it back.
- The portal previously searched for and hung up every channel categorized as an Agent Line channel, and treated an Asterisk CLI query failure as an empty channel list. Hang up now targets the channel recorded for that call, and a failed query does not count as confirmation that the call ended.

## Milestones

1. **Call lifetime and exact hang-up**
   - Keep the Asterisk connected-call absolute timeout disabled for `line-call` and `line-hold`.
   - Keep the exact Asterisk channel returned for that call's AMI originate and use a unique dialplan-context match only as a recovery fallback.
   - Hang up only the tracked channel; mark the record/desk idle only after Asterisk confirms that channel is gone.
   - Acceptance: an answered test call stays up for at least 60 seconds; browser Hang up clears its specific Asterisk call and returns the line to idle; another unrelated line remains untouched. First verify the phone answers (SIP 200); a 480/no-answer attempt is not a media test.

2. **Handset audio source**
   - Use a GSM/SIP gateway that exposes the cellular leg as SIP/RTP, or an Android handset/app whose call audio tap is supported by its OS/vendor and verified in a sustained call.
   - Do not use hidden/root/system-permission workarounds as a product requirement.
   - Acceptance: phone uplink RTP continues beyond 250 packets, downlink is present, and audio is intelligible in both directions.

3. **Browser audio**
   - With phone uplink stable, verify the AudioSocket/WebSocket path and nonzero browser receive peak, then verify microphone audio reaches the phone.
   - Acceptance: two-way sound during the same 60 second call, without relying only on packet counters.

4. **Closeout**
   - Capture sanitized Asterisk, bridge, and browser evidence; update issues #7 and #8 only when their acceptance checks pass.

## Current status

Source changes in this branch address exact-channel hang-up/query confirmation. Latest GitHub source intentionally keeps the VPS repair watchdog removed. Local tests and production build pass. Live acceptance still needs a human at the Wi-Fi laptop/phone to answer a test call: latest call #59 returned 480 before answer, while earlier answered call #48 exposed a separate audio capture failure. Do not close #7/#8 or call the desk production-ready until milestones 1–3 are proven on a live call.
