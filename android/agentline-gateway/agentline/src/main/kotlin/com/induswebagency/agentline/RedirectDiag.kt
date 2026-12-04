package com.induswebagency.agentline

/** Splits the helper's `name[...]` diagnostic prefix into short log lines. */
object RedirectDiag {
    private const val CHUNK = 170
    private val section = Regex("""([a-z0-9]+)\[([^\]]*)]""")

    /**
     * Sections before ` method=` in an audio stats string, each as `name: body`, split so no line
     * exceeds [CHUNK] characters of body. Health reports keep only 240 characters per log line.
     */
    fun lines(stats: String): List<Pair<String, String>> {
        val head = stats.substringBefore("method=")
        if (head.isBlank()) return emptyList()
        val out = ArrayList<Pair<String, String>>()
        for (m in section.findAll(head)) {
            val body = m.groupValues[2]
            if (body.length <= CHUNK) {
                out += m.groupValues[1] to body
            } else {
                body.chunked(CHUNK).forEachIndexed { i, part -> out += "${m.groupValues[1]}${i + 1}" to part }
            }
        }
        return out
    }
}
