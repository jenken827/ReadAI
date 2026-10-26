/**
 * Product identity and release channel for ReadAI.
 *
 * Shared by the desktop app, the mobile app and the update checker. The native
 * project files (Expo app config, Tauri config) carry the same values and must
 * be kept in sync — see AGENTS.md.
 */

export const APP_NAME = "ReadAI";
export const APP_ID = "com.shifangyuan.readai";

/** GitHub repository that hosts this project's releases. */
export const RELEASE_REPO = "shifangyuan/ReadAI";

/** Release tags: `readai-v1.3.6`, `readai-v1.3.7`, ... */
export const RELEASE_TAG_PREFIX = "readai-v";

export const PROJECT_URL = `https://github.com/${RELEASE_REPO}`;
export const ISSUES_URL = `${PROJECT_URL}/issues`;
export const RELEASES_URL = `${PROJECT_URL}/releases`;
export const UPDATE_API_URL = `https://api.github.com/repos/${RELEASE_REPO}/releases/latest`;
export const UPDATE_FEED_URL = `${RELEASES_URL}/latest/download/latest.json`;

/**
 * Extract a numeric semver (`1.2.3`) from a release tag such as
 * `readai-v1.3.6`, `v1.3.6` or `1.3.6-rc.1`.
 */
export function versionFromTag(tag: unknown): string {
  const match = String(tag ?? "").match(/(\d+)\.(\d+)\.(\d+)/);
  return match ? `${match[1]}.${match[2]}.${match[3]}` : "";
}
