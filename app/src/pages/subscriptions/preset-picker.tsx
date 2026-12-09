import { useMemo, useState } from "react";
import { cn } from "cn";
import { FilePlus2, LayoutGrid, Plus, Sparkles } from "lucide-react";
import { ServiceIcon } from "@/components/service-icon/service-icon";
import { Chips } from "@/components/ui/chips";
import { SearchInput } from "@/components/ui/input";
import { Modal } from "@/components/ui/modal";
import { Skeleton } from "@/components/ui/skeleton";
import { usePresets, useServices } from "@/lib/queries";
import { looseMatch } from "@/lib/search";
import type { Preset, Service } from "@/lib/types";
import { filterPresets, presetPriceText } from "./presets";

// 新建订阅第一步：选预设（Subnook PresetPickerScreen）。顶部搜索（名称、别名、分类），分类胶囊快跳，
// 预设网格显示图标、名称、参考价；已有服务排在最前面（给同一服务建第二个账号的订阅），
// 最后是「自定义」。选中后进入表单并预填；预设只是模板，保存后与预设没有联动。

export type PresetChoice =
  | { kind: "preset"; preset: Preset }
  | { kind: "service"; service: Service }
  | { kind: "blank"; name?: string };

export function PresetPicker({
  open,
  onOpenChange,
  onChoose,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onChoose: (choice: PresetChoice) => void;
}) {
  const catalog = usePresets();
  const services = useServices();
  const [q, setQ] = useState("");
  const [category, setCategory] = useState("all");

  const presets = useMemo(
    () => (catalog.data ? filterPresets(catalog.data, q, category) : []),
    [catalog.data, q, category],
  );
  const existing = useMemo(() => {
    if (category !== "all") return [];
    const all = (services.data ?? []).filter((s) => !s.archived_at);
    const query = q.trim();
    return (query ? all.filter((s) => looseMatch([s.name, ...s.tags], query)) : all).slice(0, 8);
  }, [services.data, q, category]);

  const chips = [
    { value: "all", label: "全部", icon: LayoutGrid },
    ...(catalog.data?.categories ?? []).map((c) => ({
      value: c.key,
      label: c.label,
      count: catalog.data?.presets.filter((p) => p.category === c.key).length,
    })),
  ];

  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      title="新建订阅"
      icon={Plus}
      size="lg"
      height="full"
      onClosed={() => {
        setQ("");
        setCategory("all");
      }}
    >
      <div className="grid gap-3">
        <SearchInput
          value={q}
          onValueChange={setQ}
          placeholder="搜索服务或层级，例如 Claude、Max、网盘"
          autoFocus
          aria-label="搜索预设"
        />
        <Chips
          value={category}
          onValueChange={setCategory}
          options={chips}
          aria-label="预设分类"
          className="-mx-1"
        />

        {existing.length > 0 && (
          <section className="grid gap-1.5" aria-label="已有服务">
            <p className="text-[12.5px] text-ink-3">已有服务</p>
            <div className="grid grid-cols-2 gap-1.5 desk:grid-cols-4">
              {existing.map((s) => (
                <Tile
                  key={s.id}
                  name={s.name}
                  iconKey={s.icon_key}
                  brandColor={s.brand_color}
                  detail="再建一个订阅"
                  onClick={() => onChoose({ kind: "service", service: s })}
                />
              ))}
            </div>
          </section>
        )}

        <section className="grid gap-1.5" aria-label="预设">
          <p className="flex items-center gap-1.5 text-[12.5px] text-ink-3">
            <Sparkles aria-hidden className="size-3.5" />
            预设 {catalog.data ? presets.length : ""}
          </p>
          {catalog.isPending ? (
            <div className="grid grid-cols-2 gap-1.5 desk:grid-cols-4">
              {Array.from({ length: 8 }, (_, i) => (
                <Skeleton key={i} className="h-[58px] rounded-[12px]" />
              ))}
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-1.5 desk:grid-cols-4">
              {presets.map((p) => (
                <Tile
                  key={p.key}
                  name={p.name}
                  iconKey={p.has_icon ? p.key : null}
                  brandColor={p.brand_color}
                  detail={presetPriceText(p)}
                  onClick={() => onChoose({ kind: "preset", preset: p })}
                />
              ))}
              <button
                type="button"
                onClick={() => onChoose({ kind: "blank", name: q.trim() || undefined })}
                className="flex min-h-[58px] items-center gap-2.5 rounded-[12px] border border-dashed border-line px-3 text-left text-[14px] text-ink-2 hover:border-ink-3 hover:text-ink focus-visible:outline-2 focus-visible:outline-ink"
              >
                <FilePlus2 aria-hidden className="size-5 shrink-0" />
                <span className="min-w-0 truncate">
                  {q.trim() ? `自定义「${q.trim()}」` : "自定义"}
                </span>
              </button>
            </div>
          )}
        </section>
      </div>
    </Modal>
  );
}

function Tile({
  name,
  iconKey,
  brandColor,
  detail,
  onClick,
}: {
  name: string;
  iconKey: string | null;
  brandColor: string | null;
  detail: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "flex min-h-[58px] min-w-0 items-center gap-2.5 rounded-[12px] bg-sunk px-2.5 text-left",
        "transition-colors duration-120 ease-ui hover:bg-sel focus-visible:outline-2 focus-visible:outline-ink",
      )}
    >
      <ServiceIcon name={name} iconKey={iconKey} brandColor={brandColor} size="lg" />
      <span className="grid min-w-0">
        <span className="truncate text-[14px] font-[550]">{name}</span>
        <span className="num truncate text-[12.5px] text-ink-3">{detail}</span>
      </span>
    </button>
  );
}
