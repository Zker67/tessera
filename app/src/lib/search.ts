// 宽松匹配（zker67-ui-way「搜索要求精确匹配」）：忽略空格、大小写、全角半角和常见标点；
// 搜索词按空格拆开，每一段都要出现在文本里。只用于本地列表；订阅搜索由服务端的 q 参数完成。

const PUNCT = /[\s\-_·•.・,，。、/|:：;；'"“”‘’`()（）[\]【】{}<>《》!！?？~～+]+/g;

/** 归一化：全角转半角、小写、去掉空格和标点。 */
export function normalizeText(text: string): string {
  return text.normalize("NFKC").toLowerCase().replace(PUNCT, "");
}

/** 文本（可以是多段）是否匹配搜索词；搜索词为空时总是匹配。 */
export function looseMatch(text: string | (string | null | undefined)[], query: string): boolean {
  const terms = query.normalize("NFKC").split(/\s+/).map(normalizeText).filter(Boolean);
  if (terms.length === 0) return true;
  const haystack = normalizeText(Array.isArray(text) ? text.filter(Boolean).join(" ") : text);
  return terms.every((t) => haystack.includes(t));
}
