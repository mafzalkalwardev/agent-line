package io.github.sparkcyf.voicesipagent.privileged

import android.content.ComponentName
import android.content.Context
import android.content.ServiceConnection
import android.content.pm.PackageManager
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import io.github.sparkcyf.voicesipagent.privileged.shell.PrivilegedService
import rikka.shizuku.Shizuku
import java.util.concurrent.CopyOnWriteArrayList

/**
 * App-side lifecycle for the Shizuku UserService: waits for the Shizuku binder (it appears ~15 s
 * after boot via wireless debugging), checks permission, binds [PrivilegedService] and reports
 * every transition so the app can re-run setup when the service (re)connects.
 */
class ShizukuConnector(context: Context, private val log: (String) -> Unit) {
    enum class State { STOPPED, SHIZUKU_NOT_RUNNING, PERMISSION_REQUIRED, PERMISSION_DENIED, BINDING, CONNECTED, ERROR }

    fun interface Listener {
        fun onChanged(state: State, service: IPrivilegedService?)
    }

    private val app = context.applicationContext
    private val listeners = CopyOnWriteArrayList<Listener>()
    @Volatile var state = State.SHIZUKU_NOT_RUNNING; private set
    @Volatile var service: IPrivilegedService? = null; private set
    @Volatile var detail: String = ""; private set
    /**
     * Which step failed, for the portal health report: [STEP_NO_PERMISSION],
     * [STEP_BINDER_NOT_RECEIVED], [STEP_USERSERVICE_START], or [STEP_USERSERVICE_EXIT].
     * Empty when the helper is connected or takeover is off.
     */
    @Volatile var failureStep: String = ""; private set
    @Volatile private var started = false
    private val main = Handler(Looper.getMainLooper())
    private var generation = 0L
    private var connection: ServiceConnection? = null
    private var bindTimeout: Runnable? = null
    private var bindAttempt = 0
    private var helperDeaths = 0
    private var permissionRequested = false

    private val args = Shizuku.UserServiceArgs(ComponentName(app.packageName, PrivilegedService::class.java.name))
        .daemon(false)
        .processNameSuffix("shell")
        .debuggable(false)
        .tag("vsa-privileged")
        // Restart the shell process whenever a new APK is installed so it never runs stale code.
        .version((app.packageManager.getPackageInfo(app.packageName, 0).lastUpdateTime / 1000 % Int.MAX_VALUE).toInt())

    private fun connection(epoch: Long) = object : ServiceConnection {
        override fun onServiceConnected(name: ComponentName, binder: IBinder?) {
            synchronized(this@ShizukuConnector) {
                if (!started || generation != epoch) return
                if (binder == null || !binder.pingBinder()) {
                    cancelBindTimeout()
                    set(State.ERROR, null, STEP_USERSERVICE_START,
                        "UserService start: the helper binder is dead. Tap Retry Shizuku.")
                    scheduleRebind(epoch, REBIND_GAP_MS)
                    return
                }
                val svc = IPrivilegedService.Stub.asInterface(binder)
                val uid = try { svc.uid } catch (e: Exception) { -1 }
                cancelBindTimeout()
                if (uid != 2000 && uid != 0) {
                    set(State.ERROR, null, STEP_USERSERVICE_START,
                        "UserService start: unexpected privileged uid $uid. Tap Retry Shizuku.")
                    return
                }
                bindAttempt = 0
                helperDeaths = 0
                permissionRequested = false
                set(State.CONNECTED, svc, "", "uid $uid")
            }
        }

        override fun onServiceDisconnected(name: ComponentName) {
            synchronized(this@ShizukuConnector) {
                if (!started || generation != epoch) return
                connection = null
                cancelBindTimeout()
                helperDeaths++
                set(State.ERROR, null, STEP_USERSERVICE_EXIT,
                    "UserService exit: the helper process stopped. The phone's battery manager may have killed it. " +
                        "Rebinding. Turn off battery optimization for Shizuku and this app, then tap Retry Shizuku if it stays down.")
                // Shizuku clears its dead connection after this callback returns. Rebinding
                // inside the callback would reuse the connection it is about to discard.
                // The first death rebinds at once. Later deaths wait, so an OEM killer cannot
                // spin BINDING and STOPPED as fast as it can destroy the process.
                val delay = if (helperDeaths <= 1) 0L else minOf(30_000L, REBIND_GAP_MS * helperDeaths)
                val rebound = Runnable {
                    synchronized(this@ShizukuConnector) {
                        if (started && generation == epoch && state != State.CONNECTED) onBinder()
                    }
                }
                if (delay == 0L) main.post(rebound) else main.postDelayed(rebound, delay)
            }
        }
    }

    private val binderReceived = Shizuku.OnBinderReceivedListener { onBinder() }
    private val binderDead = Shizuku.OnBinderDeadListener {
        synchronized(this) {
            if (!started) return@synchronized
            cancelBindTimeout()
            dropConnection(killProcess = false)
            val epoch = generation
            set(State.SHIZUKU_NOT_RUNNING, null, STEP_BINDER_NOT_RECEIVED,
                "binder not received: Shizuku stopped. Start Shizuku with Wireless debugging, open this app, then tap Retry Shizuku.")
            // The received listener should fire when Shizuku comes back. TECNO sometimes
            // drops that callback, so look again shortly as well.
            main.postDelayed({
                synchronized(this) {
                    if (started && generation == epoch && state != State.CONNECTED && state != State.BINDING) onBinder()
                }
            }, REBIND_GAP_MS)
        }
    }
    private val permissionResult = Shizuku.OnRequestPermissionResultListener { code, result ->
        synchronized(this) {
            if (!started || code != PERMISSION_REQUEST) return@OnRequestPermissionResultListener
            permissionRequested = false
            if (result == PackageManager.PERMISSION_GRANTED) bind()
            else set(State.PERMISSION_DENIED, null, STEP_NO_PERMISSION,
                "no permission: Shizuku denied access. In the Shizuku app, allow Agent Line Gateway, then tap Retry Shizuku.")
        }
    }

    @Synchronized
    fun start() {
        if (started) return
        started = true
        generation++
        Shizuku.addBinderDeadListener(binderDead)
        Shizuku.addRequestPermissionResultListener(permissionResult)
        Shizuku.addBinderReceivedListenerSticky(binderReceived)
    }

    /** Removes this app's listeners and helper; the shared Shizuku server is left running. */
    @Synchronized
    fun stop() {
        if (!started && state == State.STOPPED) return
        started = false
        generation++
        Shizuku.removeBinderReceivedListener(binderReceived)
        Shizuku.removeBinderDeadListener(binderDead)
        Shizuku.removeRequestPermissionResultListener(permissionResult)
        runCatching { service?.closeCallAudio() }.onFailure { log("shizuku: audio cleanup failed: ${it.message}") }
        cancelBindTimeout()
        val bound = connection
        connection = null
        if (bound != null) {
            // Clear the client connection synchronously before killing the helper. Otherwise a
            // rapid restart can reuse the old connection while its death callback is still queued.
            runCatching { Shizuku.unbindUserService(args, bound, false) }
                .onFailure { log("shizuku: connection removal failed: ${it.message}") }
            runCatching { Shizuku.unbindUserService(args, bound, true) }
                .onFailure { log("shizuku: helper removal failed: ${it.message}") }
        }
        set(State.STOPPED, null, "", "takeover off")
    }

    fun addListener(l: Listener) {
        listeners.addIfAbsent(l)
        l.onChanged(state, service)
    }

    fun removeListener(l: Listener) {
        listeners.remove(l)
    }

    /** Asks Shizuku for permission (shows Shizuku's dialog). Call from the UI. */
    @Synchronized
    fun requestPermission() {
        if (!started) return
        try {
            if (!Shizuku.pingBinder()) return set(State.SHIZUKU_NOT_RUNNING, null, STEP_BINDER_NOT_RECEIVED,
                "binder not received: start Shizuku first")
            if (Shizuku.checkSelfPermission() == PackageManager.PERMISSION_GRANTED) {
                permissionRequested = false
                bind()
            } else askForPermission()
        } catch (e: RuntimeException) {
            set(State.ERROR, null, STEP_NO_PERMISSION, "no permission: request failed: ${e.message}. Tap Grant Shizuku.")
        }
    }

    @Synchronized
    private fun onBinder() {
        if (!started) return
        try {
            if (!Shizuku.pingBinder()) return set(State.SHIZUKU_NOT_RUNNING, null, STEP_BINDER_NOT_RECEIVED,
                "binder not received: Shizuku is not running. Start it with Wireless debugging, open this app, then tap Retry Shizuku.")
            if (Shizuku.isPreV11() || Shizuku.getVersion() < 13) return set(State.ERROR, null, STEP_USERSERVICE_START,
                "UserService start: Shizuku v13 or newer is required.")
            if (Shizuku.checkSelfPermission() == PackageManager.PERMISSION_GRANTED) {
                permissionRequested = false
                bind()
            } else askForPermission()
        } catch (e: RuntimeException) {
            set(State.ERROR, null, STEP_BINDER_NOT_RECEIVED, "binder not received: Shizuku check failed: ${e.message}")
        }
    }

    /** Permission can be dropped while Shizuku restarts. Ask again instead of binding forever. */
    private fun askForPermission() {
        cancelBindTimeout()
        dropConnection(killProcess = true)
        set(State.PERMISSION_REQUIRED, null, STEP_NO_PERMISSION,
            "no permission: Shizuku is running but this app is not allowed. Tap Grant Shizuku.")
        if (permissionRequested) return
        permissionRequested = true
        runCatching { Shizuku.requestPermission(PERMISSION_REQUEST) }
            .onFailure {
                permissionRequested = false
                set(State.ERROR, null, STEP_NO_PERMISSION, "no permission: request failed: ${it.message}. Tap Grant Shizuku.")
            }
    }

    /**
     * Drop a stuck helper bind and try again. Shizuku 13.6 on Transsion often never calls
     * [ServiceConnection.onServiceConnected] after [Shizuku.bindUserService]; without this the
     * connector stays in [State.BINDING] forever.
     */
    @Synchronized
    fun retry() {
        if (!started) return
        log("shizuku: retry from $state ($detail)")
        cancelBindTimeout()
        dropConnection(killProcess = true)
        generation++
        bindAttempt = 0
        helperDeaths = 0
        permissionRequested = false
        state = State.SHIZUKU_NOT_RUNNING
        service = null
        onBinder()
    }

    private fun bind() {
        if (!started || state == State.BINDING) return
        if (state == State.CONNECTED && service?.asBinder()?.pingBinder() == true) return
        if (Shizuku.checkSelfPermission() != PackageManager.PERMISSION_GRANTED) {
            askForPermission()
            return
        }
        cancelBindTimeout()
        val epoch = ++generation
        val wait = BIND_TIMEOUTS_MS[bindAttempt.coerceAtMost(BIND_TIMEOUTS_MS.lastIndex)]
        set(State.BINDING, null, STEP_USERSERVICE_START, "UserService start: binding helper, waiting ${wait / 1000}s")
        try {
            val bound = connection(epoch)
            connection = bound
            Shizuku.bindUserService(args, bound)
            val timeout = Runnable {
                synchronized(this) {
                    if (!started || generation != epoch || state != State.BINDING) return@synchronized
                    dropConnection(killProcess = true)
                    bindAttempt++
                    set(State.ERROR, null, STEP_USERSERVICE_START,
                        "UserService start: bind timed out. Shizuku is running, but the helper never connected. " +
                            "Tap Retry Shizuku. On Infinix or TECNO, open Shizuku, allow Agent Line Gateway, " +
                            "and turn off battery optimization for Shizuku and this app.")
                    if (bindAttempt < MAX_AUTO_REBINDS) scheduleRebind(epoch, REBIND_GAP_MS * bindAttempt)
                }
            }
            bindTimeout = timeout
            main.postDelayed(timeout, wait)
        } catch (e: RuntimeException) {
            cancelBindTimeout()
            set(State.ERROR, null, STEP_USERSERVICE_START, "UserService start: bindUserService failed: ${e.message}. Tap Retry Shizuku.")
            if (bindAttempt < MAX_AUTO_REBINDS) {
                bindAttempt++
                scheduleRebind(epoch, REBIND_GAP_MS * bindAttempt)
            }
        }
    }

    /** Try again after [delayMs] unless a newer bind or a successful connection already owns the helper. */
    private fun scheduleRebind(epoch: Long, delayMs: Long) {
        main.postDelayed({
            synchronized(this) {
                if (!started || generation != epoch || state == State.CONNECTED || state == State.BINDING) return@synchronized
                onBinder()
            }
        }, delayMs)
    }

    private fun dropConnection(killProcess: Boolean) {
        val bound = connection ?: return
        connection = null
        runCatching { Shizuku.unbindUserService(args, bound, false) }
            .onFailure { log("shizuku: connection removal failed: ${it.message}") }
        if (!killProcess) return
        runCatching { Shizuku.unbindUserService(args, bound, true) }
            .onFailure { log("shizuku: helper removal failed: ${it.message}") }
    }

    private fun cancelBindTimeout() {
        bindTimeout?.let { main.removeCallbacks(it) }
        bindTimeout = null
    }

    private fun set(s: State, svc: IPrivilegedService?, step: String, why: String) {
        state = s
        service = svc
        failureStep = if (s == State.CONNECTED || s == State.STOPPED) "" else step
        detail = why
        log("shizuku: $s step=${failureStep.ifEmpty { "ok" }} ($why)")
        listeners.forEach { it.onChanged(s, svc) }
    }

    companion object {
        private const val PERMISSION_REQUEST = 4101
        const val STEP_NO_PERMISSION = "no_permission"
        const val STEP_BINDER_NOT_RECEIVED = "binder_not_received"
        const val STEP_USERSERVICE_START = "userservice_start"
        const val STEP_USERSERVICE_EXIT = "userservice_exit"
        /**
         * Shizuku 13.6 on Transsion (Infinix, TECNO) can accept bindUserService and never call
         * back, or the OEM battery manager can kill the helper while it is starting. The wait
         * grows across attempts instead of giving up at 12s.
         */
        internal val BIND_TIMEOUTS_MS = longArrayOf(20_000L, 30_000L, 45_000L)
        private const val MAX_AUTO_REBINDS = 3
        private const val REBIND_GAP_MS = 5_000L
    }
}
