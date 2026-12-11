package tr.edu.tedu.guide.collector

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class SurveyCsvTest {
    @Test
    fun headerHasTheAgreedColumns() {
        assertEquals("point_label,floor,x,y,ts,device,bssid,ssid,rssi,freq", SurveyCsv.HEADER)
    }

    @Test
    fun aLineHasTenFieldsAndEmptyCoordinates() {
        val line = SurveyCsv.line("D0-C1", 0, 1_764_579_600_000, "Google Pixel 7", "aa:bb:cc:dd:ee:ff", "", -62, 2437)
        assertEquals("D0-C1,0,,,2025-12-01T09:00:00Z,Google Pixel 7,AA:BB:CC:DD:EE:FF,,-62,2437", line)
        assertEquals(SurveyCsv.HEADER.split(',').size, line.split(',').size)
    }

    @Test
    fun negativeFloorAndTimeAreWrittenAsUtc() {
        val line = SurveyCsv.line("A-B013", -1, 0L, "x", "00:00:00:00:00:01", "", -90, 5180)
        assertTrue(line.startsWith("A-B013,-1,,,1970-01-01T00:00:00Z,"))
    }

    @Test
    fun commasAndQuotesInNamesDoNotBreakTheRow() {
        val line = SurveyCsv.line("P1", 2, 0L, "x", "00:00:00:00:00:01", "Ali's \"home\", 5G", -50, 2412)
        assertEquals(10, parse(line).size)
        assertEquals("Ali's \"home\", 5G", parse(line)[7])
    }

    @Test
    fun deviceNameHasNoCommasAndNoDoubleManufacturer() {
        assertEquals("samsung SM-A52", SurveyCsv.deviceName("samsung", "SM-A52"))
        assertEquals("Google Pixel 7", SurveyCsv.deviceName("Google", "Pixel 7"))
        assertEquals("Xiaomi Redmi 9", SurveyCsv.deviceName("Xiaomi", "Xiaomi Redmi 9"))
        assertFalse(SurveyCsv.deviceName("a,b", "c\nd").contains(','))
        assertEquals("unknown-device", SurveyCsv.deviceName("", ""))
    }

    @Test
    fun labelRules() {
        for (ok in listOf("D0-C1", "D232", "A-B013", "p_1.2")) assertTrue(ok, SurveyCsv.isValidLabel(ok))
        for (bad in listOf("", " ", "D0 C1", "D0,C1", "a".repeat(33), "D0-C1\n", "Ç1")) {
            assertFalse(bad, SurveyCsv.isValidLabel(bad))
        }
    }

    @Test
    fun aCachedResultIsNotAFreshScan() {
        assertFalse(SurveyCsv.isFresh(100, emptyList()))
        assertFalse(SurveyCsv.isFresh(100, listOf(90, 100)))  // same as before
        assertTrue(SurveyCsv.isFresh(100, listOf(90, 101)))   // one newer result is enough
        assertTrue(SurveyCsv.isFresh(-1, listOf(5)))          // nothing cached before
    }

    @Test
    fun statsCountPointsScansAndRows() {
        val lines = listOf(
            SurveyCsv.HEADER,
            SurveyCsv.line("P1", 0, 1000, "d", "00:00:00:00:00:01", "", -50, 2412),
            SurveyCsv.line("P1", 0, 1000, "d", "00:00:00:00:00:02", "", -60, 2412),
            SurveyCsv.line("P1", 0, 2000, "d", "00:00:00:00:00:01", "", -51, 2412),
            SurveyCsv.line("P2", 0, 3000, "d", "00:00:00:00:00:01", "", -70, 2412),
            "",
        )
        val s = SurveyCsv.stats(lines)
        assertEquals(4, s.rows)
        assertEquals(2, s.points)
        assertEquals(3, s.scans)
    }

    @Test
    fun scansOfCountsOnlyThatLabelAndOnlyOncePerScan() {
        val lines = listOf(
            SurveyCsv.HEADER,
            SurveyCsv.line("P1", 0, 1000, "d", "00:00:00:00:00:01", "", -50, 2412),
            SurveyCsv.line("P1", 0, 1000, "d", "00:00:00:00:00:02", "", -60, 2412), // same scan, 2nd access point
            SurveyCsv.line("P1", 0, 2000, "d", "00:00:00:00:00:01", "", -51, 2412),
            SurveyCsv.line("P1B", 0, 3000, "d", "00:00:00:00:00:01", "", -70, 2412), // other label, similar name
            "",
        )
        assertEquals(2, SurveyCsv.scansOf(lines, "P1"))
        assertEquals(1, SurveyCsv.scansOf(lines, "P1B"))
        assertEquals(0, SurveyCsv.scansOf(lines, "P2"))
        assertEquals(0, SurveyCsv.scansOf(emptyList(), "P1"))
        assertEquals(0, SurveyCsv.scansOf(listOf(SurveyCsv.HEADER), "P1"))
    }

    /** A small CSV reader for the tests: understands quotes. */
    private fun parse(line: String): List<String> {
        val out = ArrayList<String>()
        val cur = StringBuilder()
        var quoted = false
        var i = 0
        while (i < line.length) {
            val c = line[i]
            when {
                quoted && c == '"' && i + 1 < line.length && line[i + 1] == '"' -> { cur.append('"'); i++ }
                c == '"' -> quoted = !quoted
                c == ',' && !quoted -> { out += cur.toString(); cur.clear() }
                else -> cur.append(c)
            }
            i++
        }
        out += cur.toString()
        return out
    }
}
