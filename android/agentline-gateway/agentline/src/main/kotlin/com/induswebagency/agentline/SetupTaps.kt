package com.induswebagency.agentline

/** Brands whose background and autostart screens were checked for a fresh gateway phone. */
enum class PhoneBrand { TRANSSION, XIAOMI, OPPO, SAMSUNG, STOCK }

data class ManualTap(val id: String, val title: String, val detail: String)

object SetupTaps {
    fun brand(manufacturer: String, brand: String): PhoneBrand {
        val text = "${manufacturer.trim()} ${brand.trim()}".lowercase()
        return when {
            listOf("infinix", "tecno", "itel", "transsion").any { it in text } -> PhoneBrand.TRANSSION
            listOf("xiaomi", "redmi", "poco").any { it in text } -> PhoneBrand.XIAOMI
            listOf("oppo", "realme", "oneplus", "oplus").any { it in text } -> PhoneBrand.OPPO
            "samsung" in text -> PhoneBrand.SAMSUNG
            else -> PhoneBrand.STOCK
        }
    }

    /**
     * What a person still has to tap on a fresh phone. Everything else (runtime grants, Doze
     * whitelist, capture delegation) runs from the on-device shell once Shizuku is connected.
     * No computer and no USB cable are required.
     */
    fun manualTaps(brand: PhoneBrand): List<ManualTap> {
        val common = listOf(
            ManualTap(
                "default-dialer",
                "Default phone app",
                "Tap Agent Line Gateway on the system dialog. Android does not let an app take the dialer role silently.",
            ),
            ManualTap(
                "notifications",
                "Notifications",
                "Allow notifications so the gateway status stays visible. Android 13 and later ask once.",
            ),
            ManualTap(
                "wireless-debugging",
                "Wireless debugging pairing",
                "Developer options, Wireless debugging, Pair device with pairing code. In Shizuku, enter the 6-digit code and the pairing port shown on that screen. This replaces the PC and the USB cable. The code is shown by Android and cannot be read by an app.",
            ),
            ManualTap(
                "shizuku-boot",
                "Shizuku start on boot",
                "In Shizuku, turn on Start on boot once. After that the privileged helper comes back without another pairing, as long as Wireless debugging stays on.",
            ),
        )
        val brandTap = when (brand) {
            PhoneBrand.TRANSSION -> ManualTap(
                "autostart-transsion",
                "Transsion autostart",
                "Phone Master (Infinix, Tecno, or itel), Auto-start, allow Agent Line Gateway. Also lock the app in the recent-apps list if the phone still stops it.",
            )
            PhoneBrand.XIAOMI -> ManualTap(
                "autostart-xiaomi",
                "Xiaomi autostart",
                "Security, Autostart, allow Agent Line Gateway. In Battery saver, set No restrictions. This covers Xiaomi, Redmi, and POCO.",
            )
            PhoneBrand.OPPO -> ManualTap(
                "autostart-oppo",
                "Oppo autostart",
                "Settings, Apps, Auto-launch, allow Agent Line Gateway. Set the battery policy to Don't optimize. This covers Oppo ColorOS, Realme, and OnePlus.",
            )
            PhoneBrand.SAMSUNG -> ManualTap(
                "battery-samsung",
                "Samsung battery",
                "Settings, Battery, Background usage limits, Never sleeping apps, add Agent Line Gateway. One UI has no separate autostart list.",
            )
            PhoneBrand.STOCK -> ManualTap(
                "battery-stock",
                "Battery unrestricted",
                "Allow the system battery exemption. Pixel and other near-stock builds have no extra autostart list.",
            )
        }
        return common + brandTap
    }
}

object CaptureCommands {
    private val PACKAGE = Regex("^[a-zA-Z][a-zA-Z0-9_]*(\\.[a-zA-Z][a-zA-Z0-9_]*)+$")

    /** Component started with `am instrument` so the app process holds the shell capture grants. */
    const val INSTRUMENTATION = "io.github.sparkcyf.voicesipagent.app.CaptureDelegationInstrumentation"

    fun isPackageName(name: String): Boolean = PACKAGE.matches(name)

    /**
     * Shell script run as uid 2000. The package name is validated so it cannot change the command.
     * `am instrument` is backgrounded; it restarts the app process and keeps the delegation alive.
     */
    fun delegationScript(packageName: String): String {
        require(isPackageName(packageName)) { "package name" }
        val component = "$packageName/$INSTRUMENTATION"
        return "setsid nohup am instrument -w $component >/dev/null 2>&1 </dev/null &"
    }
}
