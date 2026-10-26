package expo.modules.einkdisplay

import android.os.Build
import android.util.Log
import java.util.concurrent.TimeUnit

/**
 * Best-effort detection of an e-ink (electronic paper) Android device.
 *
 * Android exposes no public API to ask "is this an e-ink panel?", so the only
 * portable signal is the device identity: e-ink readers are a small set of
 * brands, and their `Build.MANUFACTURER` / `Build.MODEL` strings are stable.
 *
 * Detection is only a default. Brands that also ship ordinary phones need a
 * second look at the model, and anything the list misses can still be turned on
 * by hand in the app's appearance settings — so a false negative is a one-tap
 * fix and a false positive is one tap back.
 *
 * The result is cached: the probe runs once per process.
 */
object EinkDetector {
    private const val TAG = "ReadAnyEink"

    /**
     * Brands whose Android devices are e-ink panels (case-insensitive substring
     * match against manufacturer, falling back to brand).
     */
    private val EINK_MANUFACTURERS = arrayOf(
        "onyx", // BOOX
        "boox",
        "amazon", // Kindle
        "kobo",
        "remarkable",
        "pocketbook",
        "boyue",
        "likebook",
        "dasung",
        "bigme",
        "hisense", // e-ink phones (A5, A7, A9 ...)
        "hanvon", // Hanvon
        "tolino",
        "bookeen",
        "supernote",
        "mobiscribe",
        "xiaomi", // InkPalm
        "meebook",
        "ireader", // iReader / 掌阅
        "duokan", // 多看
    )

    /**
     * Brands that also ship non-e-ink devices, so the model must match too.
     * Amazon is deliberately NOT here: its Android tablets are ancient enough
     * that treating a Fire tablet as e-ink is the safer trade.
     */
    private val AMBIGUOUS_MANUFACTURERS = arrayOf("hisense", "xiaomi", "ireader", "duokan")

    /**
     * Model / device fragments that identify an e-ink panel, checked for every
     * manufacturer.
     */
    private val EINK_MODELS = arrayOf(
        "kindle",
        "a5pro",
        "a7cc",
        "a7e",
        "a9",
        "inkpalm",
        "eink",
        "e-ink",
        "paper",
        "note air",
        "note2",
        "note3",
        "note5",
        "nova",
        "poke",
        "leaf",
        "page",
        "tab ultra",
        "max lumi",
    )

    @Volatile
    private var cached: Boolean? = null

    fun isEinkDevice(): Boolean {
        cached?.let { return it }
        synchronized(this) {
            cached?.let { return it }
            val detected = detect()
            cached = detected
            Log.i(TAG, "e-ink detection: $detected (${buildFingerprint()})")
            return detected
        }
    }

    /**
     * Raw identity strings, for diagnostics only — never calls [isEinkDevice],
     * so it stays safe to log from inside detection.
     */
    private fun buildFingerprint(): String =
        "manufacturer=${Build.MANUFACTURER} brand=${Build.BRAND} " +
            "model=${Build.MODEL} device=${Build.DEVICE}"

    fun deviceInfo(): Map<String, String> = mapOf(
        "manufacturer" to Build.MANUFACTURER.orEmpty(),
        "brand" to Build.BRAND.orEmpty(),
        "model" to Build.MODEL.orEmpty(),
        "device" to Build.DEVICE.orEmpty(),
        "einkSupport" to (systemProperty("ro.eink.support") ?: ""),
        "onyxDeviceName" to (systemProperty("ro.onyx.devicename") ?: ""),
        "detected" to isEinkDevice().toString(),
    )

    private fun detect(): Boolean {
        val manufacturer = (Build.MANUFACTURER ?: "").lowercase()
            .ifEmpty { (Build.BRAND ?: "").lowercase() }
        val brand = (Build.BRAND ?: "").lowercase()
        val model = (Build.MODEL ?: "").lowercase()
        val device = (Build.DEVICE ?: "").lowercase()

        val brandMatches = EINK_MANUFACTURERS.filter {
            manufacturer.contains(it) || brand.contains(it)
        }
        for (match in brandMatches) {
            if (match !in AMBIGUOUS_MANUFACTURERS) return true
            if (EINK_MODELS.any { model.contains(it) || device.contains(it) }) return true
        }

        if (EINK_MODELS.any { model.contains(it) || device.contains(it) }) return true

        // Firmware-level hints left by e-ink vendors.
        val support = systemProperty("ro.eink.support")?.lowercase()
        if (support == "1" || support == "true") return true
        if (systemProperty("ro.onyx.devicename") != null) return true

        return false
    }

    /**
     * Reads a system property through `getprop`. `android.os.SystemProperties`
     * is a hidden API and reflection into it is refused on modern Android, so
     * the shell tool is the reliable route. Only called when the fast
     * Build-based checks found nothing, and the outcome is cached.
     */
    private fun systemProperty(key: String): String? = try {
        val process = ProcessBuilder("getprop", key)
            .redirectErrorStream(true)
            .start()
        val value = process.inputStream.bufferedReader().use { it.readText() }.trim()
        process.waitFor(500, TimeUnit.MILLISECONDS)
        value.ifEmpty { null }
    } catch (e: Throwable) {
        Log.d(TAG, "getprop $key unavailable: ${e.message}")
        null
    }
}
