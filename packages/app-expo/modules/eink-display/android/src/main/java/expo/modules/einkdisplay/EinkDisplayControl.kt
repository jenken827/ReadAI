package expo.modules.einkdisplay

import android.util.Log
import android.view.View

/**
 * Front-light and contrast control, where the firmware exposes one.
 *
 * Like [EinkRefreshController] this works by probing methods the vendor patched
 * onto `android.view.View`; there is no public Android API for either. Unlike a
 * refresh, a *wrong* guess here would be visible, so the probe only ever calls a
 * method that exists and is deliberately narrow: no generic `setBrightness`,
 * which unrelated View subclasses might implement with a different meaning.
 *
 * The rule is "if we cannot reach it, the app does not offer it": the UI asks
 * [probe] first and hides the control when the answer is no. A device with none
 * of these mechanisms is not an error case, just a device whose front light is
 * adjusted from the system panel or a hardware button.
 */
object EinkDisplayControl {
    private const val TAG = "ReadAnyEink"

    /** Candidate front-light entry points, in the order we prefer them. */
    private val FRONT_LIGHT_METHODS = listOf(
        "setFrontLightValue", // Rockchip BSPs (several Hanvon / Boyue models)
        "setFrontlightValue",
        "setFrontLight",
    )

    /** Candidate contrast entry points. */
    private val CONTRAST_METHODS = listOf(
        "setContrast",
        "setContrastValue",
    )

    data class Support(
        val frontLight: Boolean,
        val frontLightMethod: String?,
        val contrast: Boolean,
        val contrastMethod: String?,
    )

    fun probe(view: View): Support {
        val front = FRONT_LIGHT_METHODS.firstOrNull { hasIntMethod(view, it) }
        val contrast = CONTRAST_METHODS.firstOrNull { hasIntMethod(view, it) }
        Log.i(TAG, "display control probe: frontLight=$front contrast=$contrast")
        return Support(
            frontLight = front != null,
            frontLightMethod = front,
            contrast = contrast != null,
            contrastMethod = contrast,
        )
    }

    fun setFrontLight(view: View, level: Int): Boolean {
        val method = FRONT_LIGHT_METHODS.firstOrNull { hasIntMethod(view, it) } ?: return false
        return callInt(view, method, level)
    }

    fun setContrast(view: View, level: Int): Boolean {
        val method = CONTRAST_METHODS.firstOrNull { hasIntMethod(view, it) } ?: return false
        return callInt(view, method, level)
    }

    private fun hasIntMethod(view: View, name: String): Boolean = try {
        View::class.java.getMethod(name, Integer.TYPE)
        true
    } catch (e: Throwable) {
        false
    }

    private fun callInt(view: View, name: String, value: Int): Boolean = try {
        View::class.java.getMethod(name, Integer.TYPE).invoke(view, value)
        Log.i(TAG, "display control: $name($value)")
        true
    } catch (e: Throwable) {
        Log.w(TAG, "display control $name failed: ${e.message}")
        false
    }
}
