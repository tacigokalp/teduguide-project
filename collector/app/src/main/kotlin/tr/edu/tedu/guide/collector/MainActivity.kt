package tr.edu.tedu.guide.collector

import android.Manifest
import android.app.Activity
import android.app.AlertDialog
import android.content.ContentValues
import android.content.Context
import android.content.pm.PackageManager
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.location.LocationManager
import android.os.Build
import android.os.Bundle
import android.provider.MediaStore
import android.text.InputType
import android.view.Gravity
import android.view.View
import android.view.WindowManager
import android.widget.Button
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.ProgressBar
import android.widget.ScrollView
import android.widget.TextView
import java.io.File
import java.io.RandomAccessFile
import java.util.concurrent.Executors

/**
 * The whole app: type the point label, pick the floor, press MEASURE. Ten fresh WiFi scans are
 * written to survey.csv (only when all ten worked). "Save file" copies the file to the
 * phone's Downloads folder. SSIDs are never saved. No network, no account: the data stays on
 * the phone. Texts are in Strings.kt (Turkish and English, button TR | EN).
 */
class MainActivity : Activity() {
    private lateinit var scanner: WifiScanner
    private lateinit var titleView: TextView
    private lateinit var labelHeader: TextView
    private lateinit var floorHeader: TextView
    private lateinit var labelInput: EditText
    private lateinit var floorView: TextView
    private lateinit var scanButton: Button
    private lateinit var undoButton: Button
    private lateinit var exportButton: Button
    private lateinit var minusButton: Button
    private lateinit var plusButton: Button
    private lateinit var trButton: Button
    private lateinit var enButton: Button
    private lateinit var noteView: TextView
    private lateinit var progress: ProgressBar
    private lateinit var messageView: TextView
    private lateinit var statsView: TextView

    private val worker = Executors.newSingleThreadExecutor()
    @Volatile private var scanning = false
    private var floor = 0
    private var lang = Lang.EN
    private val file: File get() = File(filesDir, FILE_NAME)
    private val prefs get() = getSharedPreferences("collector", Context.MODE_PRIVATE)

    private fun s(msg: Msg, vararg args: Any) = Strings.of(lang, msg, *args)

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        scanner = WifiScanner(this)
        floor = prefs.getInt("floorNo", 0)
        val saved = prefs.getString("lang", null)
        lang = Lang.entries.firstOrNull { it.name == saved }
            ?: Strings.defaultFor(resources.configuration.locales[0].language)
        setContentView(buildScreen())
        labelInput.setText(prefs.getString("label", ""))
        applyTexts()
        say(s(Msg.HELLO), Tone.INFO)
        if (!hasPermissions()) requestPermissions(neededPermissions(), PERMISSION_REQUEST)
    }

    override fun onDestroy() {
        worker.shutdownNow()
        super.onDestroy()
    }

    // ------------------------------------------------------------------ screen
    private enum class Tone(val background: Int, val text: Int) {
        INFO(0xFFE8EEF7.toInt(), 0xFF1F2A44.toInt()),
        GOOD(0xFFD9F2DD.toInt(), 0xFF0B4F1E.toInt()),
        BAD(0xFFFADBD8.toInt(), 0xFF7A1A12.toInt()),
    }

    private fun box(color: Int, radiusDp: Int = 14) = GradientDrawable().apply {
        setColor(color)
        cornerRadius = dp(radiusDp).toFloat()
    }

    private fun buildScreen(): View {
        val column = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(20), dp(28), dp(20), dp(20))
        }
        fun text(size: Float, bold: Boolean = false, color: Int = 0xFF222222.toInt()) =
            TextView(this).apply {
                textSize = size
                setTextColor(color)
                if (bold) setTypeface(typeface, Typeface.BOLD)
            }
        fun bigButton(color: Int, textColor: Int, onClick: () -> Unit) = Button(this).apply {
            isAllCaps = false
            setTextColor(textColor)
            background = box(color)
            setOnClickListener { onClick() }
        }
        val grey = 0xFFE3E3E8.toInt()
        val ink = 0xFF222222.toInt()

        // title and the TR | EN switch
        val head = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
        }
        titleView = text(26f, bold = true)
        trButton = bigButton(grey, ink) { setLanguage(Lang.TR) }.apply { text = "TR"; minWidth = 0; minimumWidth = 0 }
        enButton = bigButton(grey, ink) { setLanguage(Lang.EN) }.apply { text = "EN"; minWidth = 0; minimumWidth = 0 }
        head.addView(titleView, LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f))
        head.addView(trButton, LinearLayout.LayoutParams(dp(52), dp(44)).apply { rightMargin = dp(4) })
        head.addView(enButton, LinearLayout.LayoutParams(dp(52), dp(44)))
        column.addView(head)

        labelHeader = text(16f, bold = true).apply { setPadding(0, dp(24), 0, dp(4)) }
        column.addView(labelHeader)
        labelInput = EditText(this).apply {
            textSize = 24f
            inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS or
                InputType.TYPE_TEXT_FLAG_CAP_CHARACTERS
            setSingleLine()
        }
        column.addView(labelInput)

        floorHeader = text(16f, bold = true).apply { setPadding(0, dp(20), 0, dp(4)) }
        column.addView(floorHeader)
        val floorRow = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
        }
        minusButton = bigButton(grey, ink) { changeFloor(-1) }.apply { text = "−" }
        plusButton = bigButton(grey, ink) { changeFloor(+1) }.apply { text = "+" }
        floorView = text(22f, bold = true).apply { gravity = Gravity.CENTER }
        floorRow.addView(minusButton, LinearLayout.LayoutParams(dp(64), dp(56)))
        floorRow.addView(floorView, LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f))
        floorRow.addView(plusButton, LinearLayout.LayoutParams(dp(64), dp(56)))
        column.addView(floorRow)

        scanButton = bigButton(0xFF1B7F3B.toInt(), 0xFFFFFFFF.toInt()) { startScan() }
        scanButton.textSize = 22f
        column.addView(
            scanButton,
            LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, dp(76)).apply { topMargin = dp(28) },
        )

        progress = ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal).apply {
            max = SCANS
            visibility = View.INVISIBLE
        }
        column.addView(
            progress,
            LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT)
                .apply { topMargin = dp(8) },
        )

        messageView = text(18f).apply { setPadding(dp(16), dp(14), dp(16), dp(14)) }
        column.addView(
            messageView,
            LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT)
                .apply { topMargin = dp(8) },
        )

        statsView = text(15f, color = 0xFF555555.toInt()).apply { setPadding(0, dp(28), 0, dp(8)) }
        column.addView(statsView)

        val small = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL }
        undoButton = bigButton(grey, ink) { undoLastPoint() }
        exportButton = bigButton(grey, ink) { exportToDownloads() }
        small.addView(undoButton, LinearLayout.LayoutParams(0, dp(52), 1f).apply { rightMargin = dp(6) })
        small.addView(exportButton, LinearLayout.LayoutParams(0, dp(52), 1f).apply { leftMargin = dp(6) })
        column.addView(small)
        noteView = text(13f, color = 0xFF777777.toInt()).apply { setPadding(0, dp(6), 0, 0) }
        column.addView(noteView)

        return ScrollView(this).apply { addView(column) }
    }

    private fun dp(value: Int) = (value * resources.displayMetrics.density).toInt()

    private fun say(message: String, tone: Tone = Tone.INFO) = runOnUiThread {
        messageView.text = message
        messageView.setTextColor(tone.text)
        messageView.background = box(tone.background)
    }

    /** Puts every fixed text on the screen in the chosen language. */
    private fun applyTexts() {
        titleView.text = s(Msg.TITLE)
        labelHeader.text = s(Msg.STEP_LABEL)
        floorHeader.text = s(Msg.STEP_FLOOR)
        labelInput.hint = s(Msg.HINT)
        scanButton.text = s(Msg.SCAN_BUTTON, SCANS)
        undoButton.text = s(Msg.UNDO)
        exportButton.text = s(Msg.EXPORT)
        noteView.text = s(Msg.EXPORT_NOTE)
        for ((button, mine) in listOf(trButton to Lang.TR, enButton to Lang.EN)) {
            val on = lang == mine
            button.background = box(if (on) 0xFF1F2A44.toInt() else 0xFFE3E3E8.toInt())
            button.setTextColor(if (on) 0xFFFFFFFF.toInt() else 0xFF222222.toInt())
        }
        showFloor()
        showStats()
    }

    private fun setLanguage(newLang: Lang) {
        if (scanning || newLang == lang) return
        lang = newLang
        prefs.edit().putString("lang", newLang.name).apply()
        applyTexts()
        say(s(Msg.HELLO), Tone.INFO)
    }

    private fun showFloor() {
        floorView.text = when (floor) {
            0 -> s(Msg.FLOOR_GROUND)
            -1 -> s(Msg.FLOOR_BASEMENT)
            else -> s(Msg.FLOOR_N, floor)
        }
    }

    private fun changeFloor(delta: Int) {
        if (scanning) return
        floor = (floor + delta).coerceIn(-3, 12)
        prefs.edit().putInt("floorNo", floor).apply()
        showFloor()
    }

    private fun showStats() {
        val lines = if (file.exists()) file.readLines() else emptyList()
        val st = SurveyCsv.stats(lines)
        statsView.text = s(Msg.STATS, st.points, st.scans)
    }

    private fun setBusy(busy: Boolean) = runOnUiThread {
        for (b in listOf(scanButton, undoButton, exportButton, minusButton, plusButton, trButton, enButton)) {
            b.isEnabled = !busy
        }
        labelInput.isEnabled = !busy
        progress.visibility = if (busy) View.VISIBLE else View.INVISIBLE
        if (busy) progress.progress = 0
    }

    // ------------------------------------------------------------------ scanning
    private fun neededPermissions(): Array<String> =
        if (Build.VERSION.SDK_INT >= 33) {
            arrayOf(
                Manifest.permission.ACCESS_FINE_LOCATION,
                Manifest.permission.ACCESS_COARSE_LOCATION,
                Manifest.permission.NEARBY_WIFI_DEVICES,
            )
        } else {
            arrayOf(Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION)
        }

    /** Android 12+ asks for fine and coarse together, but only FINE ("Kesin") lets us read the list. */
    private fun hasPermissions() = neededPermissions()
        .filter { it != Manifest.permission.ACCESS_COARSE_LOCATION }
        .all { checkSelfPermission(it) == PackageManager.PERMISSION_GRANTED }

    private fun locationIsOn(): Boolean =
        (getSystemService(Context.LOCATION_SERVICE) as LocationManager).isLocationEnabled

    private fun startScan() {
        if (scanning) return
        val label = labelInput.text.toString().trim().uppercase()
        when {
            !SurveyCsv.isValidLabel(label) ->
                return say(s(Msg.ERR_LABEL), Tone.BAD)
            !hasPermissions() -> {
                requestPermissions(neededPermissions(), PERMISSION_REQUEST)
                return say(s(Msg.ERR_PERMISSION), Tone.BAD)
            }
            !scanner.isWifiOn -> return say(s(Msg.ERR_WIFI_OFF), Tone.BAD)
            !locationIsOn() -> return say(s(Msg.ERR_LOCATION_OFF), Tone.BAD)
        }
        labelInput.setText(label)
        prefs.edit().putString("label", label).apply()
        scanning = true
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON) // a dark screen stops WiFi scans
        setBusy(true)
        val floorNow = floor
        worker.execute {
            try {
                runScans(label, floorNow)
            } catch (e: SecurityException) {
                say(s(Msg.ERR_READ, e.message ?: ""), Tone.BAD)
            } finally {
                scanning = false
                runOnUiThread { window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON) }
                setBusy(false)
                runOnUiThread { showStats() }
            }
        }
    }

    /** Takes [SCANS] fresh scans and appends them to the file, or saves nothing. */
    private fun runScans(label: String, floor: Int) {
        val device = SurveyCsv.deviceName(Build.MANUFACTURER, Build.MODEL)
        val rows = ArrayList<String>()
        var previousNewest = scanner.cached().maxOfOrNull { it.timestamp } ?: -1L
        var lastTime = 0L
        var fresh = 0
        var attempts = 0
        say(s(Msg.MEASURING), Tone.INFO)
        while (fresh < SCANS && attempts < MAX_ATTEMPTS) {
            attempts++
            val results = scanner.scanOnce()
            val stamps = results?.map { it.timestamp }.orEmpty()
            if (results == null || !SurveyCsv.isFresh(previousNewest, stamps)) {
                say(s(Msg.NO_NEW, attempts, MAX_ATTEMPTS), Tone.INFO)
                Thread.sleep(RETRY_PAUSE_MS)
                continue
            }
            previousNewest = stamps.max()
            fresh++
            runOnUiThread { progress.progress = fresh }
            say(s(Msg.MEASURING_N, fresh, SCANS), Tone.INFO)
            // Rows of one scan share one time; two scans never share it (the checker counts by it).
            lastTime = maxOf(System.currentTimeMillis(), lastTime + 1000)
            for (r in results) {
                val bssid: String = r.BSSID ?: continue
                rows += SurveyCsv.line(label, floor, lastTime, device, bssid, "", r.level, r.frequency)
            }
        }
        if (fresh < SCANS) {
            say(s(Msg.NOT_SAVED, SCANS, fresh), Tone.BAD)
            return
        }
        val before = SurveyCsv.scansOf(if (file.exists()) file.readLines() else emptyList(), label)
        append(rows)
        val heard = rows.map { it.split(',')[6] }.toSet().size
        val note = if (before > 0) "\n" + s(Msg.SAVED_AGAIN, label, before + SCANS) else ""
        say(s(Msg.SAVED, label, SCANS, heard) + note, Tone.GOOD)
    }

    // ------------------------------------------------------------------ file
    @Synchronized
    private fun append(rows: List<String>) {
        val isNew = !file.exists() || file.length() == 0L
        prefs.edit()
            .putLong("undoOffset", if (isNew) 0L else file.length())
            .putString("undoLabel", rows.first().substringBefore(','))
            .apply()
        file.appendText(
            (if (isNew) SurveyCsv.HEADER + "\n" else "") + rows.joinToString("\n", postfix = "\n"),
        )
    }

    /** Asks first ("are you sure?"), then removes the rows of the last saved point. */
    private fun undoLastPoint() {
        if (!canUndo()) return say(s(Msg.NOTHING_TO_DELETE), Tone.BAD)
        val name = prefs.getString("undoLabel", null)
        val text = if (name == null) s(Msg.SURE_LAST, SCANS) else s(Msg.SURE_NAMED, name, SCANS)
        AlertDialog.Builder(this)
            .setTitle(s(Msg.SURE))
            .setMessage(text)
            .setPositiveButton(s(Msg.DELETE)) { _, _ -> deleteLastPoint() }
            .setNegativeButton(s(Msg.CANCEL), null)
            .show()
    }

    @Synchronized
    private fun canUndo(): Boolean {
        val offset = prefs.getLong("undoOffset", -1L)
        return offset >= 0 && file.exists() && offset <= file.length()
    }

    @Synchronized
    private fun deleteLastPoint() {
        if (!canUndo()) return say(s(Msg.NOTHING_TO_DELETE), Tone.BAD)
        val offset = prefs.getLong("undoOffset", -1L)
        RandomAccessFile(file, "rw").use { it.setLength(offset) }
        prefs.edit().putLong("undoOffset", -1L).remove("undoLabel").apply()
        say(s(Msg.DELETED), Tone.INFO)
        showStats()
    }

    private fun exportToDownloads() {
        if (!file.exists() || file.length() == 0L) return say(s(Msg.NOTHING_TO_SAVE), Tone.BAD)
        val name = "tedu_survey_${SurveyCsv.isoUtc(System.currentTimeMillis()).replace(":", "")}.csv"
        val values = ContentValues().apply {
            put(MediaStore.Downloads.DISPLAY_NAME, name)
            put(MediaStore.Downloads.MIME_TYPE, "text/csv")
            put(MediaStore.Downloads.RELATIVE_PATH, "Download")
        }
        val uri = contentResolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values)
            ?: return say(s(Msg.EXPORT_FAILED), Tone.BAD)
        contentResolver.openOutputStream(uri)?.use { out -> file.inputStream().use { it.copyTo(out) } }
        say(s(Msg.EXPORTED, name), Tone.GOOD)
    }

    companion object {
        const val SCANS = 10
        const val MAX_ATTEMPTS = 25
        const val RETRY_PAUSE_MS = 3000L
        const val FILE_NAME = "survey.csv"
        const val PERMISSION_REQUEST = 1
    }
}
