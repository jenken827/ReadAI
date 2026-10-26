/**
 * E-ink hardware probe + preference resolution.
 *
 * Kept free of store imports so the settings store can read the hardware fact
 * while it builds its own defaults (see `defaultReadSettings`).
 */
import type { EinkMode } from "@readany/core/types";
import EinkDisplay from "../../../modules/eink-display";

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
 * `mode` is the user's preference; absent counts as "auto". Detection is only a
 * default, so an explicit choice always wins.
 */
export function resolveEinkEnabled(mode: EinkMode | undefined): boolean {
  if (mode === "on") return true;
  if (mode === "off") return false;
  return isEinkHardware();
}
