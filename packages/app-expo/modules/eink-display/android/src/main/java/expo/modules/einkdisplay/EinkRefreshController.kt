package expo.modules.einkdisplay

import android.util.Log
import android.view.View

/**
 * Requests a one-shot deep panel refresh (the GC16 / "full" waveform) to clear
 * accumulated ghosting.
 *
 * Android has no public e-ink API. Each vendor patches its own method onto
 * `android.view.View` (or ships a private SDK), so we probe the known framework
 * mechanisms by reflection and stop at the first one that is present. The
 * technique is adapted from KOReader's EPD controllers
 * (`android-luajit-launcher`, GPL-3.0) — the same mechanisms are reached
 * without linking any vendor SDK.
 *
 * Deliberately NOT done here:
 *  - Bundling a vendor SDK. Those classes are absent on the device unless the
 *    app ships them, so the SDK path would always fail anyway.
 *  - Switching the panel into a manual update mode (e.g. the Onyx
 *    `setWaveformAndScheme` route). Apps that own the whole update loop can do
 *    that; this reader leaves the system's automatic refresh in place, and
 *    taking it over risks freezing every later update.
 *
 * We only ever ask for a single full update. A device with none of these
 * mechanisms simply gets `false`, which is a no-op rather than an error.
 */
object EinkRefreshController {
    private const val TAG = "ReadAnyEink"

    // VIEW_REFRESH_FULL (32) | VIEW_REFRESH_MODE_GC16 (2)
    private const val FULL_GC16 = 34

    /**
     * Attempts a deep full refresh over [view]'s area. Returns true when a
     * vendor mechanism accepted the request. Never throws.
     */
    fun refresh(view: View): Boolean {
        val width = view.width
        val height = view.height
        if (width <= 0 || height <= 0) return false
        return refreshScreen(view, width, height) ||
            postInvalidateDelayedFull(view, width, height) ||
            requestEpdModeFull(view)
    }

    /**
     * `View.refreshScreen(left, top, right, bottom, mode)` — the Qualcomm /
     * Onyx BOOX firmware patch.
     */
    private fun refreshScreen(view: View, width: Int, height: Int): Boolean = try {
        View::class.java
            .getMethod(
                "refreshScreen",
                Integer.TYPE, Integer.TYPE, Integer.TYPE, Integer.TYPE, Integer.TYPE,
            )
            .invoke(view, 0, 0, width, height, FULL_GC16)
        Log.i(TAG, "full refresh via View.refreshScreen")
        true
    } catch (e: Throwable) {
        Log.d(TAG, "View.refreshScreen unavailable: ${e.message}")
        false
    }

    /**
     * `View.postInvalidateDelayed(delay, left, top, right, bottom, mode)` — the
     * NTX / Freescale firmware patch (Tolino, Nook). The thread-safe overload is
     * the one carrying the waveform mode.
     */
    private fun postInvalidateDelayedFull(view: View, width: Int, height: Int): Boolean = try {
        View::class.java
            .getMethod(
                "postInvalidateDelayed",
                java.lang.Long.TYPE,
                Integer.TYPE, Integer.TYPE, Integer.TYPE, Integer.TYPE, Integer.TYPE,
            )
            .invoke(view, 0L, 0, 0, width, height, FULL_GC16)
        Log.i(TAG, "full refresh via View.postInvalidateDelayed")
        true
    } catch (e: Throwable) {
        Log.d(TAG, "View.postInvalidateDelayed unavailable: ${e.message}")
        false
    }

    /**
     * `View.requestEpdMode(View.EINK_MODE, boolean)` with the `EPD_FULL` enum
     * constant — the Rockchip firmware patch (Boyue-family readers).
     */
    private fun requestEpdModeFull(view: View): Boolean = try {
        @Suppress("UNCHECKED_CAST")
        val modeClass = Class.forName("android.view.View\$EINK_MODE") as? Class<out Enum<*>>
            ?: return false
        val full = modeClass.enumConstants?.firstOrNull { it.name == "EPD_FULL" } ?: return false
        View::class.java
            .getMethod("requestEpdMode", modeClass, java.lang.Boolean.TYPE)
            .invoke(view, full, true)
        Log.i(TAG, "full refresh via View.requestEpdMode")
        true
    } catch (e: Throwable) {
        Log.d(TAG, "View.requestEpdMode unavailable: ${e.message}")
        false
    }
}
