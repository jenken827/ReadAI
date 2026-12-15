const { getAppVariantConfig } = require("./scripts/app-variant");
const { execSync } = require("node:child_process");

/**
 * Short commit hash of the code being bundled, so the app can display and report
 * which build it is (see src/lib/build-info.ts). `-dirty` marks a bundle whose
 * tracked files differ from that commit (untracked build output such as release/
 * or .hermes/ does not count), `dev` is the fallback outside a git checkout.
 */
function readCommitHash() {
  try {
    const hash = execSync("git rev-parse --short HEAD", {
      stdio: ["ignore", "pipe", "ignore"],
    })
      .toString()
      .trim();
    const dirty = execSync("git status --porcelain --untracked-files=no", {
      stdio: ["ignore", "pipe", "ignore"],
    })
      .toString()
      .trim();
    return dirty ? `${hash}-dirty` : hash;
  } catch {
    return "dev";
  }
}

const variant = getAppVariantConfig();

module.exports = {
  expo: {
    name: variant.name,
    slug: "readai",
    version: "1.3.9",
    orientation: "portrait",
    icon: "./assets/icon.png",
    userInterfaceStyle: "automatic",
    newArchEnabled: true,
    splash: {
      image: "./assets/splash-icon.png",
      resizeMode: "contain",
      // 浅色底用品牌绿，和启动图自带底色一致；夜间模式仍用深蓝，避免闪白。
      // 颜色要和 src/App.tsx、src/components/splash/AnimatedSplash.tsx 保持一致，
      // 有测试（src/components/splash/splash-colors.test.ts）盯着这三处。
      backgroundColor: "#E0F0D7",
      dark: {
        image: "./assets/splash-icon-dark.png",
        backgroundColor: "#05042B",
      }
    },
    ios: {
      supportsTablet: true,
      bundleIdentifier: variant.bundleIdentifier,
      buildNumber: "2",
      infoPlist: {
        UIBackgroundModes: ["audio"],
        NSCameraUsageDescription:
          "ReadAI uses the camera to scan sync and configuration QR codes.",
        NSLocalNetworkUsageDescription:
          "ReadAI uses the local network to connect to sync devices and the development server while debugging.",
        ITSAppUsesNonExemptEncryption: false,
      },
    },
    android: {
      adaptiveIcon: {
        foregroundImage: "./assets/adaptive-icon.png",
        backgroundColor: "#E0F0D7",
      },
      softwareKeyboardLayoutMode: "resize",
      package: variant.androidPackage,
      // Monotonic and independent from upstream: major*1000000 + minor*1000 + patch.
      // Override in release CI when the version moves (tags are namespaced readai-v*).
      versionCode: Number(process.env.READAI_ANDROID_VERSION_CODE || 1003006),
      permissions: [
        "android.permission.CAMERA",
        "android.permission.RECORD_AUDIO",
        "android.permission.FOREGROUND_SERVICE_MEDIA_PLAYBACK",
        "android.permission.MODIFY_AUDIO_SETTINGS",
      ],
    },
    plugins: [
      [
        "expo-dev-client",
        {
          launchMode: "launcher",
        },
      ],
      [
        "expo-av",
        {
          microphonePermission: false,
        },
      ],
      [
        "expo-build-properties",
        {
          android: {
            enableProguardInReleaseBuilds: true,
            enableShrinkResourcesInReleaseBuilds: true,
            enableMinifyInReleaseBuilds: true,
            usesCleartextTraffic: true,
          },
        },
      ],
      "./plugins/withGradleMemory",
      "./plugins/withSplashStatusBar",
      "expo-font",
      [
        "expo-image-picker",
        {
          photosPermission: "ReadAI uses your photo library to choose custom book covers.",
        },
      ],
      "expo-secure-store",
      "expo-sqlite",
      "expo-asset",
      "./plugins/withOnnxruntimePackage",
      "onnxruntime-react-native",
      "./plugins/withVolumeKeyPaging",
      [
        "expo-camera",
        {
          cameraPermission: "Allow ReadAI to use your camera to scan sync QR codes.",
        },
      ],
    ],
    scheme: variant.scheme,
    extra: {
      appVariant: variant.key,
      // No EAS project: this distribution is built locally / in GitHub Actions.
      commitHash: readCommitHash(),
    },
  },
};
