import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { cn } from "cn";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { CircleHelp, Coins, Layers } from "lucide-react";
import { Tip } from "@/components/ui/tooltip";
import { compactMoney } from "@/lib/format";
import { motionTokens, stagger } from "@/lib/motion";
import type { CategoryKey } from "@/lib/category";
import { UNKNOWN_CURRENCY, type MosaicBlock, type MosaicRest } from "./mosaic-data";
import { squarify } from "./treemap";

// 月均拼图 SpendMosaic（.ui/components.md「月均拼图」，记忆点之一）：每个币种一块，
// 色块面积 = 月均金额，颜色 = 分类色，叠同分类花纹；大色块写服务名和月均，小色块只写首字母，
// 完整信息在 tooltip 和读屏标签里。点色块打开订阅。
// 动效：每次启动第一次出现时色块从中心依次放大（每块 30ms，总长不超过 400ms）；
// 之后数据变化时色块平滑移到新位置（slow），中途再变也从当前位置接着过渡。

/** 虚拟画布：宽固定，高按块的大小决定；坐标换算成百分比，随容器缩放。 */
const W = 400;

/** 本次启动是否已经播放过入场。 */
let introPlayed = false;

function currencyName(code: string) {
  return code === UNKNOWN_CURRENCY ? "币种未知" : code;
}

export interface SpendMosaicProps {
  block: MosaicBlock;
  /** 画布高度（虚拟单位，宽为 400） */
  height?: number;
  onOpen: (subscriptionId: string) => void;
  className?: string;
}

export function SpendMosaic({ block, height = 250, onOpen, className }: SpendMosaicProps) {
  const reduced = useReducedMotion();
  const [intro] = useState(() => !introPlayed);
  useEffect(() => {
    introPlayed = true;
  }, []);
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => setWidth(entry?.contentRect.width ?? 0));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const H = height;
  const rects = squarify(
    block.tiles.map((t) => ({ id: t.id, value: t.weight })),
    W,
    H,
  );
  const byId = new Map(block.tiles.map((t) => [t.id, t]));
  const scale = width > 0 ? width / W : 1;
  const cur = block.currency === UNKNOWN_CURRENCY ? null : block.currency;

  return (
    <figure className={cn("m-0 grid min-w-0 gap-2", className)}>
      <figcaption className="flex items-baseline justify-between gap-3">
        <span className="flex items-center gap-1.5 text-[13px] font-[650] text-ink-2">
          <Coins aria-hidden className="size-4" />
          {currencyName(block.currency)}
        </span>
        {block.total !== null && (
          <span className="num text-[20px] font-[650] whitespace-nowrap">
            {compactMoney(block.total, cur)}
            <small className="ml-0.5 font-sans text-[12px] font-medium text-ink-3">/月</small>
          </span>
        )}
      </figcaption>
      <div
        ref={ref}
        className="mosaic"
        style={{ aspectRatio: `${W} / ${H}` }}
        role="list"
        aria-label={`${currencyName(block.currency)} 月均拼图`}
      >
        <div className="mosaic-area">
          <AnimatePresence initial={intro && !reduced}>
            {rects.map((r, i) => {
              const tile = byId.get(r.id)!;
              const px = { w: r.w * scale, h: r.h * scale };
              const big = px.w >= 84 && px.h >= 54;
              const small = !big && px.w >= 30 && px.h >= 28;
              const money = `${compactMoney(tile.amount, cur)}/月`;
              const pos = {
                left: `${(r.x / W) * 100}%`,
                top: `${(r.y / H) * 100}%`,
                width: `${(r.w / W) * 100}%`,
                height: `${(r.h / H) * 100}%`,
              };
              return (
                <Tip
                  key={r.id}
                  side="top"
                  content={
                    <span className="grid gap-0.5">
                      <span>
                        {tile.name}
                        {tile.plan ? ` ${tile.plan}` : ""} {money}
                      </span>
                      <span className="opacity-75">{tile.basisLabel}</span>
                    </span>
                  }
                >
                  <motion.button
                    type="button"
                    role="listitem"
                    data-cat={tile.cat as CategoryKey}
                    data-legacy={tile.legacy || undefined}
                    aria-label={`${tile.name} ${money} ${tile.basisLabel}`}
                    className="mosaic-tile"
                    initial={{ ...pos, scale: 0, opacity: 0 }}
                    animate={{ ...pos, scale: 1, opacity: 1 }}
                    exit={{ opacity: 0, scale: 0.9 }}
                    transition={{
                      ...motionTokens.slow,
                      scale: { ...motionTokens.slow, delay: stagger(i, rects.length) },
                      opacity: { ...motionTokens.base, delay: stagger(i, rects.length) },
                    }}
                    onClick={() => onOpen(tile.id)}
                  >
                    <span className="mt-face">
                      {big && (
                        <>
                          <span className="mt-name">{tile.name}</span>
                          <span className="mt-amount">{compactMoney(tile.amount, cur)}</span>
                        </>
                      )}
                      {small && (
                        <span className="mt-initial" aria-hidden>
                          {Array.from(tile.name.trim())[0]?.toUpperCase()}
                        </span>
                      )}
                    </span>
                  </motion.button>
                </Tip>
              );
            })}
          </AnimatePresence>
        </div>
      </div>
    </figure>
  );
}

/** 图例：拼图里出现的分类（小方章 + 分类名）；有原台账估算的色块时加一项斜纹。 */
export function MosaicLegend({ blocks }: { blocks: MosaicBlock[] }) {
  const cats = new Map<string, { cat: CategoryKey; name: string }>();
  let legacy = false;
  for (const b of blocks) {
    for (const t of b.tiles) {
      const name = t.categoryName ?? "未分类";
      if (!cats.has(name)) cats.set(name, { cat: t.cat, name });
      legacy ||= t.legacy;
    }
  }
  if (cats.size === 0) return null;
  return (
    <ul className="flex flex-wrap gap-x-3.5 gap-y-1.5 text-[12.5px] text-ink-2">
      {[...cats.values()].map((c) => (
        <li key={c.name} className="flex items-center gap-1.5" data-cat={c.cat}>
          <span className="seal" aria-hidden />
          {c.name}
        </li>
      ))}
      {legacy && (
        <li>
          <Tip content="按原台账月费用估算" side="top">
            <span tabIndex={0} className="flex items-center gap-1.5 rounded-[4px]">
              <span className="mosaic-hatch" aria-hidden />
              原台账估算
            </span>
          </Tip>
        </li>
      )}
    </ul>
  );
}

/** 不进拼图的两类：「无法折算」和「由权益包承担」，各一行，点小标签打开订阅。 */
export function MosaicRestRows({
  unknown,
  viaParent,
  onOpen,
}: {
  unknown: MosaicRest[];
  viaParent: MosaicRest[];
  onOpen: (id: string) => void;
}) {
  const rows = [
    { key: "unknown", icon: CircleHelp, title: "无法折算", items: unknown },
    { key: "parent", icon: Layers, title: "由权益包承担", items: viaParent },
  ].filter((r) => r.items.length > 0);
  if (rows.length === 0) return null;
  return (
    <div className="grid gap-2">
      {rows.map((row) => (
        <div key={row.key} className="flex flex-wrap items-center gap-1.5 text-[13px] text-ink-2">
          <span className="mr-1 flex items-center gap-1.5 whitespace-nowrap">
            <row.icon aria-hidden className="size-4" />
            {row.title}
            <span className="num text-[15px] text-ink">{row.items.length}</span>
          </span>
          {row.items.map((r) => (
            <Tip key={r.id} content={r.explanation} side="top">
              <button
                type="button"
                data-cat={r.cat}
                onClick={() => onOpen(r.id)}
                className="inline-flex h-11 items-center gap-2 rounded-[8px] border border-line bg-card pr-3 pl-2.5 text-[13px] text-ink transition-colors duration-120 ease-ui hover:border-ink-3 desk:h-8"
              >
                <span className="seal" aria-hidden />
                {r.name}
              </button>
            </Tip>
          ))}
        </div>
      ))}
    </div>
  );
}
