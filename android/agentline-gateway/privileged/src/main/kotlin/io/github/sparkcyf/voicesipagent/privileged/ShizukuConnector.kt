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
    @Volatile private var started = false
    private val main = Handler(Looper.getMainLooper())
    private var generation = 0L
    private var connection: ServiceConnection? = null
    private var bindTimeout: Runnable? = null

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
                    set(State.ERROR, null, "UserService binder is dead. Tap Retry Shizuku.")
                    return
                }
                val svc = IPrivilegedService.Stub.asInterface(binder)
                val uid = try { svc.uid } catch (e: Exception) { -1 }
                cancelBindTimeout()
                if (uid != 2000 && uid != 0) {
                    set(State.ERROR, null, "unexpected privileged uid $uid. Tap Retry Shizuku.")
                    return
                }
                set(State.CONNECTED, svc, "uid $uid")
            }
        }

        override fun onServiceDisconnected(name: ComponentName) {
            synchronized(this@ShizukuConnector) {
                if (!started || generation != epoch) return
                connection = null
                cancelBindTimeout()
                set(State.ERROR, null, "UserService binder died. Tap Retry Shizuku.")
                // Shizuku clears its dead connection after this callback returns. Rebinding
                // inside the callback would reuse the connection it is about to discard.
                main.post {
                    synchronized(this@ShizukuConnector) {
                        if (started && generation == epoch) onBinder()
                    }
                }
            }
        }
    }

    private val binderReceived = Shizuku.OnBinderReceivedListener { onBinder() }
    private val binderDead = Shizuku.OnBinderDeadListener {
        synchronized(this) {
            if (!started) return@synchronized
            cancelBindTimeout()
            set(State.SHIZUKU_NOT_RUNNING, null, "Shizuku binder died. Start Shizuku, then tap Retry Shizuku.")
        }
    }
    private val permissionResult = Shizuku.OnRequestPermissionResultListener { code, result ->
        synchronized(this) {
            if (!started || code != PERMISSION_REQUEST) return@OnRequestPermissionResultListener
            if (result == PackageManager.PERMISSION_GRANTED) bind()
            else set(State.PERMISSION_DENIED, null, "Shizuku denied access. In the Shizuku app, allow Agent Line Gateway, then tap Retry Shizuku.")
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
        set(State.STOPPED, null, "takeover off")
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
            if (!Shizuku.pingBinder()) return set(State.SHIZUKU_NOT_RUNNING, null, "start Shizuku first")
            if (Shizuku.checkSelfPermission() == PackageManager.PERMISSION_GRANTED) bind()
            else {
                set(State.PERMISSION_REQUIRED, null, "Shizuku is running but this app is not allowed yet.")
                Shizuku.requestPermission(PERMISSION_REQUEST)
            }
        } catch (e: RuntimeException) {
            set(State.ERROR, null, "permission request failed: ${e.message}")
        }
    }

    @Synchronized
    private fun onBinder() {
        if (!started) return
        try {
            if (!Shizuku.pingBinder()) return set(State.SHIZUKU_NOT_RUNNING, null, "start Shizuku first")
            if (Shizuku.isPreV11() || Shizuku.getVersion() < 13) return set(State.ERROR, null, "Shizuku v13+ required")
            if (Shizuku.checkSelfPermission() == PackageManager.PERMISSION_GRANTED) bind()
            else set(State.PERMISSION_REQUIRED, null, "Shizuku is running but this app is not allowed. Tap Grant Shizuku.")
        } catch (e: RuntimeException) {
            set(State.ERROR, null, "Shizuku check failed: ${e.message}")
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
        val bound = connection
        connection = null
        if (bound != null) {
            runCatching { Shizuku.unbindUserService(args, bound, false) }
                .onFailure { log("shizuku: retry unbind failed: ${it.message}") }
            runCatching { Shizuku.unbindUserService(args, bound, true) }
                .onFailure { log("shizuku: retry helper removal failed: ${it.message}") }
        }
        generation++
        state = State.SHIZUKU_NOT_RUNNING
        service = null
        onBinder()
    }

    private fun bind() {
        if (!started || state == State.BINDING) return
        if (state == State.CONNECTED && service?.asBinder()?.pingBinder() == true) return
        cancelBindTimeout()
        val epoch = ++generation
        set(State.BINDING, null, "binding UserService")
        try {
            val bound = connection(epoch)
            connection = bound
            Shizuku.bindUserService(args, bound)
            val timeout = Runnable {
                synchronized(this) {
                    if (!started || generation != epoch || state != State.BINDING) return@synchronized
                    val pending = connection
                    connection = null
                    if (pending != null) {
                        runCatching { Shizuku.unbindUserService(args, pending, true) }
                            .onFailure { log("shizuku: timeout unbind failed: ${it.message}") }
                    }
                    set(State.ERROR, null, "UserService bind timed out. Shizuku is running, but the helper never connected. Tap Retry Shizuku. On Infinix, open Shizuku and allow Agent Line Gateway.")
                }
            }
            bindTimeout = timeout
            main.postDelayed(timeout, BIND_TIMEOUT_MS)
        } catch (e: RuntimeException) {
            cancelBindTimeout()
            set(State.ERROR, null, "bindUserService failed: ${e.message}. Tap Retry Shizuku.")
        }
    }

    private fun cancelBindTimeout() {
        bindTimeout?.let { main.removeCallbacks(it) }
        bindTimeout = null
    }

    private fun set(s: State, svc: IPrivilegedService?, why: String) {
        state = s
        service = svc
        detail = why
        log("shizuku: $s ($why)")
        listeners.forEach { it.onChanged(s, svc) }
    }

    companion object {
        private const val PERMISSION_REQUEST = 4101
        /** Shizuku 13.6 on Transsion can accept bindUserService and never call back. */
        internal const val BIND_TIMEOUT_MS = 12_000L
    }
}
