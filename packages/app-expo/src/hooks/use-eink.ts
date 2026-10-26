import { resolveEinkEnabled } from "@/lib/eink/hardware";
import { useSettingsStore } from "@/stores/settings-store";
import { useMemo } from "react";

/**
 * Whether the e-ink presentation is active right now: the device detection
 * unless the reader overrode it in appearance settings.
 *
 * Read this instead of calling the native probe directly, so the manual
 * "on" / "off" switch keeps working — and so the switch doubles as the way to
 * preview the e-ink look on an ordinary phone.
 */
export function useEink(): boolean {
  const mode = useSettingsStore((s) => s.readSettings.einkMode);
  return useMemo(() => resolveEinkEnabled(mode), [mode]);
}

/**
 * `Modal` animation type for the current screen type.
 *
 * A slide-in repaints the panel dozens of times while it moves; on e-ink that
 * is a smear that outlives the gesture. `"none"` makes the sheet appear in a
 * single paint, which is both faster and cleaner there.
 */
export function useEinkModalAnimation(type: "slide" | "fade" = "slide"): "none" | "slide" | "fade" {
  const eink = useEink();
  return eink ? "none" : type;
}
