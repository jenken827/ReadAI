/**
 * 划词词典的数据类型。
 *
 * 数据来源只有两种，界面按来源分块展示（对齐墨水屏阅读器的「多词典并列」）：
 *
 * - `offline`：本地词典包（CC-CEDICT + 中文词典 + ECDICT），给拼音/音标、
 *   中文释义与英文释义，离线、毫秒级；
 * - `ai`：用户主动触发的一次性 AI 调用，补离线包缺的中文释义、词性、例句。
 *
 * 拼音优先取本地数据，AI 只在本地全无时兜底（多音字上模型错得很多）。
 */

export type DictSource = "offline" | "ai";

/** 划词结果分三类；`sentence` 不弹词典卡，退回翻译面板。 */
export type DictKind = "zh" | "en" | "sentence";

export interface DictExample {
  text: string;
  source?: string;
}

export interface DictEntry {
  term: string;
  source: DictSource;
  /** 带声调拼音，多读音用「；」分隔（如 `hǎo；hào`）。 */
  pinyin?: string;
  /** 拼音来源：本地注音词典 / 离线包 / AI 兜底。 */
  pinyinOrigin?: "local" | "offline" | "ai";
  /** 词性，如 `名` `动`。 */
  pos?: string[];
  /** 中文释义。 */
  defs?: string[];
  /** 英文释义/对应词，或英文词条的英文定义。 */
  en?: string[];
  /** 英文词条的音标（离线包给）。 */
  phonetic?: string;
  example?: DictExample;
}

export interface DictQuery {
  kind: DictKind;
  /** 规范化之后的词条。 */
  term: string;
  /** 原始选中文本（展示用）。 */
  raw: string;
  /** 选区所在文本块，仅用于消歧，不进缓存键。 */
  context: string;
}
