import { describe, expect, it } from "vitest";
import { DICT_PACK_FILENAME, DICT_PACK_URL, dictPackDownloadUrls } from "../pack-meta";

describe("dictPackDownloadUrls", () => {
  it("没有镜像时只有官方地址", () => {
    expect(dictPackDownloadUrls()).toEqual([DICT_PACK_URL]);
    expect(dictPackDownloadUrls([])).toEqual([DICT_PACK_URL]);
    expect(DICT_PACK_URL.endsWith(`/${DICT_PACK_FILENAME}`)).toBe(true);
  });

  it("镜像排在官方地址前面，官方地址永远在最后", () => {
    const urls = dictPackDownloadUrls(["https://mirror.example.com/dict-v1"]);
    expect(urls).toHaveLength(2);
    expect(urls[0]).toBe(`https://mirror.example.com/dict-v1/${DICT_PACK_FILENAME}`);
    expect(urls[1]).toBe(DICT_PACK_URL);
  });

  it("去掉尾部斜杠、空白项和重复项", () => {
    const urls = dictPackDownloadUrls([
      " https://mirror.example.com/dict-v1/ ",
      "",
      "https://mirror.example.com/dict-v1",
    ]);
    expect(urls).toEqual([
      `https://mirror.example.com/dict-v1/${DICT_PACK_FILENAME}`,
      DICT_PACK_URL,
    ]);
  });
});
