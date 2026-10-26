import { NativeModule, requireNativeModule } from "expo";
import { Platform } from "react-native";

declare class EinkDisplayModule extends NativeModule {
  /** Cached per process; safe to call during render. */
  isEinkDevice(): boolean;
  /** Raw device identity strings, for diagnostics. */
  getDeviceInfo(): Record<string, string>;
  /** One-shot deep panel refresh to clear ghosting. Resolves false when unsupported. */
  refreshScreen(): Promise<boolean>;
}

const noop = {
  isEinkDevice: () => false,
  getDeviceInfo: () => ({}) as Record<string, string>,
  refreshScreen: async () => false,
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
