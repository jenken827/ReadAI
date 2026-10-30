#!/usr/bin/env node
/**
 * Regenerate every icon and logo asset from the master SVG.
 *
 * Source of truth: packages/app/public/logo.svg
 * Outputs: web favicons/PWA icons, the Expo icon set, and the source PNG used
 * by `tauri icon` (which then writes packages/app/src-tauri/icons).
 *
 * Run `pnpm branding`, then `pnpm --filter app exec tauri icon src-tauri/app-icon.png`
 * if only the desktop icon set changed (the script does it for you).
 */
const fs = require("node:fs");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const sharp = require("sharp");

const ROOT = path.resolve(__dirname, "..");
const MASTER = path.join(ROOT, "packages/app/public/logo.svg");
const BRAND_BG = "#E0F0D7";

const svg = fs.readFileSync(MASTER);

/**
 * 夜间启动图：同一张母版换一套配色。启动窗口的夜间底色是 #05042B，
 * 母版自带的圆角底板要是还留在品牌绿上，四个角就会透出深色、看起来像黑边；
 * 这里把底板直接换成和启动底色一致的深蓝，书页提亮，保证在深色底上也看得清。
 */
const SPLASH_DARK_PALETTE = [
  ["#E0F0D7", "#05042B"],
  ["#2F3A7A", "#5566C7"],
  ["#3D4A91", "#6D7CD8"],
  ["#161C46", "#0B1030"],
];
const splashDarkSvg = Buffer.from(
  SPLASH_DARK_PALETTE.reduce((text, [from, to]) => text.split(from).join(to), svg.toString()),
);

function logo(size, source = svg) {
  return sharp(source).resize(size, size).png().toBuffer();
}

/**
 * Compose the logo on a square canvas. `scale` is the logo size relative to
 * the canvas; with `background: null` the canvas stays transparent.
 */
async function canvas(size, scale, background, source = svg) {
  const inner = Math.round(size * scale);
  const pad = Math.round((size - inner) / 2);
  return sharp({
    create: {
      width: size,
      height: size,
      channels: 4,
      background: background ?? { r: 0, g: 0, b: 0, alpha: 0 },
    },
  })
    .composite([{ input: await logo(inner, source), left: pad, top: pad }])
    .png()
    .toBuffer();
}

async function write(relPath, buffer) {
  const target = path.join(ROOT, relPath);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, buffer);
  console.log(`  ${relPath}`);
}

async function main() {
  console.log(`Branding from ${path.relative(ROOT, MASTER)}`);

  // Desktop web assets (packages/app/public).
  await write("packages/app/public/favicon-16x16.png", await logo(16));
  await write("packages/app/public/favicon-32x32.png", await logo(32));
  await write("packages/app/public/favicon-48x48.png", await logo(48));
  // iOS home-screen icons must be opaque; the rounded corners come from the OS.
  await write("packages/app/public/apple-touch-icon-180.png", await canvas(180, 1, BRAND_BG));
  await write("packages/app/public/pwa-192x192.png", await logo(192));
  await write("packages/app/public/pwa-512x512.png", await logo(512));
  // Maskable icons keep the artwork inside the safe zone (80% of the canvas).
  await write("packages/app/public/pwa-maskable-512x512.png", await canvas(512, 0.8, BRAND_BG));

  // Expo assets (packages/app-expo/assets).
  await write("packages/app-expo/assets/logo.svg", svg);
  // App-store icons must be opaque squares.
  await write("packages/app-expo/assets/icon.png", await canvas(1024, 1, BRAND_BG));
  // Adaptive foreground: full-bleed, the launcher mask crops it. The artwork
  // itself stays inside the 66% safe zone; app.config.js paints the same green
  // behind it so the cropped corners blend in.
  await write("packages/app-expo/assets/adaptive-icon.png", await canvas(1024, 1, BRAND_BG));
  await write("packages/app-expo/assets/splash-icon.png", await canvas(1024, 0.6, null));
  await write("packages/app-expo/assets/splash-icon-dark.png", await canvas(1024, 0.6, null, splashDarkSvg));
  await write("packages/app-expo/assets/favicon.png", await logo(48));

  // Tauri icon source (transparent, so Windows/Linux keep rounded corners).
  await write("packages/app/src-tauri/app-icon.png", await logo(1024));

  console.log("Generating Tauri icon set (png/ico/icns/android/ios)...");
  execFileSync("pnpm", ["--filter", "app", "exec", "tauri", "icon", "src-tauri/app-icon.png"], {
    cwd: ROOT,
    stdio: "inherit",
  });
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
