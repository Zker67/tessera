import { useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { Badge } from "@/components/ui/badge";
import { CommandPalette, type CommandItem } from "@/components/ui/command";
import { toTicket } from "@/components/ticket/ticket";
import { todayIso } from "@/lib/format";
import { useOverlay } from "@/lib/overlay";
import { useSubscriptionSearch } from "@/lib/subscriptions";

// 桌面的全局搜索（Ctrl+K）：按名称、套餐、用途搜订阅，回车打开详情；末尾是「新建订阅「q」」。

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
  const search = useSubscriptionSearch(query, open);
  const today = todayIso();

  const items: CommandItem[] = query.trim()
    ? (search.data ?? []).map((sub) => {
        const t = toTicket(sub, today);
        return {
          id: sub.id,
          label: t.name,
          detail: t.plan ?? undefined,
          hint: t.event ? `${t.event.label} ${t.event.date} · ${t.price}` : t.price,
          leading: (
            <span className="t-mark" aria-hidden>
              {t.initial}
            </span>
          ),
          trailing: t.stamp && (
            <Badge tone={t.stamp.kind === "review" ? "bad" : "neutral"}>{t.stamp.text}</Badge>
          ),
          onSelect: () => void navigate({ to: "/subscriptions/$id", params: { id: sub.id } }),
        };
      })
    : [];

  return (
    <CommandPalette
      open={open}
      onOpenChange={(next) => {
        onOpenChange(next);
        if (!next) setQuery("");
      }}
      query={query}
      onQueryChange={setQuery}
      items={items}
      loading={search.isFetching}
      create={{ label: (q) => `新建订阅「${q}」`, onSelect: (q) => creating.show(q) }}
    />
  );
}
