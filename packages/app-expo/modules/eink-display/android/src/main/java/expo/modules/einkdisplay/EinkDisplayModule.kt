package expo.modules.einkdisplay

import expo.modules.kotlin.Promise
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * Exposes e-ink panel detection and ghosting-clear refreshes to JS.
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
    }
}
