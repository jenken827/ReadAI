/**
 * 划词动作条：高亮色板 + 图标按钮。
 *
 * 抽出来是因为它有两个宿主：划词浮层（`SelectionPopover`，长句/整段用）
 * 和词卡（`DictionaryCard`，短词查词用）。两边的动作必须完全一样，
 * 否则用户会觉得自己选的东西「有时能划线、有时不能」。
 *
 * 尺寸常量也放在这里：宿主做宽度/高度计算时要跟它算得一模一样。
 */
import {
  BookOpenIcon,
  CopyIcon,
  HighlighterIcon,
  LanguagesIcon,
  NotebookPenIcon,
  SparklesIcon,
  Trash2Icon,
  Volume2Icon,
} from "@/components/ui/Icon";
import type { ThemeColors } from "@/styles/theme";
import { radius, useColors, withOpacity } from "@/styles/theme";
import { HIGHLIGHT_COLORS, HIGHLIGHT_COLOR_HEX } from "@readai/core/types";
import type { HighlightColor } from "@readai/core/types";
import { StyleSheet, TouchableOpacity, View } from "react-native";
import { useTranslation } from "react-i18next";

export const BUTTON_SIZE = 36;
export const COLOR_DOT_SIZE = 28;
export const COLOR_REMOVE_BUTTON_SIZE = 28;
export const COLOR_ROW_GAP = 6;
export const COLOR_ROW_PADDING_X = 8;
export const COLOR_ROW_DIVIDER_WIDTH = 1;
export const ACTION_GAP = 2;
export const ACTION_ROW_PADDING = 4;
export const ACTION_ROW_HEIGHT = 44;
export const COLOR_ROW_HEIGHT = 40;

export interface SelectionActionsProps {
  showColors: boolean;
  activeColor?: HighlightColor;
  canRemoveHighlight: boolean;
  showNote: boolean;
  showTranslate: boolean;
  showSpeak: boolean;
  /** 有词典入口时才渲染词典按钮（短词由词卡自己处理，长句才需要手动开）。 */
  showDict?: boolean;
  onToggleColors: () => void;
  onHighlight: (color: HighlightColor) => void;
  onRemoveHighlight?: () => void;
  onNote: () => void;
  onCopy: () => void;
  onTranslate: () => void;
  onAIChat: () => void;
  onSpeak: () => void;
  onDict?: () => void;
}

/** 动作条的宽度（不含外框 padding）；用于宿主定位。 */
export function selectionActionsWidth(props: {
  showNote: boolean;
  showTranslate: boolean;
  showSpeak: boolean;
  showDict?: boolean;
}): number {
  const buttonCount =
    4 +
    (props.showNote ? 1 : 0) +
    (props.showTranslate ? 1 : 0) +
    (props.showSpeak ? 1 : 0) +
    (props.showDict ? 1 : 0);
  return buttonCount * (BUTTON_SIZE + ACTION_GAP) + ACTION_ROW_PADDING * 2;
}

/** 色板行宽度（不含外框 padding）。 */
export function selectionColorRowWidth(canRemoveHighlight: boolean): number {
  const itemCount = HIGHLIGHT_COLORS.length + (canRemoveHighlight ? 2 : 0);
  return (
    HIGHLIGHT_COLORS.length * COLOR_DOT_SIZE +
    (canRemoveHighlight ? COLOR_ROW_DIVIDER_WIDTH + COLOR_REMOVE_BUTTON_SIZE : 0) +
    Math.max(0, itemCount - 1) * COLOR_ROW_GAP +
    COLOR_ROW_PADDING_X * 2
  );
}

export function SelectionActions(props: SelectionActionsProps) {
  const colors = useColors();
  const s = makeStyles(colors);
  const { t } = useTranslation();

  return (
    <>
      {props.showColors && (
        <View style={[s.colorRow, !props.canRemoveHighlight && s.colorRowWithActions]}>
          {HIGHLIGHT_COLORS.map((color) => (
            <TouchableOpacity
              key={color}
              style={[
                s.colorDot,
                { backgroundColor: HIGHLIGHT_COLOR_HEX[color] },
                props.activeColor === color && s.colorDotActive,
              ]}
              onPress={() => props.onHighlight(color)}
            />
          ))}
          {props.canRemoveHighlight && (
            <>
              <View style={s.colorRowDivider} />
              <TouchableOpacity
                style={s.colorRemoveBtn}
                onPress={props.onRemoveHighlight}
                accessibilityRole="button"
                accessibilityLabel={t("notebook.deleteHighlight", "删除高亮")}
              >
                <Trash2Icon size={16} color={colors.destructive} />
              </TouchableOpacity>
            </>
          )}
        </View>
      )}

      <View style={s.actionRow}>
        <TouchableOpacity
          style={[s.iconBtn, props.showColors && s.iconBtnActive]}
          onPress={props.onToggleColors}
          accessibilityRole="button"
          accessibilityLabel={t("reader.highlight", "高亮")}
        >
          <HighlighterIcon size={18} color={props.showColors ? colors.primary : colors.foreground} />
        </TouchableOpacity>

        {props.showNote && (
          <TouchableOpacity
            style={s.iconBtn}
            onPress={props.onNote}
            accessibilityRole="button"
            accessibilityLabel={t("reader.note", "笔记")}
          >
            <NotebookPenIcon size={18} color={colors.foreground} />
          </TouchableOpacity>
        )}

        <TouchableOpacity
          style={s.iconBtn}
          onPress={props.onCopy}
          accessibilityRole="button"
          accessibilityLabel={t("common.copy", "复制")}
        >
          <CopyIcon size={18} color={colors.foreground} />
        </TouchableOpacity>

        {props.showTranslate && (
          <TouchableOpacity
            style={s.iconBtn}
            onPress={props.onTranslate}
            accessibilityRole="button"
            accessibilityLabel={t("reader.translate", "翻译")}
          >
            <LanguagesIcon size={18} color={colors.foreground} />
          </TouchableOpacity>
        )}

        {props.showDict && props.onDict && (
          <TouchableOpacity
            style={s.iconBtn}
            onPress={props.onDict}
            accessibilityRole="button"
            accessibilityLabel={t("reader.dict.lookup", "查词典")}
          >
            <BookOpenIcon size={18} color={colors.foreground} />
          </TouchableOpacity>
        )}

        <TouchableOpacity
          style={s.iconBtn}
          onPress={props.onAIChat}
          accessibilityRole="button"
          accessibilityLabel={t("reader.askAI", "AI 提问")}
        >
          <SparklesIcon size={18} color={colors.foreground} />
        </TouchableOpacity>

        {props.showSpeak && (
          <TouchableOpacity
            style={s.iconBtn}
            onPress={props.onSpeak}
            accessibilityRole="button"
            accessibilityLabel={t("tts.speakSelection", "朗读选中")}
          >
            <Volume2Icon size={18} color={colors.foreground} />
          </TouchableOpacity>
        )}
      </View>
    </>
  );
}

const makeStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    colorRow: {
      flexDirection: "row",
      justifyContent: "center",
      alignItems: "center",
      gap: COLOR_ROW_GAP,
      paddingVertical: 6,
      paddingHorizontal: COLOR_ROW_PADDING_X,
    },
    colorRowWithActions: {
      marginBottom: ACTION_GAP,
    },
    colorDot: {
      width: COLOR_DOT_SIZE,
      height: COLOR_DOT_SIZE,
      borderRadius: COLOR_DOT_SIZE / 2,
    },
    colorDotActive: {
      borderWidth: 2,
      borderColor: colors.primary,
    },
    colorRowDivider: {
      width: COLOR_ROW_DIVIDER_WIDTH,
      height: 20,
      backgroundColor: colors.border,
    },
    colorRemoveBtn: {
      width: COLOR_REMOVE_BUTTON_SIZE,
      height: COLOR_REMOVE_BUTTON_SIZE,
      borderRadius: radius.lg,
      alignItems: "center",
      justifyContent: "center",
      backgroundColor: withOpacity(colors.destructive, 0.08),
    },
    actionRow: {
      flexDirection: "row",
      alignItems: "center",
      gap: ACTION_GAP,
    },
    iconBtn: {
      width: BUTTON_SIZE,
      height: BUTTON_SIZE,
      borderRadius: radius.lg,
      alignItems: "center",
      justifyContent: "center",
    },
    iconBtnActive: {
      backgroundColor: colors.muted,
    },
  });
