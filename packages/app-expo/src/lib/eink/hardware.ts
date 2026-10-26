/**
 * E-ink hardware probe + preference resolution.
 *
 * Kept free of store imports so the settings store can read the hardware fact
 * while it builds its own defaults (see `defaultReadSettings`).
 */
import type { EinkMode } from "@readany/core/types";
import EinkDisplay from "../../../modules/eink-display";
import type { DisplayControlInfo } from "../../../modules/eink-display";

let detected: boolean | null = null;

/**
 * Whether this device reports itself as an e-ink panel. The native probe caches
 * per process, and so does this wrapper, so it is safe to call from render.
 */
export function isEinkHardware(): boolean {
  if (detected === null) {
    try {
      detected = EinkDisplay.isEinkDevice() === true;
    } catch {
      detected = false;
    }
  }
  return detected;
}

/** Raw device identity strings; diagnostics only. */
export function einkDeviceInfo(): Record<string, string> {
  try {
    return EinkDisplay.getDeviceInfo() ?? {};
  } catch {
    return {};
  }
}

/**
 * One-shot deep panel refresh to clear ghosting. Resolves false on hardware
 * where no vendor refresh mechanism is reachable.
 */
export async function refreshEinkScreen(): Promise<boolean> {
  try {
    return (await EinkDisplay.refreshScreen()) === true;
  } catch {
    return false;
  }
}

/**
 * Hold the screen on while the reader is open. No permission is involved: the
 * native side uses the window's `FLAG_KEEP_SCREEN_ON` rather than a WakeLock.
 * Returns false when the platform has no such module (web, iOS).
 */
export function setEinkKeepAwake(enabled: boolean): boolean {
  try {
    return EinkDisplay.setKeepAwake(enabled) === true;
  } catch {
    return false;
  }
}

/**
 * Vendor display controls (front light, contrast), probed once per process.
 *
 * These are firmware-specific: the answer is "no" on most devices, and that is
 * a normal outcome rather than a failure. Callers must hide the control when
 * the corresponding flag is false instead of showing something inert.
 */
let displayControl: DisplayControlInfo | null = null;

export function einkDisplayControl(): DisplayControlInfo {
  if (displayControl === null) {
    try {
      displayControl = EinkDisplay.getDisplayControlInfo() ?? {
        frontLight: false,
        frontLightMethod: null,
        contrast: false,
        contrastMethod: null,
      };
    } catch {
      displayControl = {
        frontLight: false,
        frontLightMethod: null,
        contrast: false,
        contrastMethod: null,
      };
    }
  }
  return displayControl;
}

/** Set the front light; the value is in the vendor's own range. */
export async function setEinkFrontLight(level: number): Promise<boolean> {
  try {
    return (await EinkDisplay.setFrontLight(Math.round(level))) === true;
  } catch {
    return false;
  }
}

/** Set panel contrast; the value is in the vendor's own range. */
export async function setEinkContrast(level: number): Promise<boolean> {
  try {
    return (await EinkDisplay.setContrast(Math.round(level))) === true;
  } catch {
    return false;
  }
}

/**
 * `mode` is the user's preference; absent counts as "auto". Detection is only a
 * default, so an explicit choice always wins.
 */
export function resolveEinkEnabled(mode: EinkMode | undefined): boolean {
  if (mode === "on") return true;
  if (mode === "off") return false;
  return isEinkHardware();
}
