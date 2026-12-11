package tr.edu.tedu.guide.collector

import java.util.Locale

enum class Lang { TR, EN }

/**
 * Every text of the app, Turkish and English side by side, so a teammate who does not read
 * Turkish can use it (button TR | EN at the top). `%s` and `%d` are filled in by [Strings.of].
 * StringsTest checks that both languages exist for every text and use the same placeholders.
 */
enum class Msg(val tr: String, val en: String) {
    TITLE("WiFi Ölçüm", "WiFi Survey"),
    STEP_LABEL("1  Nokta adı", "1  Point name"),
    HINT("örn. D0-C1", "e.g. D0-C1"),
    STEP_FLOOR("2  Kat", "2  Floor"),
    FLOOR_GROUND("0  (zemin)", "0  (ground)"),
    FLOOR_BASEMENT("-1  (bodrum)", "-1  (basement)"),
    FLOOR_N("%d. kat", "Floor %d"),
    SCAN_BUTTON("ÖLÇ  (%d tarama)", "MEASURE  (%d scans)"),
    STATS("Telefonda kayıtlı: %d nokta, %d tarama", "Saved on this phone: %d points, %d scans"),
    UNDO("Son noktayı sil", "Delete last point"),
    EXPORT("Dosyayı kaydet", "Save file"),
    EXPORT_NOTE(
        "\"Dosyayı kaydet\" = telefonun İndirilenler klasörüne CSV koyar.",
        "\"Save file\" puts a CSV file in the phone's Downloads folder.",
    ),
    HELLO("Nokta adını yaz, ÖLÇ'e bas.", "Type the point name, press MEASURE."),
    ERR_LABEL(
        "Önce nokta adını yaz. Harf, rakam ve - kullan. Örnek: D0-C1",
        "Type the point name first. Use letters, digits and -. Example: D0-C1",
    ),
    ERR_PERMISSION(
        "İzni ver (konum için \"Kesin\" seç), sonra tekrar ÖLÇ'e bas.",
        "Allow the permission (choose \"Precise\" for location), then press MEASURE again.",
    ),
    ERR_WIFI_OFF("WiFi kapalı. WiFi'yi aç, tekrar dene.", "WiFi is off. Turn WiFi on and try again."),
    ERR_LOCATION_OFF(
        "Konum kapalı. Ekranı yukarıdan çek, Konum'u aç. (Kapalıyken telefon WiFi listesini vermez.)",
        "Location is off. Pull the screen down and turn Location on. (Android gives no WiFi list without it.)",
    ),
    ERR_READ("WiFi listesini okuma izni yok: %s", "No permission to read the WiFi list: %s"),
    MEASURING("Ölçülüyor. Telefonu sabit tut.", "Measuring. Hold the phone still."),
    MEASURING_N("Ölçülüyor: %d / %d. Telefonu sabit tut.", "Measuring: %d / %d. Hold the phone still."),
    NO_NEW(
        "Telefon yeni sonuç vermedi, tekrar deniyorum (%d/%d). Hep böyle olursa: Geliştirici seçenekleri → " +
            "\"Kablosuz ağ taramasını sınırlandır\" → kapat.",
        "The phone gave no new result, trying again (%d/%d). If this keeps happening: Developer options → " +
            "\"Wi-Fi scan throttling\" → off.",
    ),
    NOT_SAVED(
        "Kaydedilmedi: %d yeni ölçümden sadece %d tanesi alınabildi. Ayarı kapatıp (Geliştirici seçenekleri → " +
            "Kablosuz ağ taramasını sınırlandır) tekrar dene.",
        "Not saved: only %2\$d of %1\$d fresh scans worked. Turn the setting off (Developer options → " +
            "Wi-Fi scan throttling) and try again.",
    ),
    SAVED(
        "✔ %s kaydedildi.\n%d ölçüm, %d WiFi cihazı bulundu.\nSıradaki noktaya geç.",
        "✔ %s saved.\n%d scans, %d WiFi devices found.\nGo to the next point.",
    ),
    SAVED_AGAIN(
        "ℹ %s daha önce de ölçülmüştü, şimdi toplam %d tarama var. Başka bir yerde ölçtüysen \"Son noktayı sil\"e bas.",
        "ℹ %s was measured before, now %d scans in total. If this was a different spot, press \"Delete last point\".",
    ),
    NOTHING_TO_DELETE("Silinecek bir şey yok.", "Nothing to delete."),
    SURE("Emin misin?", "Are you sure?"),
    SURE_NAMED(
        "%s noktası (%d ölçüm) silinecek. Bu geri alınamaz.",
        "Point %s (%d scans) will be deleted. This cannot be undone.",
    ),
    SURE_LAST("Son nokta (%d ölçüm) silinecek. Bu geri alınamaz.", "The last point (%d scans) will be deleted. This cannot be undone."),
    DELETE("Sil", "Delete"),
    CANCEL("Vazgeç", "Cancel"),
    DELETED("Son nokta silindi.", "Last point deleted."),
    NOTHING_TO_SAVE("Henüz kaydedilmiş bir şey yok.", "Nothing saved yet."),
    EXPORT_FAILED("İndirilenler klasörüne dosya oluşturulamadı.", "Could not create the file in Downloads."),
    EXPORTED(
        "✔ İndirilenler klasörüne kaydedildi:\n%s\nBilgisayara USB ile kopyala.",
        "✔ Saved to the Downloads folder:\n%s\nCopy it to the computer with USB.",
    ),
}

object Strings {
    fun of(lang: Lang, msg: Msg, vararg args: Any): String =
        String.format(Locale.ROOT, if (lang == Lang.TR) msg.tr else msg.en, *args)

    /** Turkish phones start in Turkish, every other phone in English. */
    fun defaultFor(languageCode: String): Lang = if (languageCode.lowercase(Locale.ROOT).startsWith("tr")) Lang.TR else Lang.EN
}
