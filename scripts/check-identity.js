#!/usr/bin/env node
/**
 * Keep the product identity in sync across the places that cannot share code.
 *
 * `packages/core/src/app-identity.ts` is imported by the app at runtime, but
 * Expo and Tauri read their own config files. This script fails CI when those
 * copies drift apart (for example after a partial rename or a repository move).
 */
const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.resolve(__dirname, "..");

function read(rel) {
  return fs.readFileSync(path.join(ROOT, rel), "utf8");
}

function requireMatch(source, pattern, label) {
  const match = source.match(pattern);
  if (!match) {
    throw new Error(`Could not read ${label}`);
  }
  return match[1];
}

const identity = read("packages/core/src/app-identity.ts");
const APP_NAME = requireMatch(identity, /export const APP_NAME = "([^"]+)"/, "APP_NAME");
const APP_ID = requireMatch(identity, /export const APP_ID = "([^"]+)"/, "APP_ID");
const RELEASE_REPO = requireMatch(
  identity,
  /export const RELEASE_REPO = "([^"]+)"/,
  "RELEASE_REPO",
);

const variant = require(path.join(ROOT, "packages/app-expo/scripts/app-variant.js"));
const prod = variant.APP_VARIANTS.production;

process.env.APP_VARIANT = "production";
const expo = require(path.join(ROOT, "packages/app-expo/app.config.js")).expo;

const tauri = JSON.parse(read("packages/app/src-tauri/tauri.conf.json"));
const updater = tauri.plugins?.updater ?? {};

const checks = [
  ["expo name", expo.name, APP_NAME],
  ["expo android.package", expo.android?.package, APP_ID],
  ["expo ios.bundleIdentifier", expo.ios?.bundleIdentifier, APP_ID],
  ["expo scheme", expo.scheme, "readai"],
  ["variant name", prod.name, APP_NAME],
  ["variant androidPackage", prod.androidPackage, APP_ID],
  ["variant bundleIdentifier", prod.bundleIdentifier, APP_ID],
  ["variant scheme", prod.scheme, "readai"],
  ["tauri productName", tauri.productName, APP_NAME],
  ["tauri identifier", tauri.identifier, APP_ID],
  ["tauri window title", tauri.app?.windows?.[0]?.title, APP_NAME],
  [
    "tauri updater endpoint",
    (updater.endpoints ?? [])[0],
    `https://github.com/${RELEASE_REPO}/releases/latest/download/latest.json`,
  ],
];

const failures = checks.filter(([, actual, expected]) => actual !== expected);

if (typeof updater.pubkey !== "string" || updater.pubkey.length < 64) {
  failures.push([
    "tauri updater pubkey",
    updater.pubkey ? "too short" : "missing",
    "minisign public key",
  ]);
}

if (failures.length > 0) {
  console.error("Identity drift detected:");
  for (const [label, actual, expected] of failures) {
    console.error(
      `  - ${label}: got ${JSON.stringify(actual)}, expected ${JSON.stringify(expected)}`,
    );
  }
  process.exit(1);
}

console.log(`Identity OK: ${APP_NAME} (${APP_ID}) via github.com/${RELEASE_REPO}`);
