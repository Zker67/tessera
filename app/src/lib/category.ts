// 分类 → 颜色与防伪纹（.ui/tokens.md「分类色与防伪纹」）。
// 分类是用户自己的数据，这里按名称对应到 8 套配色；没有指定配色的分类按「其他」处理。
// 颜色和花纹由 index.css 的 [data-cat] 提供，组件只需要设置 data-cat。

export type CategoryKey = "ai" | "dev" | "design" | "storage" | "media" | "net" | "eff" | "other";

const BY_NAME: Record<string, CategoryKey> = {
  ai工具: "ai",
  ai: "ai",
  开发: "dev",
  设计: "design",
  存储: "storage",
  影音: "media",
  网络: "net",
  效率: "eff",
  其他: "other",
};

/** 分类名对应的配色；忽略大小写和空格，例如「AI 工具」「ai工具」都算 AI 工具。 */
export function categoryKey(name: string | null | undefined): CategoryKey {
  if (!name) return "other";
  return BY_NAME[name.replace(/\s+/g, "").toLowerCase()] ?? "other";
}
