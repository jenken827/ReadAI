const fs = require("node:fs");
const path = require("node:path");
const { getAppVariantConfig } = require("./app-variant");

const appRoot = path.resolve(__dirname, "..");
const iosRoot = path.join(appRoot, "ios");

// Native identifiers written by a previous run — upstream (`com.readany.app`)
// or this fork (`com.shifangyuan.readai`) — are replaced with the variant that
// is being built, so the script works no matter which variant generated the
// iOS project.
const BUNDLE_ID_PATTERN = /com\.(?:readany\.app|shifangyuan\.readai)(?:\.(?:dev|preview))?/g;
const SCHEME_STRING_PATTERN =
  /<string>(exp\+)?(?:readany|readai)(?:-(?:dev|preview))?<\/string>/g;

function replaceRequired(content, pattern, replacement, label) {
  pattern.lastIndex = 0;
  if (!pattern.test(content)) {
    throw new Error(`Unable to apply native variant replacement (${label}): ${pattern}`);
  }
  pattern.lastIndex = 0;
  return content.replace(pattern, replacement);
}

function listDirs(dir) {
  if (!fs.existsSync(dir)) {
    return [];
  }
  return fs
    .readdirSync(dir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name);
}

/** iOS project name follows the app name at prebuild time; discover it. */
function findXcodeProjectPath() {
  const project = listDirs(iosRoot).find((name) => name.endsWith(".xcodeproj"));
  return project ? path.join(iosRoot, project, "project.pbxproj") : null;
}

/** Info.plist lives in the app target directory (not in Pods / *.xcodeproj). */
function findInfoPlistPath() {
  for (const name of listDirs(iosRoot)) {
    if (name.endsWith(".xcodeproj") || name === "Pods" || name === "build") {
      continue;
    }
    const candidate = path.join(iosRoot, name, "Info.plist");
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }
  return null;
}

function syncIosProject(variant) {
  const projectPath = findXcodeProjectPath();
  if (!projectPath) {
    return false;
  }

  let project = fs.readFileSync(projectPath, "utf8");
  project = replaceRequired(
    project,
    /PRODUCT_BUNDLE_IDENTIFIER = ("[^"]+"|[^;]+);/g,
    `PRODUCT_BUNDLE_IDENTIFIER = "${variant.bundleIdentifier}";`,
    "PRODUCT_BUNDLE_IDENTIFIER",
  );
  project = replaceRequired(
    project,
    /PRODUCT_NAME = ("[^"]+"|[^;]+);/g,
    `PRODUCT_NAME = "${variant.name}";`,
    "PRODUCT_NAME",
  );
  project = project.replace(BUNDLE_ID_PATTERN, variant.bundleIdentifier);
  fs.writeFileSync(projectPath, project);
  return true;
}

function syncIosInfoPlist(variant) {
  const plistPath = findInfoPlistPath();
  if (!plistPath) {
    return false;
  }

  let plist = fs.readFileSync(plistPath, "utf8");
  plist = replaceRequired(
    plist,
    /(<key>CFBundleDisplayName<\/key>\s*<string>)[^<]+(<\/string>)/,
    `$1${variant.name}$2`,
    "CFBundleDisplayName",
  );
  plist = plist.replace(SCHEME_STRING_PATTERN, `<string>$1${variant.scheme}</string>`);
  plist = plist.replace(BUNDLE_ID_PATTERN, variant.bundleIdentifier);
  fs.writeFileSync(plistPath, plist);
  return true;
}

function main() {
  const variant = getAppVariantConfig();
  const syncedProject = syncIosProject(variant);
  const syncedInfoPlist = syncIosInfoPlist(variant);

  if (syncedProject || syncedInfoPlist) {
    console.log(`Synced iOS native variant: ${variant.key} (${variant.bundleIdentifier})`);
  } else {
    console.log("No iOS native project found; Expo config will provide variants.");
  }
}

main();
