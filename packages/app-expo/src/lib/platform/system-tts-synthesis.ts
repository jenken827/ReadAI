import SystemTtsSynthesis, {
  isSystemTtsSynthesisAvailable,
} from "../../../modules/system-tts-synthesis";

/** Synthesis of one chunk normally takes well under a second; stop waiting eventually. */
const SYNTHESIS_TIMEOUT_MS = 20_000;

export function canUseSystemTtsSynthesis(): boolean {
  return isSystemTtsSynthesisAvailable();
}

export async function synthesizeSystemTtsToFile(
  text: string,
  options: {
    rate?: number;
    pitch?: number;
    language?: string;
    voice?: string;
  },
): Promise<string> {
  if (!canUseSystemTtsSynthesis()) {
    throw new Error("系统朗读不可用：本机未安装可用的语音引擎");
  }

  let timer: ReturnType<typeof setTimeout> | null = null;
  try {
    return await Promise.race([
      SystemTtsSynthesis.synthesizeToFile(text, options),
      new Promise<string>((_resolve, reject) => {
        timer = setTimeout(
          () => reject(new Error("系统朗读超时：本机语音引擎没有响应")),
          SYNTHESIS_TIMEOUT_MS,
        );
      }),
    ]);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(
      message.startsWith("系统朗读") ? message : `系统朗读失败：${message || "未知错误"}`,
    );
  } finally {
    if (timer) clearTimeout(timer);
  }
}
