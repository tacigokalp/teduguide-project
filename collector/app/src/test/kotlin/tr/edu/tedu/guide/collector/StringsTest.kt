package tr.edu.tedu.guide.collector

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class StringsTest {
    private val placeholder = Regex("%(\\d+\\$)?[sd]")

    private fun kinds(text: String) = placeholder.findAll(text).map { it.value.last() }.sorted().toList()

    /** The placeholders in the order the Turkish text uses them (that is the order of the arguments). */
    private fun inOrder(text: String) = placeholder.findAll(text).map { it.value.last() }.toList()

    @Test
    fun everyTextExistsInBothLanguages() {
        for (m in Msg.entries) {
            assertTrue("${m.name} Turkish", m.tr.isNotBlank())
            assertTrue("${m.name} English", m.en.isNotBlank())
            assertNotEquals("${m.name} is not translated", m.tr, m.en)
        }
    }

    @Test
    fun bothLanguagesTakeTheSameNumbersAndWords() {
        for (m in Msg.entries) assertEquals("${m.name} placeholders", kinds(m.tr), kinds(m.en))
    }

    @Test
    fun englishHasNoTurkishLetters() {
        val turkish = Regex("[çğıöşüÇĞİÖŞÜ]")
        for (m in Msg.entries) assertFalse("${m.name}: ${m.en}", turkish.containsMatchIn(m.en))
    }

    @Test
    fun everyTextCanBeFilledInInBothLanguages() {
        val samples = mapOf(
            's'.toString() to "D0-C1", 'd'.toString() to 10,
        )
        for (lang in Lang.entries) for (m in Msg.entries) {
            val args = inOrder(m.tr).map { samples.getValue(it.toString()) }.toTypedArray()
            val out = Strings.of(lang, m, *args)
            assertFalse("${m.name} $lang left a placeholder: $out", out.contains('%'))
        }
    }

    @Test
    fun theNotSavedTextKeepsTheRightNumbersInBothLanguages() {
        // arguments: wanted, got. Turkish names the two numbers in this order, English reverses them.
        assertTrue(Strings.of(Lang.TR, Msg.NOT_SAVED, 10, 4).contains("10 yeni ölçümden sadece 4"))
        assertTrue(Strings.of(Lang.EN, Msg.NOT_SAVED, 10, 4).contains("only 4 of 10"))
    }

    @Test
    fun theStartLanguageFollowsThePhone() {
        assertEquals(Lang.TR, Strings.defaultFor("tr"))
        assertEquals(Lang.TR, Strings.defaultFor("TR"))
        assertEquals(Lang.EN, Strings.defaultFor("en"))
        assertEquals(Lang.EN, Strings.defaultFor("de"))
        assertEquals(Lang.EN, Strings.defaultFor(""))
    }
}
