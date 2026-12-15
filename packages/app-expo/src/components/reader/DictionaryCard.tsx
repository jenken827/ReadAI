/**
 * 词卡 —— 划词之后原地弹出的词典卡片。
 *
 * 结构对着墨水屏阅读器自带的划词词典来（见 `docs/dict-lookup.md`）：
 * 头部词条 + 拼音/音标，正文默认中文释义，可用按钮切到英文翻译；
 * AI 释义不自动调用，用户点「AI 解释」才发请求。
 *
 * 墨水屏约束：不用 Modal（弹层动画与半透明蒙层在墨水屏上会拖影）、
 * 不加阴影、不做骨架动画，查询中就是一行静止的「查询中…」。
 */
import { RefreshCwIcon, Volume2Icon, XIcon } from "@/components/ui/Icon";
import { useDictLookup } from "@/hooks/use-dict-lookup";
import { useEink } from "@/hooks/use-eink";
import type { SelectionEvent } from "@/hooks/use-reader-bridge";
import { refreshEinkScreen } from "@/lib/eink/hardware";
import {
  fontSize as fs,
  fontWeight as fw,
  radius,
  spacing,
  useColors,
  withOpacity,
} from "@/styles/theme";
import type { ThemeColors } from "@/styles/theme";
import type { DictEntry } from "@readai/core/dict";
import { useDictStore } from "@readai/core/stores/dict-store";
import type { HighlightColor } from "@readai/core/types";
import { useCallback, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
  useWindowDimensions,
} from "react-native";
import {
  ACTION_ROW_HEIGHT,
  SelectionActions,
  type SelectionActionsProps,
} from "./SelectionActions";
import { SelectionNoteModal } from "./SelectionNoteModal";

const CARD_SIDE_MARGIN = 10;
const CARD_MAX_WIDTH = 560;
const CARD_MAX_HEIGHT_RATIO = 0.74;
const CARD_PADDING = 14;
const SAFE_TOP = 14;
const SAFE_BOTTOM = 20;

interface Props {
  selection: SelectionEvent;
  onDismiss: () => void;
  onHighlight: (color: HighlightColor) => void;
  onCopy: () => void;
  onAIChat: () => void;
  onSpeak?: (text: string, cfi: string) => void;
  onNote?: (text: string, cfi: string) => void;
  onTranslate?: (text: string) => void;
  onRemoveHighlight?: () => void;
  existingHighlight?: { id: string; color: HighlightColor; note?: string } | null;
  defaultColor?: HighlightColor;
  /** 把当前词条写进生词本；返回后按钮显示「已加入」。 */
  onAddToVocab?: (entry: DictEntry) => Promise<void> | void;
}

export function DictionaryCard({
  selection,
  onDismiss,
  onHighlight,
  onCopy,
  onAIChat,
  onSpeak,
  onNote,
  onTranslate,
  onRemoveHighlight,
  existingHighlight,
  defaultColor = "yellow",
  onAddToVocab,
}: Props) {
  const { t } = useTranslation();
  const colors = useColors();
  const eink = useEink();
  const s = useMemo(() => makeStyles(colors, eink), [colors, eink]);
  const { width: screenWidth, height: screenHeight } = useWindowDimensions();

  const packStatus = useDictStore((store) => store.packStatus);
  const aiEnabled = useDictStore((store) => store.sources.ai);

  const lookup = useDictLookup({ text: selection.text, context: selection.context }, true);

  const [cardHeight, setCardHeight] = useState(0);
  const [showColors, setShowColors] = useState(false);
  const [showNoteModal, setShowNoteModal] = useState(false);
  // 记「哪个词条已加入生词本」而不是一个布尔值：换词就自动失效，不用再写重置的 effect。
  const [addedTerm, setAddedTerm] = useState<string | null>(null);
  // 英文翻译是否展开：同样按词条记录，换词自动回到默认的中文释义。
  const [englishTerm, setEnglishTerm] = useState<string | null>(null);

  const hasExistingHighlight = !!existingHighlight;
  const canRemoveHighlight = hasExistingHighlight && !!onRemoveHighlight;
  const activeHighlightColor = existingHighlight?.color ?? defaultColor;

  const handleDismiss = useCallback(() => {
    onDismiss();
    // 墨水屏上卡片关掉常留一块残影，主动请求一次全刷；不支持的硬件会安静返回 false。
    if (eink) void refreshEinkScreen();
  }, [onDismiss, eink]);

  const termKey = lookup.query?.term ?? "";
  const added = addedTerm !== null && addedTerm === termKey;
  const showEnglish = englishTerm !== null && englishTerm === termKey;

  const maxCardHeight = Math.round(screenHeight * CARD_MAX_HEIGHT_RATIO);
  const cardWidth = Math.min(screenWidth - CARD_SIDE_MARGIN * 2, CARD_MAX_WIDTH);
  const estimatedHeight = cardHeight || Math.round(maxCardHeight * 0.6);

  const { left, top } = useMemo(() => {
    const selCenterX = selection.position.x;
    const x = Math.max(
      CARD_SIDE_MARGIN,
      Math.min(selCenterX - cardWidth / 2, screenWidth - cardWidth - CARD_SIDE_MARGIN),
    );

    const below = selection.position.selectionBottom + 8;
    const above = selection.position.selectionTop - estimatedHeight - 8;
    const belowFits = below + estimatedHeight <= screenHeight - SAFE_BOTTOM;
    const aboveFits = above >= SAFE_TOP;

    if (belowFits) return { left: x, top: below };
    if (aboveFits) return { left: x, top: above };
    // 两头都放不下（超长卡片 + 页面中部选择）：贴顶部，保证整张卡可读。
    return { left: x, top: SAFE_TOP };
  }, [cardWidth, estimatedHeight, screenHeight, screenWidth, selection.position]);

  const handleAddToVocab = useCallback(async () => {
    const entry = lookup.entries[0];
    if (!entry || !onAddToVocab || added) return;
    try {
      await onAddToVocab(entry);
      setAddedTerm(termKey);
    } catch (error) {
      console.warn("[dict] add to vocab failed:", error);
    }
  }, [added, lookup.entries, onAddToVocab, termKey]);

  const actionsProps: SelectionActionsProps = {
    showColors,
    activeColor: activeHighlightColor,
    canRemoveHighlight,
    showNote: !!onNote,
    showTranslate: !!onTranslate,
    showSpeak: !!onSpeak,
    onToggleColors: () => setShowColors((value) => !value),
    onHighlight,
    onRemoveHighlight,
    onNote: () => setShowNoteModal(true),
    onCopy,
    onTranslate: () => onTranslate?.(selection.text),
    onAIChat,
    onSpeak: () => onSpeak?.(selection.text.trim(), selection.cfi),
  };

  const offlineEntries = lookup.entries.filter((entry) => entry.source === "offline");
  const aiEntry = lookup.entries.find((entry) => entry.source === "ai");
  const term = lookup.query?.term ?? selection.text.trim();
  const isEnglish = lookup.query?.kind === "en";
  // 中文词条只展示命中的那一条（或其首字兜底）；英文词条可能反查出多条中文候选。
  const primaryOffline = isEnglish ? offlineEntries : offlineEntries.slice(0, 1);
  const hasEnglishToggle = primaryOffline.some((entry) => (entry.en?.length ?? 0) > 0);
  const phonetic = isEnglish ? primaryOffline.find((entry) => entry.phonetic)?.phonetic : undefined;
  const hasNothing =
    !lookup.loading && lookup.entries.length === 0 && !aiEntry && lookup.aiStatus === "disabled";

  return (
    <View style={s.overlay} pointerEvents="box-none">
      <Pressable style={StyleSheet.absoluteFill} onPress={handleDismiss} />
      <View
        style={[s.card, { left, top, width: cardWidth, maxHeight: maxCardHeight }]}
        onLayout={(event) => {
          const next = Math.round(event.nativeEvent.layout.height);
          if (Math.abs(next - cardHeight) > 6) setCardHeight(next);
        }}
      >
        <View style={s.header}>
          <View style={s.headerText}>
            <Text style={s.term} numberOfLines={1}>
              {term}
            </Text>
            {phonetic ? (
              <Text style={s.pinyin} numberOfLines={1}>
                {`/${phonetic}/`}
              </Text>
            ) : lookup.pinyin ? (
              <Text style={s.pinyin} numberOfLines={1}>
                {lookup.pinyin}
              </Text>
            ) : null}
          </View>
          {onSpeak ? (
            <TouchableOpacity
              style={s.iconButton}
              onPress={() => onSpeak(term, selection.cfi)}
              accessibilityRole="button"
              accessibilityLabel={t("reader.dict.speak", "朗读词条")}
            >
              <Volume2Icon size={20} color={colors.foreground} />
            </TouchableOpacity>
          ) : null}
          <TouchableOpacity
            style={s.iconButton}
            onPress={handleDismiss}
            accessibilityRole="button"
            accessibilityLabel={t("common.close", "关闭")}
          >
            <XIcon size={20} color={colors.mutedForeground} />
          </TouchableOpacity>
        </View>

        <ScrollView
          style={s.body}
          contentContainerStyle={s.bodyContent}
          nestedScrollEnabled
          showsVerticalScrollIndicator={false}
        >
          {lookup.loading && !lookup.entries.length ? (
            <Text style={s.hint}>{t("reader.dict.searching", "查询中...")}</Text>
          ) : null}

          {primaryOffline.length ? (
            <View style={s.block}>
              <View style={s.defHeader}>
                <Text style={s.sourceTag}>
                  {showEnglish
                    ? isEnglish
                      ? t("reader.dict.enDefs", "英文释义")
                      : t("reader.dict.enTranslation", "英文翻译")
                    : t("reader.dict.zhDefs", "释义")}
                </Text>
                {hasEnglishToggle ? (
                  <TouchableOpacity
                    style={s.toggleButton}
                    onPress={() => setEnglishTerm(showEnglish ? null : termKey)}
                    accessibilityRole="button"
                  >
                    <Text style={s.toggleText}>
                      {showEnglish
                        ? t("reader.dict.showChinese", "中文")
                        : t("reader.dict.showEnglish", "英文")}
                    </Text>
                  </TouchableOpacity>
                ) : null}
              </View>

              {isEnglish
                ? primaryOffline.map((entry) => (
                    <View key={`offline-${entry.term}`} style={s.subBlock}>
                      <Text style={s.entryLine}>
                        <Text style={s.entryTerm}>{entry.term}</Text>
                        {entry.pinyin ? <Text style={s.entryPinyin}>　{entry.pinyin}</Text> : null}
                      </Text>
                      {showEnglish ? (
                        (entry.en ?? []).length ? (
                          (entry.en ?? []).map((definition) => (
                            <Text key={`${entry.term}-en-${definition}`} style={s.defLine}>
                              {definition}
                            </Text>
                          ))
                        ) : (
                          <Text style={s.hint}>
                            {t("reader.dict.noEnDefs", "离线词典暂无英文释义")}
                          </Text>
                        )
                      ) : (entry.defs ?? []).length ? (
                        <Text style={s.defLine}>{(entry.defs ?? []).join("；")}</Text>
                      ) : (
                        <Text style={s.hint}>
                          {t("reader.dict.noZhDefs", "离线词典暂无中文释义")}
                        </Text>
                      )}
                    </View>
                  ))
                : primaryOffline.map((entry) => (
                    <View key={`offline-${entry.term}`} style={s.subBlock}>
                      {entry.term !== term ? (
                        <Text style={s.entryLine}>
                          <Text style={s.entryTerm}>{entry.term}</Text>
                        </Text>
                      ) : null}
                      {showEnglish ? (
                        (entry.en ?? []).length ? (
                          <Text style={s.entryLine}>{(entry.en ?? []).join("；")}</Text>
                        ) : (
                          <Text style={s.hint}>
                            {t("reader.dict.noEnDefs", "离线词典暂无英文释义")}
                          </Text>
                        )
                      ) : (entry.defs ?? []).length ? (
                        (entry.defs ?? []).map((definition, index) => (
                          <Text key={`${entry.term}-zh-${definition}`} style={s.defLine}>
                            {(entry.defs?.length ?? 0) > 1 ? `${index + 1}. ` : ""}
                            {definition}
                          </Text>
                        ))
                      ) : (
                        <Text style={s.hint}>
                          {t("reader.dict.noZhDefs", "离线词典暂无中文释义")}
                        </Text>
                      )}
                    </View>
                  ))}
            </View>
          ) : null}

          {aiEntry ? (
            <View style={s.block}>
              <Text style={s.sourceTag}>
                {t("reader.dict.aiSource", "AI 释义")}
                {lookup.aiStatus === "cached" ? t("reader.dict.cached", "（已缓存）") : ""}
              </Text>
              {aiEntry.pos?.length ? (
                <Text style={s.posLine}>{aiEntry.pos.join(" / ")}</Text>
              ) : null}
              {(aiEntry.defs ?? []).map((definition, index) => (
                <Text key={`ai-${definition}`} style={s.defLine}>
                  {aiEntry.defs && aiEntry.defs.length > 1 ? `${index + 1}. ` : ""}
                  {definition}
                </Text>
              ))}
              {aiEntry.example ? (
                <Text style={s.exampleLine} numberOfLines={2}>
                  {t("reader.dict.example", "例")} {aiEntry.example.text}
                  {aiEntry.example.source ? `（${aiEntry.example.source}）` : ""}
                </Text>
              ) : null}
            </View>
          ) : null}

          {lookup.aiStatus === "loading" ? (
            <Text style={s.hint}>{t("reader.dict.aiLoading", "AI 释义查询中...")}</Text>
          ) : null}

          {lookup.aiStatus === "error" ? (
            <View style={s.errorBlock}>
              <Text style={s.errorText}>
                {lookup.aiError || t("reader.dict.aiError", "AI 释义暂不可用")}
              </Text>
              <TouchableOpacity style={s.retryButton} onPress={lookup.requestAI}>
                <RefreshCwIcon size={14} color={colors.primaryForeground} />
                <Text style={s.retryText}>{t("common.retry", "重试")}</Text>
              </TouchableOpacity>
            </View>
          ) : null}

          {!aiEnabled && !aiEntry ? (
            <Text style={s.hint}>{t("reader.dict.aiDisabled", "AI 释义已在设置中关闭")}</Text>
          ) : null}

          {hasNothing ? (
            <Text style={s.hint}>
              {packStatus === "ready"
                ? t("reader.dict.noResult", "没有查到这个词")
                : t("reader.dict.installPack", "还没有下载离线词典")}
            </Text>
          ) : null}

          {lookup.query?.kind === "zh" && !lookup.pinyin && !lookup.loading ? (
            <Text style={s.hint}>
              {lookup.pinyinMissing === "term"
                ? t("reader.dict.pinyinUnavailable", "没有查到这个词的拼音")
                : t("reader.dict.pinyinMissing", "拼音数据未下载，可在设置 → 词典里下载")}
            </Text>
          ) : null}

          {lookup.related.length ? (
            <View style={s.relatedRow}>
              {lookup.related.map((word) => (
                <Text key={word} style={s.relatedChip}>
                  {word}
                </Text>
              ))}
            </View>
          ) : null}
        </ScrollView>

        <View style={s.footer}>
          {aiEnabled && !aiEntry && lookup.aiStatus !== "loading" ? (
            <TouchableOpacity style={s.aiButton} onPress={lookup.requestAI}>
              <Text style={s.aiButtonText}>{t("reader.dict.aiButton", "AI 解释")}</Text>
            </TouchableOpacity>
          ) : null}
          {onAddToVocab ? (
            <TouchableOpacity
              style={[s.vocabButton, added && s.vocabButtonDone]}
              onPress={handleAddToVocab}
              disabled={added || !lookup.entries.length}
            >
              <Text style={[s.vocabText, added && s.vocabTextDone]}>
                {added
                  ? t("reader.dict.vocabAdded", "已加入生词本")
                  : t("reader.dict.addVocab", "加入生词本")}
              </Text>
            </TouchableOpacity>
          ) : null}
          {onTranslate && lookup.query?.kind !== "sentence" ? (
            <TouchableOpacity
              style={s.vocabButton}
              onPress={() => onTranslate(`${selection.text}`)}
            >
              <Text style={s.vocabText}>{t("reader.dict.sentenceTranslate", "整段翻译")}</Text>
            </TouchableOpacity>
          ) : null}
        </View>

        <View style={[s.footer, s.actionFooter]}>
          <SelectionActions {...actionsProps} />
        </View>
      </View>

      <SelectionNoteModal
        visible={showNoteModal}
        preview={selection.text}
        initialContent={existingHighlight?.note || ""}
        onCancel={() => setShowNoteModal(false)}
        onSave={(content) => {
          onNote?.(content, selection.cfi);
          setShowNoteModal(false);
          handleDismiss();
        }}
      />
    </View>
  );
}

const makeStyles = (colors: ThemeColors, eink: boolean) =>
  StyleSheet.create({
    overlay: {
      ...StyleSheet.absoluteFillObject,
      zIndex: 110,
    },
    card: {
      position: "absolute",
      backgroundColor: colors.card,
      borderRadius: radius.lg,
      borderWidth: 1,
      borderColor: colors.border,
      ...(eink
        ? {}
        : {
            shadowColor: "#000",
            shadowOffset: { width: 0, height: 6 },
            shadowOpacity: 0.22,
            shadowRadius: 14,
            elevation: 10,
          }),
    },
    header: {
      flexDirection: "row",
      alignItems: "center",
      gap: spacing.xs,
      paddingHorizontal: CARD_PADDING,
      paddingTop: spacing.sm,
      paddingBottom: spacing.xs,
      borderBottomWidth: eink ? 1 : StyleSheet.hairlineWidth,
      borderBottomColor: colors.border,
    },
    headerText: {
      flex: 1,
      minWidth: 0,
      flexDirection: "row",
      alignItems: "baseline",
      gap: spacing.sm,
    },
    term: {
      fontSize: fs.xl,
      fontWeight: fw.semibold,
      color: colors.foreground,
    },
    pinyin: {
      fontSize: fs.md,
      color: colors.mutedForeground,
    },
    iconButton: {
      width: 40,
      height: 40,
      borderRadius: radius.md,
      alignItems: "center",
      justifyContent: "center",
    },
    body: {
      flexGrow: 0,
      flexShrink: 1,
    },
    bodyContent: {
      paddingHorizontal: CARD_PADDING,
      paddingVertical: spacing.sm,
      gap: spacing.sm,
    },
    block: {
      gap: 2,
    },
    subBlock: {
      gap: 2,
      marginTop: 2,
    },
    defHeader: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      gap: spacing.sm,
    },
    sourceTag: {
      fontSize: fs.xs,
      color: colors.mutedForeground,
      letterSpacing: 0.4,
    },
    toggleButton: {
      paddingHorizontal: spacing.sm,
      paddingVertical: 2,
      borderRadius: radius.sm,
      borderWidth: 1,
      borderColor: colors.border,
    },
    toggleText: {
      fontSize: fs.xs,
      color: colors.primary,
    },
    entryLine: {
      fontSize: fs.base,
      lineHeight: fs.base * 1.5,
      color: colors.foreground,
    },
    entryTerm: {
      fontWeight: fw.medium,
      color: colors.foreground,
    },
    entryPinyin: {
      color: colors.mutedForeground,
    },
    posLine: {
      fontSize: fs.sm,
      color: colors.primary,
    },
    defLine: {
      fontSize: fs.base,
      lineHeight: fs.base * 1.5,
      color: colors.foreground,
    },
    exampleLine: {
      fontSize: fs.sm,
      lineHeight: fs.sm * 1.6,
      color: colors.mutedForeground,
    },
    hint: {
      fontSize: fs.sm,
      color: colors.mutedForeground,
    },
    errorBlock: {
      gap: spacing.xs,
      alignItems: "flex-start",
    },
    errorText: {
      fontSize: fs.sm,
      color: colors.destructive,
    },
    retryButton: {
      flexDirection: "row",
      alignItems: "center",
      gap: 4,
      paddingHorizontal: spacing.sm,
      paddingVertical: 4,
      borderRadius: radius.sm,
      backgroundColor: colors.primary,
    },
    retryText: {
      fontSize: fs.xs,
      color: colors.primaryForeground,
    },
    relatedRow: {
      flexDirection: "row",
      flexWrap: "wrap",
      gap: spacing.xs,
    },
    relatedChip: {
      fontSize: fs.sm,
      color: colors.mutedForeground,
      paddingHorizontal: spacing.sm,
      paddingVertical: 2,
      borderRadius: radius.sm,
      backgroundColor: withOpacity(colors.muted, 0.6),
    },
    footer: {
      flexDirection: "row",
      flexWrap: "wrap",
      alignItems: "center",
      gap: spacing.sm,
      paddingHorizontal: CARD_PADDING,
      paddingVertical: spacing.xs,
    },
    actionFooter: {
      borderTopWidth: eink ? 1 : StyleSheet.hairlineWidth,
      borderTopColor: colors.border,
      minHeight: ACTION_ROW_HEIGHT,
    },
    aiButton: {
      paddingHorizontal: spacing.sm,
      paddingVertical: 6,
      borderRadius: radius.sm,
      backgroundColor: colors.primary,
    },
    aiButtonText: {
      fontSize: fs.sm,
      color: colors.primaryForeground,
    },
    vocabButton: {
      paddingHorizontal: spacing.sm,
      paddingVertical: 6,
      borderRadius: radius.sm,
      borderWidth: 1,
      borderColor: colors.border,
    },
    vocabButtonDone: {
      borderColor: colors.primary,
      backgroundColor: withOpacity(colors.primary, 0.08),
    },
    vocabText: {
      fontSize: fs.sm,
      color: colors.foreground,
    },
    vocabTextDone: {
      color: colors.primary,
    },
  });
