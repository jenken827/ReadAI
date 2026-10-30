import type { SelectionEvent } from "@/hooks/use-reader-bridge";
import { radius, useColors } from "@/styles/theme";
import type { ThemeColors } from "@/styles/theme";
import { pageNoteLabel } from "@readai/core/reader";
import type { HighlightColor } from "@readai/core/types";
import * as Clipboard from "expo-clipboard";
/**
 * SelectionPopover — floating action bar shown when text is selected in the reader.
 * Provides highlight (5 colors), note, copy, translate, AI chat, TTS, and delete actions.
 *
 * 短词查词走 `DictionaryCard`（它自带同一套动作条）；这个浮层留给整句/整段选择。
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { StyleSheet, TouchableOpacity, View, useWindowDimensions } from "react-native";
import {
  ACTION_GAP,
  ACTION_ROW_HEIGHT,
  COLOR_ROW_HEIGHT,
  SelectionActions,
  selectionActionsWidth,
  selectionColorRowWidth,
} from "./SelectionActions";
import { SelectionNoteModal } from "./SelectionNoteModal";

const POPOVER_MARGIN = 8;
const POPOVER_PADDING = 4;
const SAFE_TOP = 14;
const SAFE_BOTTOM = 20;
const SELECTION_POPOVER_ABOVE_OFFSET = 4;
const SELECTION_POPOVER_BELOW_OFFSET = 6;

interface Props {
  selection: SelectionEvent;
  onHighlight: (color: HighlightColor) => void;
  onDismiss: () => void;
  onCopy: () => void;
  onAIChat: () => void;
  onSpeak?: (text: string, cfi: string) => void;
  onNote?: (text: string, cfi: string) => void;
  onTranslate?: (text: string) => void;
  onRemoveHighlight?: () => void;
  /** 手动打开词卡（自动查词关掉时，整句窗口里的唯一入口）。 */
  onDict?: () => void;
  existingHighlight?: { id: string; color: HighlightColor; note?: string } | null;
  defaultColor?: HighlightColor;
}

export function SelectionPopover({
  selection,
  onHighlight,
  onDismiss,
  onCopy,
  onAIChat,
  onSpeak,
  onNote,
  onTranslate,
  onRemoveHighlight,
  onDict,
  existingHighlight,
  defaultColor = "yellow",
}: Props) {
  const { t } = useTranslation();
  const colors = useColors();
  const { width: screenWidth, height: screenHeight } = useWindowDimensions();
  const s = useMemo(() => makeStyles(colors), [colors]);
  const [showNoteModal, setShowNoteModal] = useState(false);
  const [showColors, setShowColors] = useState(true);
  const hasExistingHighlight = !!existingHighlight;
  const canRemoveHighlight = hasExistingHighlight && !!onRemoveHighlight;
  const activeHighlightColor = existingHighlight?.color ?? defaultColor;
  const previousSelectionCfiRef = useRef(selection.cfi);

  useEffect(() => {
    if (previousSelectionCfiRef.current !== selection.cfi || hasExistingHighlight) {
      previousSelectionCfiRef.current = selection.cfi;
      setShowColors(true);
    }
  }, [selection.cfi, hasExistingHighlight]);

  const colorRowWidth = showColors ? selectionColorRowWidth(canRemoveHighlight) : 0;
  const actionRowWidth = selectionActionsWidth({
    showNote: !!onNote,
    showTranslate: !!onTranslate,
    showSpeak: !!onSpeak,
    showDict: !!onDict,
  });
  const colorRowHeight = showColors ? COLOR_ROW_HEIGHT : 0;
  const popoverHeight =
    ACTION_ROW_HEIGHT +
    colorRowHeight +
    POPOVER_PADDING * 2 +
    (showColors && ACTION_ROW_HEIGHT ? ACTION_GAP : 0);
  const popoverWidth = Math.min(
    Math.max(actionRowWidth, colorRowWidth + POPOVER_PADDING * 2),
    screenWidth - POPOVER_MARGIN * 2,
  );

  const position = useMemo(() => {
    const selTop = selection.position.selectionTop;
    const selBottom = selection.position.selectionBottom;
    const selCenterX = selection.position.x;

    const x = Math.max(
      POPOVER_MARGIN,
      Math.min(selCenterX - popoverWidth / 2, screenWidth - popoverWidth - POPOVER_MARGIN),
    );

    let y: number;
    const yAbove = selTop - popoverHeight + SELECTION_POPOVER_ABOVE_OFFSET;
    const yBelow = selBottom + SELECTION_POPOVER_BELOW_OFFSET;
    const aboveValid = yAbove >= SAFE_TOP;
    const belowValid = yBelow + popoverHeight + POPOVER_MARGIN <= screenHeight - SAFE_BOTTOM;
    const maxY = Math.max(SAFE_TOP, screenHeight - popoverHeight - SAFE_BOTTOM);

    if (aboveValid) {
      y = yAbove;
    } else if (belowValid) {
      y = yBelow;
    } else {
      y = Math.max(SAFE_TOP, Math.min(yBelow, maxY));
    }

    return { x, y };
  }, [screenHeight, screenWidth, selection.position, popoverWidth, popoverHeight]);

  const handleCopy = useCallback(() => {
    Clipboard.setStringAsync(selection.text);
    onCopy();
  }, [selection.text, onCopy]);

  const handleSpeak = useCallback(() => {
    const text = selection.text.trim();
    if (text && onSpeak) {
      onSpeak(text, selection.cfi);
    }
    onDismiss();
  }, [selection.text, selection.cfi, onSpeak, onDismiss]);

  const handleSaveNote = useCallback(
    (content: string) => {
      onNote?.(content, selection.cfi);
      setShowNoteModal(false);
      onDismiss();
    },
    [selection.cfi, onNote, onDismiss],
  );

  const handleTranslate = useCallback(() => {
    if (onTranslate) {
      onTranslate(selection.text);
    }
    onDismiss();
  }, [selection.text, onTranslate, onDismiss]);

  const handleRemove = useCallback(() => {
    if (onRemoveHighlight) {
      onRemoveHighlight();
    }
    onDismiss();
  }, [onRemoveHighlight, onDismiss]);

  const handleHighlightPress = useCallback(() => {
    if (hasExistingHighlight) {
      setShowColors((prev) => !prev);
      return;
    }

    if (showColors) {
      onHighlight(defaultColor);
      return;
    }

    setShowColors(true);
  }, [defaultColor, hasExistingHighlight, onHighlight, showColors]);

  return (
    <View style={[s.overlay]} pointerEvents="box-none">
      <TouchableOpacity style={StyleSheet.absoluteFill} activeOpacity={1} onPress={onDismiss} />
      <View style={[s.popover, { left: position.x, top: position.y }]}>
        <SelectionActions
          showColors={showColors}
          activeColor={activeHighlightColor}
          canRemoveHighlight={canRemoveHighlight}
          showNote={!!onNote}
          showTranslate={!!onTranslate}
          showSpeak={!!onSpeak}
          showDict={!!onDict}
          onDict={onDict}
          onToggleColors={handleHighlightPress}
          onHighlight={onHighlight}
          onRemoveHighlight={canRemoveHighlight ? handleRemove : undefined}
          onNote={() => setShowNoteModal(true)}
          onCopy={handleCopy}
          onTranslate={handleTranslate}
          onAIChat={onAIChat}
          onSpeak={handleSpeak}
        />
      </View>

      <SelectionNoteModal
        visible={showNoteModal}
        preview={selection.text || pageNoteLabel(selection.cfi, t)}
        initialContent={existingHighlight?.note || ""}
        onCancel={() => setShowNoteModal(false)}
        onSave={handleSaveNote}
      />
    </View>
  );
}

const makeStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    overlay: {
      ...StyleSheet.absoluteFillObject,
      zIndex: 100,
    },
    popover: {
      position: "absolute",
      backgroundColor: colors.card,
      borderRadius: radius.xl,
      padding: POPOVER_PADDING,
      shadowColor: "#000",
      shadowOffset: { width: 0, height: 4 },
      shadowOpacity: 0.25,
      shadowRadius: 12,
      elevation: 8,
      borderWidth: 1,
      borderColor: colors.border,
    },
  });
