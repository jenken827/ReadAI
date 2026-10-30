import { useResponsiveLayout } from "@/hooks/use-responsive-layout";
import {
  downloadDictPack,
  importDictPackFromUri,
  refreshDictPackState,
  removeDictPack,
} from "@/lib/dict/dict-pack-service";
import { downloadChineseDictMobile } from "@/lib/ruby/dict-service-mobile";
import { useSettingsStore } from "@/stores";
import { fontSize, fontWeight, radius, spacing, useColors } from "@/styles/theme";
import type { ThemeColors } from "@/styles/theme";
import {
  DICT_PACK_LICENSE,
  DICT_PACK_SIZE_HINT,
  DICT_PACK_SOURCE_NAME,
  DICT_PACK_SOURCE_URL,
} from "@readai/core/dict/pack-meta";
import { useDictStore } from "@readai/core/stores/dict-store";
import { useRubyStore } from "@readai/core/stores/ruby-store";
import * as DocumentPicker from "expo-document-picker";
import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  ActivityIndicator,
  Alert,
  Linking,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { SettingsHeader } from "./SettingsHeader";

/**
 * 词典设置：来源开关、离线包管理、划词行为。
 *
 * 和注音词典一个原则：包不内置，按需下载；这里只是「管理 + 说明」，
 * 真正的下载/导入逻辑在 `lib/dict/dict-pack-service.ts`。
 */
export default function DictSettingsScreen() {
  const { t } = useTranslation();
  const colors = useColors();
  const s = makeStyles(colors);
  const layout = useResponsiveLayout();

  const sources = useDictStore((store) => store.sources);
  const setSources = useDictStore((store) => store.setSources);
  const packStatus = useDictStore((store) => store.packStatus);
  const packProgress = useDictStore((store) => store.packProgress);
  const packError = useDictStore((store) => store.packError);
  const entryCount = useDictStore((store) => store.entryCount);
  const reverseCount = useDictStore((store) => store.reverseCount);

  const readSettings = useSettingsStore((store) => store.readSettings);
  const updateReadSettings = useSettingsStore((store) => store.updateReadSettings);
  const rubyDictState = useRubyStore((store) => store.dictStates.zh);

  const [busy, setBusy] = useState(false);

  useEffect(() => {
    void refreshDictPackState();
  }, []);

  const handleDownload = useCallback(async () => {
    if (busy) return;
    setBusy(true);
    try {
      await downloadDictPack();
    } catch (error) {
      Alert.alert(
        t("settings.dictDownloadFailed", "词典包下载失败"),
        error instanceof Error ? error.message : String(error),
      );
    } finally {
      setBusy(false);
    }
  }, [busy, t]);

  const handleImportFile = useCallback(async () => {
    if (busy) return;
    try {
      const picked = await DocumentPicker.getDocumentAsync({
        type: ["application/gzip", "application/x-gzip", "application/octet-stream"],
        copyToCacheDirectory: true,
      });
      if (picked.canceled || !picked.assets?.length) return;
      setBusy(true);
      await importDictPackFromUri(picked.assets[0].uri);
    } catch (error) {
      Alert.alert(
        t("settings.dictImportFailed", "导入失败"),
        error instanceof Error ? error.message : String(error),
      );
    } finally {
      setBusy(false);
    }
  }, [busy, t]);

  const handleRemove = useCallback(() => {
    Alert.alert(
      t("settings.dictRemoveTitle", "删除离线词典"),
      t("settings.dictRemoveHint", "删除后需要重新下载才能离线查词，AI 释义不受影响。"),
      [
        { text: t("common.cancel", "取消"), style: "cancel" },
        {
          text: t("common.delete", "删除"),
          style: "destructive",
          onPress: () => {
            void removeDictPack();
          },
        },
      ],
    );
  }, [t]);

  const pinyinStatus = rubyDictState.status;
  const pinyinDownloading = pinyinStatus === "downloading";
  const pinyinProgress = rubyDictState.progress ?? 0;

  const handlePinyinDownload = useCallback(async () => {
    try {
      await downloadChineseDictMobile();
    } catch (error) {
      Alert.alert(
        t("settings.dictPinyinFailedTitle", "拼音数据下载失败"),
        error instanceof Error ? error.message : String(error),
      );
    }
  }, [t]);

  const downloading = packStatus === "downloading" || packStatus === "importing";
  const packReady = packStatus === "ready" && entryCount > 0;

  return (
    <SafeAreaView style={[s.container, { backgroundColor: colors.background }]} edges={["top"]}>
      <SettingsHeader
        title={t("settings.dictTitle", "词典")}
        subtitle={t("settings.dictSubtitle")}
      />
      <ScrollView style={s.scroll} contentContainerStyle={s.scrollContent}>
        <View style={[s.column, { maxWidth: layout.centeredContentWidth }]}>
          <View style={s.section}>
            <Text style={[s.sectionTitle, { color: colors.foreground }]}>
              {t("settings.dictSources", "词典来源")}
            </Text>

            <View style={[s.row, { backgroundColor: colors.card, borderColor: colors.border }]}>
              <View style={s.rowText}>
                <Text style={[s.rowLabel, { color: colors.foreground }]}>
                  {t("settings.dictOffline", "离线词典（汉英）")}
                </Text>
                <Text style={[s.hint, { color: colors.mutedForeground }]}>
                  {t("settings.dictOfflineHint", "拼音 + 英文释义，离线可用，毫秒级")}
                </Text>
              </View>
              <Switch
                value={sources.offline}
                onValueChange={(value) => setSources({ offline: value })}
                trackColor={{ false: colors.muted, true: colors.primary }}
              />
            </View>

            <View style={[s.row, { backgroundColor: colors.card, borderColor: colors.border }]}>
              <View style={s.rowText}>
                <Text style={[s.rowLabel, { color: colors.foreground }]}>
                  {t("settings.dictAi", "AI 释义")}
                </Text>
                <Text style={[s.hint, { color: colors.mutedForeground }]}>
                  {t("settings.dictAiHint", "中文释义、词性、例句；使用设置里当前的模型")}
                </Text>
              </View>
              <Switch
                value={sources.ai}
                onValueChange={(value) => setSources({ ai: value })}
                trackColor={{ false: colors.muted, true: colors.primary }}
              />
            </View>
          </View>

          <View style={s.section}>
            <Text style={[s.sectionTitle, { color: colors.foreground }]}>
              {t("settings.dictPack", "离线词典包")}
            </Text>

            <View style={[s.row, { backgroundColor: colors.card, borderColor: colors.border }]}>
              <View style={s.rowText}>
                <Text style={[s.rowLabel, { color: colors.foreground }]}>
                  {packReady
                    ? t("settings.dictPackInstalled", "已安装 {{count}} 条", { count: entryCount })
                    : downloading
                      ? t("settings.dictPackBusy", "处理中 {{percent}}%", { percent: packProgress })
                      : t("settings.dictPackMissing", "未安装")}
                </Text>
                <Text style={[s.hint, { color: colors.mutedForeground }]}>
                  {packReady
                    ? t("settings.dictPackCounts", "反查词 {{count}} 个", { count: reverseCount })
                    : t("settings.dictPackSize", "下载 {{size}}，解压后本地查询", {
                        size: DICT_PACK_SIZE_HINT,
                      })}
                </Text>
                {packStatus === "error" && packError ? (
                  <Text style={[s.hint, { color: colors.destructive }]}>{packError}</Text>
                ) : null}
              </View>
              {downloading ? <ActivityIndicator size="small" color={colors.primary} /> : null}
            </View>

            <View style={s.actions}>
              <TouchableOpacity
                style={[s.actionBtn, { borderColor: colors.border }]}
                onPress={handleDownload}
                disabled={busy || downloading}
              >
                <Text style={[s.actionText, { color: colors.foreground }]}>
                  {packReady
                    ? t("settings.dictPackReinstall", "重新下载")
                    : t("settings.dictPackDownload", "下载词典包")}
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[s.actionBtn, { borderColor: colors.border }]}
                onPress={handleImportFile}
                disabled={busy || downloading}
              >
                <Text style={[s.actionText, { color: colors.foreground }]}>
                  {t("settings.dictPackImport", "从文件导入")}
                </Text>
              </TouchableOpacity>
              {packReady ? (
                <TouchableOpacity
                  style={[s.actionBtn, { borderColor: colors.destructive }]}
                  onPress={handleRemove}
                >
                  <Text style={[s.actionText, { color: colors.destructive }]}>
                    {t("settings.dictPackRemove", "删除")}
                  </Text>
                </TouchableOpacity>
              ) : null}
            </View>

            <Text style={[s.hint, { color: colors.mutedForeground }]}>
              {t(
                "settings.dictPackSource",
                "数据来源：{{name}}（{{license}}）。本应用只做格式转换与合并。",
                {
                  name: DICT_PACK_SOURCE_NAME,
                  license: DICT_PACK_LICENSE,
                },
              )}
            </Text>
            <TouchableOpacity onPress={() => void Linking.openURL(DICT_PACK_SOURCE_URL)}>
              <Text style={[s.link, { color: colors.primary }]}>{DICT_PACK_SOURCE_URL}</Text>
            </TouchableOpacity>
          </View>

          <View style={s.section}>
            <Text style={[s.sectionTitle, { color: colors.foreground }]}>
              {t("settings.dictBehavior", "划词行为")}
            </Text>

            <View style={[s.row, { backgroundColor: colors.card, borderColor: colors.border }]}>
              <View style={s.rowText}>
                <Text style={[s.rowLabel, { color: colors.foreground }]}>
                  {t("settings.dictAuto", "划词后自动查词")}
                </Text>
                <Text style={[s.hint, { color: colors.mutedForeground }]}>
                  {t(
                    "settings.dictAutoHint",
                    "选中 1–4 个字或一个英文词时直接弹词卡；关掉则需点词典按钮",
                  )}
                </Text>
              </View>
              <Switch
                value={readSettings.autoDictLookup !== false}
                onValueChange={(value) => updateReadSettings({ autoDictLookup: value })}
                trackColor={{ false: colors.muted, true: colors.primary }}
              />
            </View>

            <View style={[s.row, { backgroundColor: colors.card, borderColor: colors.border }]}>
              <View style={s.rowText}>
                <Text style={[s.rowLabel, { color: colors.foreground }]}>
                  {t("settings.dictContext", "把所在句子发给 AI")}
                </Text>
                <Text style={[s.hint, { color: colors.mutedForeground }]}>
                  {t("settings.dictContextHint", "帮助模型选对义项；关掉后只发词条本身")}
                </Text>
              </View>
              <Switch
                value={readSettings.dictSendContext !== false}
                onValueChange={(value) => updateReadSettings({ dictSendContext: value })}
                trackColor={{ false: colors.muted, true: colors.primary }}
              />
            </View>

            <View style={[s.row, { backgroundColor: colors.card, borderColor: colors.border }]}>
              <View style={s.rowText}>
                <Text style={[s.rowLabel, { color: colors.foreground }]}>
                  {t("settings.dictPinyin", "拼音数据")}
                </Text>
                <Text style={[s.hint, { color: colors.mutedForeground }]}>
                  {pinyinStatus === "ready"
                    ? t("settings.dictPinyinReady", "已下载（与注音共用）")
                    : pinyinDownloading
                      ? t("settings.dictPinyinDownloading", "下载中 {{percent}}%", {
                          percent: pinyinProgress,
                        })
                      : pinyinStatus === "error"
                        ? t("settings.dictPinyinFailed", "下载失败：{{error}}", {
                            error: rubyDictState.error ?? "",
                          })
                        : t("settings.dictPinyinMissing", "未下载，词卡里不会显示拼音")}
                </Text>
              </View>
              {pinyinStatus === "ready" ? null : (
                <TouchableOpacity
                  style={[s.actionBtn, { borderColor: colors.border }]}
                  onPress={() => {
                    void handlePinyinDownload();
                  }}
                  disabled={pinyinDownloading}
                >
                  {pinyinDownloading ? (
                    <ActivityIndicator size="small" color={colors.foreground} />
                  ) : (
                    <Text style={[s.actionText, { color: colors.foreground }]}>
                      {pinyinStatus === "error"
                        ? t("common.retry", "重试")
                        : t("settings.dictPinyinDownload", "下载")}
                    </Text>
                  )}
                </TouchableOpacity>
              )}
            </View>
          </View>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const makeStyles = (_colors: ThemeColors) =>
  StyleSheet.create({
    container: { flex: 1 },
    scroll: { flex: 1 },
    scrollContent: {
      paddingHorizontal: spacing.lg,
      paddingTop: spacing.xxl,
      paddingBottom: 56,
      gap: 24,
      alignItems: "center",
    },
    column: { width: "100%", gap: 24 },
    section: { gap: 12 },
    sectionTitle: {
      fontSize: fontSize.base,
      fontWeight: fontWeight.semibold,
    },
    row: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      gap: 12,
      paddingHorizontal: spacing.lg,
      paddingVertical: 14,
      borderRadius: radius.xl,
      borderWidth: 1,
    },
    rowText: { flex: 1, gap: 2 },
    rowLabel: { fontSize: fontSize.sm, fontWeight: fontWeight.medium },
    hint: { fontSize: fontSize.xs, lineHeight: 18 },
    link: { fontSize: fontSize.xs },
    actions: { flexDirection: "row", flexWrap: "wrap", gap: 10 },
    actionBtn: {
      paddingHorizontal: spacing.md,
      paddingVertical: 8,
      borderRadius: radius.lg,
      borderWidth: 1,
    },
    actionText: { fontSize: fontSize.sm, fontWeight: fontWeight.medium },
  });
