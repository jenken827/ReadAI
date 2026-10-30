/**
 * 划词笔记弹窗。
 *
 * 两个宿主共用：划词浮层（整句）和词卡（短词）。笔记入口必须一模一样，
 * 否则「同一段字，从这个入口能写笔记、从那个入口不能」——所以抽出来。
 */
import { XIcon } from "@/components/ui/Icon";
import { RichTextEditor } from "@/components/ui/RichTextEditor";
import { useEinkModalAnimation } from "@/hooks/use-eink";
import { fontSize as fs, fontWeight as fw, radius, spacing, useColors } from "@/styles/theme";
import type { ThemeColors } from "@/styles/theme";
import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  KeyboardAvoidingView,
  Modal,
  Platform,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";

interface Props {
  visible: boolean;
  /** 引用区的文字：选中文本；页级笔记传位置标签。 */
  preview: string;
  initialContent?: string;
  onCancel: () => void;
  onSave: (content: string) => void;
}

export function SelectionNoteModal({
  visible,
  preview,
  initialContent = "",
  onCancel,
  onSave,
}: Props) {
  const { t } = useTranslation();
  const modalAnimation = useEinkModalAnimation();
  const colors = useColors();
  const s = useMemo(() => makeStyles(colors), [colors]);
  const [content, setContent] = useState(initialContent);

  useEffect(() => {
    if (visible) setContent(initialContent);
  }, [visible, initialContent]);

  return (
    <Modal visible={visible} transparent animationType={modalAnimation} onRequestClose={onCancel}>
      <KeyboardAvoidingView
        style={s.overlay}
        behavior={Platform.OS === "ios" ? "padding" : "height"}
      >
        <TouchableOpacity style={StyleSheet.absoluteFill} onPress={onCancel} />
        <View style={s.modal}>
          <View style={s.header}>
            <Text style={s.title}>{t("reader.addNote", "添加笔记")}</Text>
            <TouchableOpacity style={s.closeBtn} onPress={onCancel}>
              <XIcon size={20} color={colors.mutedForeground} />
            </TouchableOpacity>
          </View>
          <Text style={s.preview} numberOfLines={2}>
            {preview}
          </Text>
          <View style={s.editor}>
            <RichTextEditor
              initialContent={content}
              onChange={setContent}
              placeholder={t("reader.notePlaceholder", "写下你的想法...")}
              autoFocus
            />
          </View>
          <View style={s.actions}>
            <TouchableOpacity style={s.cancelBtn} onPress={onCancel}>
              <Text style={s.cancelText}>{t("common.cancel", "取消")}</Text>
            </TouchableOpacity>
            <TouchableOpacity style={s.saveBtn} onPress={() => onSave(content)}>
              <Text style={s.saveText}>{t("common.save", "保存")}</Text>
            </TouchableOpacity>
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const makeStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    overlay: {
      flex: 1,
      justifyContent: "flex-end",
      backgroundColor: "rgba(0,0,0,0.5)",
    },
    modal: {
      backgroundColor: colors.card,
      borderTopLeftRadius: radius.xxl,
      borderTopRightRadius: radius.xxl,
      padding: spacing.lg,
      maxHeight: "85%",
    },
    header: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      marginBottom: spacing.sm,
    },
    title: {
      fontSize: fs.lg,
      fontWeight: fw.semibold,
      color: colors.foreground,
    },
    closeBtn: {
      width: 32,
      height: 32,
      borderRadius: 16,
      alignItems: "center",
      justifyContent: "center",
      backgroundColor: colors.muted,
    },
    preview: {
      fontSize: fs.sm,
      color: colors.mutedForeground,
      marginBottom: spacing.md,
      fontStyle: "italic",
      lineHeight: 20,
      paddingHorizontal: spacing.sm,
      borderLeftWidth: 2,
      borderLeftColor: colors.primary,
    },
    editor: {
      height: 200,
      borderRadius: radius.lg,
      borderWidth: 1,
      borderColor: colors.border,
      overflow: "hidden",
    },
    actions: {
      flexDirection: "row",
      justifyContent: "flex-end",
      gap: spacing.md,
      marginTop: spacing.md,
    },
    cancelBtn: {
      paddingHorizontal: spacing.lg,
      paddingVertical: spacing.sm,
      borderRadius: radius.lg,
    },
    cancelText: {
      fontSize: fs.sm,
      fontWeight: fw.medium,
      color: colors.mutedForeground,
    },
    saveBtn: {
      paddingHorizontal: spacing.lg,
      paddingVertical: spacing.sm,
      borderRadius: radius.lg,
      backgroundColor: colors.primary,
    },
    saveText: {
      fontSize: fs.sm,
      fontWeight: fw.medium,
      color: colors.primaryForeground,
    },
  });
