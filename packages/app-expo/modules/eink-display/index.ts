import { NativeModule, requireNativeModule } from "expo";
import { Platform } from "react-native";

declare class EinkDisplayModule extends NativeModule {
  /** Cached per process; safe to call during render. */
  isEinkDevice(): boolean;
  /** Raw device identity strings, for diagnostics. */
  getDeviceInfo(): Record<string, string>;
  /** One-shot deep panel refresh to clear ghosting. Resolves false when unsupported. */
  refreshScreen(): Promise<boolean>;
  /** Hold the screen on (true) or release it (false). Returns false off Android. */
  setKeepAwake(enabled: boolean): boolean;
  /** Which vendor display controls this firmware exposes. */
  getDisplayControlInfo(): DisplayControlInfo;
  /** Set the front light (vendor range). Resolves false when unreachable. */
  setFrontLight(level: number): Promise<boolean>;
  /** Set panel contrast (vendor range). Resolves false when unreachable. */
  setContrast(level: number): Promise<boolean>;
}

export interface DisplayControlInfo {
  frontLight: boolean;
  frontLightMethod: string | null;
  contrast: boolean;
  contrastMethod: string | null;
}

const NO_DISPLAY_CONTROL: DisplayControlInfo = {
  frontLight: false,
  frontLightMethod: null,
  contrast: false,
  contrastMethod: null,
};

const noop = {
  isEinkDevice: () => false,
  getDeviceInfo: () => ({}) as Record<string, string>,
  refreshScreen: async () => false,
  setKeepAwake: () => false,
  getDisplayControlInfo: () => NO_DISPLAY_CONTROL,
  setFrontLight: async () => false,
  setContrast: async () => false,
} as unknown as EinkDisplayModule;

function resolveModule(): EinkDisplayModule {
  if (Platform.OS !== "android") return noop;
  try {
    return requireNativeModule<EinkDisplayModule>("EinkDisplay");
  } catch {
    return noop;
  }
}

const mod: EinkDisplayModule = resolveModule();

export default mod;
