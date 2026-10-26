package expo.modules.einkdisplay

import android.view.WindowManager
import expo.modules.kotlin.Promise
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * Exposes e-ink panel detection, ghosting-clear refreshes and the reading
 * keep-awake flag to JS.
 *
 * Detection is synchronous on purpose: it only touches cached build strings,
 * and the reader needs the answer before it first paints a theme.
 */
class EinkDisplayModule : Module() {
    override fun definition() = ModuleDefinition {
        Name("EinkDisplay")

        Function("isEinkDevice") {
            EinkDetector.isEinkDevice()
        }

        Function("getDeviceInfo") {
            EinkDetector.deviceInfo()
        }

        AsyncFunction("refreshScreen") { promise: Promise ->
            val activity = appContext.activityProvider?.currentActivity
            if (activity == null) {
                promise.resolve(false)
                return@AsyncFunction
            }
            activity.runOnUiThread {
                try {
                    val view = activity.window?.decorView
                    promise.resolve(view != null && EinkRefreshController.refresh(view))
                } catch (e: Throwable) {
                    promise.resolve(false)
                }
            }
        }

        /**
         * Which vendor display controls this firmware exposes. The settings UI
         * uses this to decide whether to offer brightness / contrast at all, so
         * a device without them shows no dead control.
         */
        Function("getDisplayControlInfo") {
            val view = appContext.activityProvider?.currentActivity?.window?.decorView
                ?: return@Function mapOf<String, Any?>(
                    "frontLight" to false,
                    "frontLightMethod" to null,
                    "contrast" to false,
                    "contrastMethod" to null,
                )
            val support = EinkDisplayControl.probe(view)
            mapOf(
                "frontLight" to support.frontLight,
                "frontLightMethod" to support.frontLightMethod,
                "contrast" to support.contrast,
                "contrastMethod" to support.contrastMethod,
            )
        }

        /**
         * Vendor view methods have to be invoked on the UI thread, so these are
         * async and resolve with whether the firmware accepted the value.
         */
        AsyncFunction("setFrontLight") { level: Int, promise: Promise ->
            val view = appContext.activityProvider?.currentActivity?.window?.decorView
            if (view == null) {
                promise.resolve(false)
                return@AsyncFunction
            }
            view.post {
                try {
                    promise.resolve(EinkDisplayControl.setFrontLight(view, level))
                } catch (e: Throwable) {
                    promise.resolve(false)
                }
            }
        }

        AsyncFunction("setContrast") { level: Int, promise: Promise ->
            val view = appContext.activityProvider?.currentActivity?.window?.decorView
            if (view == null) {
                promise.resolve(false)
                return@AsyncFunction
            }
            view.post {
                try {
                    promise.resolve(EinkDisplayControl.setContrast(view, level))
                } catch (e: Throwable) {
                    promise.resolve(false)
                }
            }
        }

        /**
         * Holds the screen on while the reader is open.
         *
         * FLAG_KEEP_SCREEN_ON rather than a WakeLock: it needs no permission, and
         * it is scoped to this window, so it can never outlive the activity even
         * if JS forgets to switch it back off.
         */
        Function("setKeepAwake") { enabled: Boolean ->
            val activity = appContext.activityProvider?.currentActivity ?: return@Function false
            activity.runOnUiThread {
                try {
                    val window = activity.window
                    if (window != null) {
                        if (enabled) {
                            window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
                        } else {
                            window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
                        }
                    }
                } catch (e: Throwable) {
                    // Not fatal: the screen just follows the system timeout.
                }
            }
            true
        }
    }
}
