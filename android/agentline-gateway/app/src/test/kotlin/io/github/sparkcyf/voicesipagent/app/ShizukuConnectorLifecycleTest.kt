package io.github.sparkcyf.voicesipagent.app

import android.content.ComponentName
import android.content.Context
import android.content.ServiceConnection
import android.content.pm.PackageInfo
import android.content.pm.PackageManager
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import io.github.sparkcyf.voicesipagent.privileged.IPrivilegedService
import io.github.sparkcyf.voicesipagent.privileged.ShizukuConnector
import org.junit.Assert.*
import org.junit.Test
import org.mockito.Mockito.*
import rikka.shizuku.Shizuku

class ShizukuConnectorLifecycleTest {
    @Test fun helperDisconnectRebindsAfterTheSdkFinishesItsCallback() = Fixture().use { f ->
        f.connect(0)
        f.disconnect(0)
        assertEquals(ShizukuConnector.State.ERROR, f.connector.state)
        assertEquals(1, f.connections.size)
        f.drain()
        assertEquals(2, f.connections.size)
        f.connect(1)
        assertEquals(ShizukuConnector.State.CONNECTED, f.connector.state)
    }

    @Test fun serverRestartAndLateOldConnectionCallbacksDoNotBlockOrReplaceTheNewBinding() = Fixture().use { f ->
        f.connect(0)
        f.serverUp = false
        f.died.onBinderDead()
        f.disconnect(0)
        f.serverUp = true
        f.received.onBinderReceived()
        f.disconnect(0)
        f.drain()
        assertEquals(2, f.connections.size)
        f.connect(1)
        f.connect(0, -1)
        assertEquals(ShizukuConnector.State.CONNECTED, f.connector.state)
    }

    @Test fun bindTimeoutLeavesARetryableErrorInsteadOfStayingOnBinding() = Fixture().use { f ->
        assertEquals(ShizukuConnector.State.BINDING, f.connector.state)
        assertEquals(1, f.delayed.size)
        f.fireDelayed()
        assertEquals(ShizukuConnector.State.ERROR, f.connector.state)
        assertEquals(ShizukuConnector.STEP_USERSERVICE_START, f.connector.failureStep)
        assertTrue(f.connector.detail, f.connector.detail.contains("timed out"))
        assertTrue(f.connector.detail.contains("UserService start"))
        f.connector.retry()
        assertEquals(ShizukuConnector.State.BINDING, f.connector.state)
        assertEquals(2, f.connections.size)
    }

    @Test fun deniedPermissionAndADeadBinderAreNamed() = Fixture().use { f ->
        f.serverPermission = PackageManager.PERMISSION_DENIED
        f.received.onBinderReceived()
        assertEquals(ShizukuConnector.State.PERMISSION_REQUIRED, f.connector.state)
        assertEquals(ShizukuConnector.STEP_NO_PERMISSION, f.connector.failureStep)
        assertTrue(f.connector.detail.contains("not allowed"))
        assertEquals(1, f.permissionRequests)
        f.serverPermission = PackageManager.PERMISSION_GRANTED
        f.connector.retry()
        f.connect(f.connections.lastIndex, binderAlive = false)
        assertEquals(ShizukuConnector.State.ERROR, f.connector.state)
        assertTrue(f.connector.detail.contains("binder is dead"))
        assertEquals(ShizukuConnector.STEP_USERSERVICE_START, f.connector.failureStep)
    }

    @Test fun timedOutBindRetriesWithALongerWaitAndThenStops() = Fixture().use { f ->
        assertEquals(20_000L, f.lastDelayMs)
        f.fireDelayed()
        assertEquals(ShizukuConnector.State.ERROR, f.connector.state)
        f.fireDelayed()
        assertEquals(ShizukuConnector.State.BINDING, f.connector.state)
        assertEquals(30_000L, f.lastDelayMs)
        f.fireDelayed()
        f.fireDelayed()
        assertEquals(ShizukuConnector.State.BINDING, f.connector.state)
        assertEquals(45_000L, f.lastDelayMs)
        f.fireDelayed()
        assertEquals(ShizukuConnector.State.ERROR, f.connector.state)
        assertEquals(ShizukuConnector.STEP_USERSERVICE_START, f.connector.failureStep)
        assertTrue(f.delayed.isEmpty())
    }

    @Test fun shizukuRestartAndHelperDeathAreNamedAndRebound() = Fixture().use { f ->
        f.connect(0)
        f.serverUp = false
        f.died.onBinderDead()
        assertEquals(ShizukuConnector.STEP_BINDER_NOT_RECEIVED, f.connector.failureStep)
        assertTrue(f.connector.detail.contains("binder not received"))
        f.serverUp = true
        f.received.onBinderReceived()
        assertEquals(ShizukuConnector.State.BINDING, f.connector.state)
        f.connect(f.connections.lastIndex)
        f.disconnect(f.connections.lastIndex)
        assertEquals(ShizukuConnector.STEP_USERSERVICE_EXIT, f.connector.failureStep)
        assertTrue(f.connector.detail.contains("UserService exit"))
        f.drain()
        f.connect(f.connections.lastIndex)
        assertEquals(ShizukuConnector.State.CONNECTED, f.connector.state)
        assertEquals("", f.connector.failureStep)
    }

    @Test fun stoppingBeforeDeferredRebindDoesNotRestartHelper() = Fixture().use { f ->
        f.connect(0)
        f.disconnect(0)
        f.connector.stop()
        f.drain()
        assertEquals(1, f.connections.size)
        assertEquals(ShizukuConnector.State.STOPPED, f.connector.state)
    }

    private class Fixture : AutoCloseable {
        private val scopes = mutableListOf<AutoCloseable>()
        private val posted = ArrayDeque<Runnable>()
        internal val delayed = ArrayDeque<Runnable>()
        val connections = mutableListOf<ServiceConnection>()
        var serverUp = true
        var serverPermission = PackageManager.PERMISSION_GRANTED
        var permissionRequests = 0
        var lastDelayMs = 0L
        lateinit var received: Shizuku.OnBinderReceivedListener
        lateinit var died: Shizuku.OnBinderDeadListener
        val connector: ShizukuConnector

        init {
            scopes += mockConstruction(ComponentName::class.java)
            scopes += mockStatic(Looper::class.java)
            scopes += mockConstruction(Handler::class.java) { handler, _ ->
                doAnswer { posted.addLast(it.getArgument(0)); true }.`when`(handler).post(any(Runnable::class.java))
                doAnswer {
                    delayed.addLast(it.getArgument(0))
                    lastDelayMs = it.getArgument(1)
                    true
                }.`when`(handler).postDelayed(any(Runnable::class.java), anyLong())
            }
            // Prevent Shizuku's static Binder instance from calling Android stub methods.
            scopes += mockConstruction(Class.forName("rikka.shizuku.Shizuku\$1"))
            val shizuku = mockStatic(Shizuku::class.java)
            scopes += shizuku
            shizuku.`when`<Boolean> { Shizuku.pingBinder() }.thenAnswer { serverUp }
            shizuku.`when`<Int> { Shizuku.getVersion() }.thenReturn(13)
            shizuku.`when`<Int> { Shizuku.checkSelfPermission() }.thenAnswer { serverPermission }
            shizuku.`when`<Unit> { Shizuku.requestPermission(anyInt()) }.thenAnswer {
                permissionRequests++
                null
            }
            shizuku.`when`<Unit> { Shizuku.addBinderReceivedListenerSticky(any()) }.thenAnswer {
                received = it.getArgument(0)
                received.onBinderReceived()
                null
            }
            shizuku.`when`<Unit> { Shizuku.addBinderDeadListener(any()) }.thenAnswer {
                died = it.getArgument(0)
                null
            }
            shizuku.`when`<Unit> { Shizuku.bindUserService(any(), any()) }.thenAnswer {
                connections += it.getArgument<ServiceConnection>(1)
                null
            }
            val context = mock(Context::class.java)
            val pm = mock(PackageManager::class.java)
            `when`(context.applicationContext).thenReturn(context)
            `when`(context.packageName).thenReturn("gateway")
            `when`(context.packageManager).thenReturn(pm)
            `when`(pm.getPackageInfo("gateway", 0)).thenReturn(PackageInfo())
            connector = ShizukuConnector(context) {}
            connector.start()
        }

        fun connect(index: Int, uid: Int = 2000, binderAlive: Boolean = true) {
            val service = mock(IPrivilegedService::class.java)
            val binder = mock(IBinder::class.java)
            `when`(service.uid).thenReturn(uid)
            `when`(service.asBinder()).thenReturn(binder)
            `when`(binder.pingBinder()).thenReturn(binderAlive)
            `when`(binder.queryLocalInterface(anyString())).thenReturn(service)
            connections[index].onServiceConnected(mock(ComponentName::class.java), binder)
        }
        fun disconnect(index: Int) = connections[index].onServiceDisconnected(mock(ComponentName::class.java))
        fun drain() { while (posted.isNotEmpty()) posted.removeFirst().run() }
        fun fireDelayed() { delayed.removeFirst().run() }
        override fun close() {
            connector.stop()
            scopes.asReversed().forEach { it.close() }
        }
    }
}
