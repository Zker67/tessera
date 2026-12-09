import { useState } from "react";
import { cn } from "cn";

// 服务图标（.ui/components.md「服务图标与品牌色」）：优先用预设图标 /presets/<icon_key>.webp；
// 没有图标或加载失败时，用品牌色底 + 服务名首字；都没有时退回纸面底 + 墨色首字（与旧票根一致）。
// 品牌色是数据而不是 token，只用于这枚小图标的底色，文字颜色按亮度在墨 / 纸之间选，保证对比度。

const sizes = {
  /** 日历格（18px） */
  xs: "size-[18px] rounded-[5px] text-[10px]",
  /** 排行、明细（28px） */
  sm: "size-7 rounded-[8px] text-[13px]",
  /** 票根、详情（34px） */
  md: "size-[34px] rounded-[9px] text-[15px]",
  /** 预设选择器（40px） */
  lg: "size-10 rounded-[10px] text-[17px]",
};

export type ServiceIconSize = keyof typeof sizes;

const BASE = import.meta.env.BASE_URL ?? "/";

/** 预设图标的地址。 */
export function presetIconUrl(key: string): string {
  return `${BASE.endsWith("/") ? BASE : `${BASE}/`}presets/${key}.webp`;
}

const HEX = /^#([0-9a-f]{6})$/i;

/** 品牌色上的文字用墨色还是纸色：按相对亮度选对比度更高的一个。 */
export function inkOn(color: string): "var(--ink-on-brand-dark)" | "var(--ink-on-brand-light)" {
  const m = HEX.exec(color);
  if (!m) return "var(--ink-on-brand-dark)";
  const n = Number.parseInt(m[1] ?? "000000", 16);
  const channel = (v: number) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  const lum =
    0.2126 * channel((n >> 16) & 255) +
    0.7152 * channel((n >> 8) & 255) +
    0.0722 * channel(n & 255);
  // 与纸色（L≈0.90）和墨色（L≈0.02）的对比度谁高用谁
  return (0.9 + 0.05) / (lum + 0.05) >= (lum + 0.05) / (0.02 + 0.05)
    ? "var(--ink-on-brand-light)"
    : "var(--ink-on-brand-dark)";
}

export function ServiceIcon({
  name,
  iconKey,
  brandColor,
  size = "md",
  className,
  muted,
}: {
  name: string;
  iconKey?: string | null;
  brandColor?: string | null;
  size?: ServiceIconSize;
  className?: string;
  /** 已结束等弱化状态：图标去色 */
  muted?: boolean;
}) {
  const [failed, setFailed] = useState<string | null>(null);
  const initial = Array.from(name.trim())[0]?.toUpperCase() ?? "?";
  const showImage = !!iconKey && failed !== iconKey;
  const color = brandColor && HEX.test(brandColor) ? brandColor : null;
  return (
    <span
      aria-hidden
      className={cn(
        "svc-icon grid flex-none place-items-center overflow-hidden font-bold select-none",
        sizes[size],
        !showImage && !color && "bg-sunk text-ink",
        muted && "grayscale opacity-60",
        className,
      )}
      style={!showImage && color ? { background: color, color: inkOn(color) } : undefined}
    >
      {showImage ? (
        <img
          src={presetIconUrl(iconKey)}
          alt=""
          loading="lazy"
          decoding="async"
          draggable={false}
          className="size-full object-cover"
          onError={() => setFailed(iconKey)}
        />
      ) : (
        initial
      )}
    </span>
  );
}

/**
 * 列表里的服务标识（票根、近期事件、搜索结果、子订阅）：有预设图标或品牌色时用服务图标，
 * 否则是首字母方块。尺寸和圆角由 .t-mark 决定，各处统一用这一个组件，免得有的地方漏了图标。
 */
export function ServiceMark({
  name,
  iconKey,
  brandColor,
  muted,
}: {
  name: string;
  iconKey?: string | null;
  brandColor?: string | null;
  muted?: boolean;
}) {
  if (iconKey || brandColor) {
    return (
      <ServiceIcon
        name={name}
        iconKey={iconKey}
        brandColor={brandColor}
        muted={muted}
        className="t-mark"
      />
    );
  }
  return (
    <span className="t-mark" aria-hidden>
      {Array.from(name.trim())[0]?.toUpperCase() ?? "?"}
    </span>
  );
}
