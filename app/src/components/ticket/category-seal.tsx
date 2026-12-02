import { categoryKey } from "@/lib/category";
import { Tip } from "@/components/ui/tooltip";

// 小方章 CategorySeal（.ui/components.md）：14 × 14 的分类色方块叠同分类花纹；悬停显示分类名。
// 用在详情头部服务名前、拼图图例、「无法折算」等标签前。不用竖条色带表达分类。

export function CategorySeal({ category }: { category: string | null }) {
  const name = category ?? "未分类";
  return (
    <Tip content={name}>
      <span
        role="img"
        aria-label={`分类：${name}`}
        className="seal"
        data-cat={categoryKey(category)}
      />
    </Tip>
  );
}
