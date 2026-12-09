import { useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { ServiceMark } from "@/components/service-icon/service-icon";
import { Badge } from "@/components/ui/badge";
import { CommandPalette, type CommandItem } from "@/components/ui/command";
import { toTicket } from "@/components/ticket/ticket";
import { todayIso } from "@/lib/format";
import { useOverlay } from "@/lib/overlay";
import { serviceHint, useGlobalSearch } from "@/pages/search/search-data";

// 桌面的全局搜索（Ctrl+K）：分两组列出订阅和服务（名称、套餐、用途都能搜，匹配在服务端）；
// 回车打开：订阅进订阅页并选中，服务进资料页并选中。末尾固定「新建订阅「q」」，名字带进新建面板。

export function SearchPalette({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const [query, setQuery] = useState("");
  const navigate = useNavigate();
  const creating = useOverlay("new");
  const search = useGlobalSearch(query, open);
  const today = todayIso();

  const subItems: CommandItem[] = search.subscriptions.map((sub) => {
    const t = toTicket(sub, today);
    return {
      id: sub.id,
      group: "订阅",
      label: t.name,
      detail: t.plan ?? undefined,
      hint: t.event ? `${t.event.label} ${t.event.date}，${t.price}` : t.price,
      leading: <ServiceMark name={t.name} iconKey={t.iconKey} brandColor={t.brandColor} />,
      trailing: t.stamp && (
        <Badge tone={t.stamp.kind === "review" ? "bad" : "neutral"}>{t.stamp.text}</Badge>
      ),
      onSelect: () => void navigate({ to: "/subscriptions/$id", params: { id: sub.id } }),
    };
  });

  const serviceItems: CommandItem[] = search.services.map((r) => ({
    id: r.service.id,
    group: "服务",
    label: r.service.name,
    detail: r.service.category_name ?? undefined,
    hint: serviceHint(r),
    leading: (
      <ServiceMark
        name={r.service.name}
        iconKey={r.service.icon_key}
        brandColor={r.service.brand_color}
      />
    ),
    trailing: r.subscriptions.length ? (
      <Badge>{`${r.subscriptions.length} 个订阅`}</Badge>
    ) : undefined,
    onSelect: () =>
      void navigate({ to: "/library", search: { tab: "services", id: r.service.id } }),
  }));

  return (
    <CommandPalette
      open={open}
      onOpenChange={(next) => {
        onOpenChange(next);
        if (!next) setQuery("");
      }}
      query={query}
      onQueryChange={setQuery}
      items={[...subItems, ...serviceItems]}
      loading={search.loading}
      create={{ label: (q) => `新建订阅「${q}」`, onSelect: (q) => creating.show(q) }}
    />
  );
}
