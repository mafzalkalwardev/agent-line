package io.github.sparkcyf.voicesipagent.pjsua2

import io.github.sparkcyf.voicesipagent.voice.AbstractCallLeg
import io.github.sparkcyf.voicesipagent.voice.CallLeg
import io.github.sparkcyf.voicesipagent.voice.HangupCause
import io.github.sparkcyf.voicesipagent.voice.LegDirection
import io.github.sparkcyf.voicesipagent.voice.LegState
import io.github.sparkcyf.voicesipagent.voice.Party
import io.github.sparkcyf.voicesipagent.voice.PjsuaGuard
import io.github.sparkcyf.voicesipagent.voice.redactNumber
import org.pjsip.pjsua2.AudioMedia
import org.pjsip.pjsua2.Call
import org.pjsip.pjsua2.CallOpParam
import org.pjsip.pjsua2.CallSendDtmfParam
import org.pjsip.pjsua2.OnCallMediaStateParam
import org.pjsip.pjsua2.OnCallStateParam
import org.pjsip.pjsua2.OnDtmfDigitParam
import org.pjsip.pjsua2.SipHeader
import org.pjsip.pjsua2.StreamStat
import org.pjsip.pjsua2.pjmedia_type
import org.pjsip.pjsua2.pjsip_inv_state
import org.pjsip.pjsua2.pjsua_call_media_status
import org.pjsip.pjsua2.pjsua_dtmf_method
import java.util.concurrent.ScheduledFuture

/**
 * One SIP call as a [CallLeg]. All pjsua objects are created, used and deleted on the pjsua thread;
 * the public leg methods just post there.
 */
internal class PjsipCall(
    private val owner: PjsipEndpoint,
    direction: LegDirection,
    remote: Party,
    target: String?,
    line: Int?,
    id: String,
) : AbstractCallLeg(id, "sip", direction, remote, target, line) {
    private val log get() = owner.log

    // pjsua thread only
    private var call: GwCall? = null
    private var conf: ConfPort? = null
    private var peer: AudioMedia? = null
    private val port = PjsipMediaPort()
    private var ringTimer: ScheduledFuture<*>? = null
    private var localCause: HangupCause? = null
    private var lastRxPackets = -1L
    private var lastRxChangeMs = 0L
    /** True only after PJSUA reported an active audio stream. Stats calls before that throw PJ_EINVAL. */
    private var mediaActive = false

    val pjId: Int get() = call?.id ?: -1

    // ------------------------------------------------------------ setup

    fun startOutbound(target: String, caller: Party) {
        val acc = owner.account ?: return endNow(HangupCause.UNAVAILABLE, "no account")
        val c = GwCall(acc)
        // Keep the director reachable before makeCall: pjsua can callback before makeCall returns.
        call = c
        val prm = CallOpParam(true)
        val display = (caller.displayName ?: caller.number ?: owner.config.displayName)?.replace("\"", "")
        if (display != null) prm.txOption.localUri = "\"$display\" <${owner.aor}>"
        caller.number?.let { n ->
            prm.txOption.headers.add(SipHeader().apply { hName = "P-Asserted-Identity"; hValue = "<${owner.uriFor(n)}>" })
        }
        line?.let { slot ->
            prm.txOption.headers.add(SipHeader().apply { hName = Invite.LINE_HEADER; hValue = slot.toString() })
        }
        try {
            c.makeCall(owner.uriFor(target), prm)
        } catch (e: Exception) {
            log.warn("makeCall failed: ${PjsuaLib.redact(e.message.orEmpty())}")
            if (call === c) {
                call = null
                runCatching { c.delete() }
            }
            if (state != LegState.ENDED) endNow(HangupCause.NETWORK_ERROR, "makeCall failed")
            return
        } finally {
            prm.delete()
        }
        if (call !== c || state == LegState.ENDED) return
        owner.calls[c.id] = this
        log.info("dialing ${redactNumber(target)} (call $id)")
        transition(LegState.PROCEEDING)
        ringTimer = PjsuaLib.schedule(owner.config.ringTimeoutMs) {
            if (state < LegState.CONNECTED) {
                log.info("call $id ring timeout")
                doHangup(HangupCause.NO_ANSWER)
            }
        }
    }

    /** Takes over an INVITE that pjsua has already parsed. */
    fun attachInbound(c: GwCall) {
        call = c
        owner.calls[c.id] = this
        transition(LegState.PROCEEDING)
    }

    // ------------------------------------------------------------ CallLeg

    override fun ring() = PjsuaLib.post {
        val c = call ?: return@post
        if (direction != LegDirection.INBOUND || state >= LegState.CONNECTED) return@post
        answerWith(c, 180)
        transition(LegState.RINGING)
    }

    override fun answer() = PjsuaLib.post {
        val c = call ?: return@post
        if (direction != LegDirection.INBOUND || state >= LegState.CONNECTED) return@post
        answerWith(c, 200)
    }

    override fun hangup(cause: HangupCause) = PjsuaLib.post { doHangup(cause) }

    override fun sendDtmf(digit: Char, durationMs: Int) = PjsuaLib.post {
        val c = call ?: return@post
        if (state != LegState.CONNECTED) return@post
        val p = CallSendDtmfParam()
        p.method = pjsua_dtmf_method.PJSUA_DTMF_METHOD_RFC2833
        p.digits = digit.toString()
        p.duration = durationMs.toLong()
        try {
            c.sendDtmf(p)
        } catch (e: Exception) {
            log.warn("sendDtmf failed: ${e.message}")
        } finally {
            p.delete()
        }
    }

    // ------------------------------------------------------------ internals (pjsua thread)

    private fun answerWith(c: GwCall, code: Int) {
        val prm = CallOpParam()
        prm.statusCode = code
        try {
            c.answer(prm)
            // A 200 with no ACK leaves the call unconfirmed; the bridge ends it after a short wait.
            if (code == 200) log.info("call $id answer 200 sent via ${owner.config.transport.id}; waiting for ACK")
        } catch (e: Exception) {
            log.warn("answer($code) failed: ${e.message}")
        } finally {
            prm.delete()
        }
    }

    fun doHangup(cause: HangupCause) {
        val c = call
        if (c == null) {
            endNow(cause, null)
            return
        }
        if (localCause == null) localCause = cause
        val prm = CallOpParam()
        // Only used for an unanswered inbound INVITE; otherwise pjsua sends CANCEL or BYE.
        if (direction == LegDirection.INBOUND && state < LegState.CONNECTED) prm.statusCode = SipCauses.forCause(cause)
        try {
            c.hangup(prm)
        } catch (e: Exception) {
            // Already disconnected or never sent: finish locally.
            finish(cause)
        } finally {
            prm.delete()
        }
    }

    private fun endNow(cause: HangupCause, why: String?) {
        if (why != null) log.info("call $id: $why")
        transition(LegState.ENDED, cause)
    }

    internal fun onState(c: GwCall) {
        val info = try {
            c.info
        } catch (t: Throwable) {
            log.warn("call $id info failed: ${t.javaClass.simpleName}")
            if (state != LegState.ENDED) finish(localCause ?: HangupCause.NETWORK_ERROR)
            return
        }
        try {
            val st = info.state
            val code = info.lastStatusCode
            when (st) {
                pjsip_inv_state.PJSIP_INV_STATE_EARLY ->
                    if (direction == LegDirection.OUTBOUND && (code == 180 || code == 183)) transition(LegState.RINGING)
                pjsip_inv_state.PJSIP_INV_STATE_CONFIRMED -> {
                    ringTimer?.cancel(false)
                    lastRxChangeMs = System.currentTimeMillis()
                    if (transition(LegState.CONNECTED)) log.info("call $id connected (${codecOf(c)})")
                    if (peer != null) publishMedia(port)
                }
                pjsip_inv_state.PJSIP_INV_STATE_DISCONNECTED -> {
                    // The stream is already gone on CANCEL / early BYE. getStreamStat here throws
                    // PJ_EINVAL inside this director callback and segfaults the pjsua thread.
                    mediaActive = false
                    val cause = localCause ?: if (state == LegState.CONNECTED) HangupCause.NORMAL else SipCauses.toCause(code)
                    log.info("call $id ended: $code $cause")
                    finish(cause)
                }
            }
        } catch (t: Throwable) {
            log.warn("call $id state handling failed", t)
            if (state != LegState.ENDED) finish(localCause ?: HangupCause.NETWORK_ERROR)
        } finally {
            runCatching { info.delete() }.onFailure { log.warn("call $id info delete failed: ${it.javaClass.simpleName}") }
        }
    }

    internal fun onMediaState(c: GwCall) {
        val info = try {
            c.info
        } catch (t: Throwable) {
            log.warn("call $id media info failed: ${t.javaClass.simpleName}")
            return
        }
        try {
            val mi = info.media
            var audioActive = false
            for (i in 0 until mi.size) {
                val m = mi[i]
                if (m.type != pjmedia_type.PJMEDIA_TYPE_AUDIO) continue
                if (m.status != pjsua_call_media_status.PJSUA_CALL_MEDIA_ACTIVE) continue
                audioActive = true
                try {
                    val am = c.getAudioMedia(m.index.toInt())
                    val cp = conf ?: ConfPort(port).also { it.register("gw-$id"); conf = it }
                    am.startTransmit(cp)
                    cp.startTransmit(am)
                    peer?.takeIf { it !== am }?.delete()
                    peer = am
                    log.info("call $id audio bridged (conf slot ${am.portId} <-> ${cp.portId})")
                } catch (t: Throwable) {
                    log.warn("call $id media connect failed: ${t.message}")
                }
                break
            }
            mediaActive = audioActive
        } catch (t: Throwable) {
            log.warn("call $id media state failed", t)
        } finally {
            runCatching { info.delete() }.onFailure { log.warn("call $id media info delete failed: ${it.javaClass.simpleName}") }
        }
        if (peer != null && state == LegState.CONNECTED) publishMedia(port)
    }

    internal fun onDtmf(digit: String) {
        digit.firstOrNull()?.let { publishDtmf(it, CallLeg.DEFAULT_DTMF_MS) }
    }

    /** Dead-peer check for connected calls; called every few seconds on the pjsua thread. */
    internal fun checkRtp(now: Long) {
        val c = call ?: return
        if (state != LegState.CONNECTED || peer == null || !PjsuaGuard.streamStatsReadable(mediaActive)) return
        val rx = try {
            val ss = c.getStreamStat(0)
            try {
                // Counters only: RTP/RTCP and jitter-buffer state plus the bridge FIFOs.
                log.info("call $id rtp ${describe(ss)} ${port.stats()}")
                ss.rtcp.rxStat.pkt
            } finally {
                runCatching { ss.delete() }
            }
        } catch (t: Throwable) {
            log.warn("call $id stream stat failed: ${t.javaClass.simpleName}")
            return
        }
        if (rx != lastRxPackets) {
            lastRxPackets = rx
            lastRxChangeMs = now
        } else if (now - lastRxChangeMs > owner.config.rtpTimeoutMs) {
            log.info("call $id: no RTP for ${owner.config.rtpTimeoutMs / 1000}s, hanging up")
            doHangup(HangupCause.NETWORK_ERROR)
        }
    }

    internal fun failForWorkerLoss() = finish(HangupCause.NETWORK_ERROR)

    private fun finish(cause: HangupCause) {
        ringTimer?.cancel(false)
        val c = call
        call = null
        // Also used after a worker failure; avoid a JNI lookup merely to remove the leg.
        owner.calls.values.remove(this)
        // Defer deletes: we may be inside a callback of exactly these objects.
        val cp = conf
        val am = peer
        conf = null
        peer = null
        try {
            transition(LegState.ENDED, cause)
            log.info("call $id media ${port.stats()}")
        } finally {
            // Never delete a Call inside its own director callback. A provisioning restart is not
            // inside that callback, so the wrapper is freed before the account is destroyed.
            owner.deferNativeRelease {
                try { am?.delete() } finally {
                    try { cp?.delete() } finally { c?.delete() }
                }
            }
            if (owner.inPjsuaCallback == 0) owner.flushNativeReleases()
            else PjsuaLib.post { owner.flushNativeReleases() }
        }
    }

    private fun describe(ss: StreamStat): String {
        val rtcp = ss.rtcp
        val rx = rtcp.rxStat
        val tx = rtcp.txStat
        val jb = ss.jbuf
        return "rx[pkt=${rx.pkt} loss=${rx.loss} discard=${rx.discard} dup=${rx.dup} reorder=${rx.reorder}" +
            " jitter=${rx.jitterUsec.mean / 1000}/${rx.jitterUsec.max / 1000}ms" +
            " ipdv=${rtcp.rxIpdvUsec.mean / 1000}/${rtcp.rxIpdvUsec.max / 1000}ms]" +
            " tx[pkt=${tx.pkt} peerLoss=${tx.loss}] rtt=${rtcp.rttUsec.mean / 1000}ms" +
            " jbuf[delay=${jb.avgDelayMsec}/${jb.maxDelayMsec}ms prefetch=${jb.prefetch} size=${jb.size}" +
            " lost=${jb.lost} discard=${jb.discard} empty=${jb.empty}]"
    }

    private fun codecOf(c: GwCall): String {
        if (!PjsuaGuard.streamStatsReadable(mediaActive)) return "?"
        return try {
            val si = c.getStreamInfo(0)
            try {
                si.codecName
            } finally {
                runCatching { si.delete() }
            }
        } catch (t: Throwable) {
            log.warn("call $id stream info failed: ${t.javaClass.simpleName}")
            "?"
        }
    }

    private fun callback(name: String, body: () -> Unit) {
        owner.inPjsuaCallback++
        try {
            PjsuaGuard.guard({ t ->
                log.warn("pjsua callback $name failed", t)
                if (name == "onCallState" && state != LegState.ENDED) finish(localCause ?: HangupCause.NETWORK_ERROR)
            }, body)
        } finally {
            owner.inPjsuaCallback--
        }
    }

    /** pjsua2 call object; forwards callbacks to the leg. Deleted only after the callback returns. */
    internal inner class GwCall(acc: PjsipEndpoint.GwAccount, callId: Int = -1) : Call(acc, callId) {
        override fun onCallState(prm: OnCallStateParam) = callback("onCallState") { onState(this) }
        override fun onCallMediaState(prm: OnCallMediaStateParam) = callback("onCallMediaState") { onMediaState(this) }
        override fun onDtmfDigit(prm: OnDtmfDigitParam) = callback("onDtmfDigit") { onDtmf(prm.digit) }
    }
}
