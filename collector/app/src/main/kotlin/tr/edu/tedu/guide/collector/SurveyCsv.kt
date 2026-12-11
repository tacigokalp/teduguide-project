package tr.edu.tedu.guide.collector

import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.TimeZone

/**
 * The CSV of the WiFi survey (backlog C-05). Pure functions, no Android classes, so the
 * unit tests run on a laptop. The columns are the ones of data/fingerprints/README.md and
 * backend/app/positioning/synthetic.py; change them in all three places or in none.
 *
 * One row = one access point heard in one scan. x and y are left EMPTY on purpose: the
 * point label is a node of the navigation graph (e.g. "D0-C1"), and
 * tools/check_survey.py adds the coordinates from the seed, so nobody types them in the field.
 */
object SurveyCsv {
    const val HEADER = "point_label,floor,x,y,ts,device,bssid,ssid,rssi,freq"

    /** Same shape as the seed's node and location codes: letters, digits, dash, dot, underscore. */
    private val LABEL = Regex("[A-Za-z0-9._-]{1,32}")

    fun isValidLabel(label: String): Boolean = LABEL.matches(label)

    /** CSV field: quote it when it holds a comma, a quote or a line break. */
    fun escape(value: String): String =
        if (value.any { it == ',' || it == '"' || it == '\n' || it == '\r' }) {
            "\"" + value.replace("\"", "\"\"") + "\""
        } else {
            value
        }

    /** BSSID as upper case with colons, like the synthetic file ("02:53:59:4E:00:00"). */
    fun normalizeBssid(bssid: String): String = bssid.trim().uppercase(Locale.ROOT)

    /** "Google Pixel 7" style name; commas and line breaks removed. */
    fun deviceName(manufacturer: String, model: String): String {
        val name = if (model.startsWith(manufacturer, ignoreCase = true)) model else "$manufacturer $model"
        return name.replace(Regex("[,\\r\\n]"), " ").trim().ifEmpty { "unknown-device" }
    }

    /** UTC time like "2026-12-01T09:00:00Z". */
    fun isoUtc(millis: Long): String {
        val format = SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss'Z'", Locale.ROOT)
        format.timeZone = TimeZone.getTimeZone("UTC")
        return format.format(Date(millis))
    }

    /** One CSV line (no line break). [ssid] is blank unless the user asked to keep names. */
    fun line(
        label: String,
        floor: Int,
        timeMillis: Long,
        device: String,
        bssid: String,
        ssid: String,
        rssi: Int,
        freq: Int,
    ): String = listOf(
        escape(label), floor.toString(), "", "", isoUtc(timeMillis), escape(device),
        normalizeBssid(bssid), escape(ssid), rssi.toString(), freq.toString(),
    ).joinToString(",")

    /**
     * Android caches scan results: asking again can return the SAME list. Every
     * ScanResult has a timestamp (microseconds since boot); a scan is NEW only when its
     * newest timestamp is larger than that of the previous one. Without this check ten
     * "scans" could be one scan copied ten times.
     */
    fun isFresh(previousNewest: Long, timestamps: List<Long>): Boolean =
        timestamps.isNotEmpty() && timestamps.max() > previousNewest

    /** How many scans, points and rows a survey file holds (the header is not counted). */
    data class Stats(val rows: Int, val points: Int, val scans: Int)

    fun stats(lines: List<String>): Stats {
        val rows = lines.filter { it.isNotBlank() && it != HEADER }
        val points = rows.map { it.substringBefore(',') }.toSet()
        val scans = rows.map { it.substringBefore(',') + "|" + field(it, 4) }.toSet()
        return Stats(rows.size, points.size, scans.size)
    }

    /** How many scans of this label are already in the file (a scan = one timestamp). */
    fun scansOf(lines: List<String>, label: String): Int =
        lines.filter { it != HEADER && it.substringBefore(',') == label }
            .map { field(it, 4) }
            .toSet()
            .size

    /** The n-th field of a line written by [line] (fields before ssid never hold a comma). */
    private fun field(line: String, index: Int): String = line.split(',').getOrElse(index) { "" }
}
