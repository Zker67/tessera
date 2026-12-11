import type { ReactNode } from "react";
import { useNavigate } from "@tanstack/react-router";
import {
  Banknote,
  CalendarClock,
  CalendarRange,
  ChevronRight,
  CircleAlert,
  FileText,
  Layers,
  Link2,
  Repeat,
  Tag,
} from "lucide-react";
import { Money } from "@/components/money/money";
import { ServiceMark } from "@/components/service-icon/service-icon";
import { CategorySeal } from "@/components/ticket/category-seal";
import { InfoTip } from "@/components/ui/info-tip";
import { Faint, Panel, PropList, type PropItem } from "@/components/ui/panel";
import { chargeAmountText } from "@/lib/charge";
import { cycleLabel, cycleSuffix } from "@/lib/cycle";
import { datePrecisionNote, formatFlexDate } from "@/lib/format";
import { fieldLabel, label } from "@/lib/labels";
import { promoText } from "@/lib/promo";
import { renews } from "@/lib/renewal";
import type { SubscriptionDetail } from "@/lib/types";

// 概况：价格与周期、状态与日期、归属、依据与备注；有需要核对的事项时最先显示。
// 只展示服务端给的值：月均、可用性、周期预览都来自服务端，界面不自己推算。未知写「未知」，不显示成 0。

function DateValue({ value, empty = "未知" }: { value: string | null; empty?: string }) {
  if (!value) return <Faint>{empty}</Faint>;
  const note = datePrecisionNote(value);
  return (
    <span className="num text-[16px]">
      {formatFlexDate(value)}
      {note && <span className="ml-1 font-sans text-[12px] text-ink-3">{note}</span>}
    </span>
  );
}

function Text({ value, empty = "未填写" }: { value: string | null | undefined; empty?: string }) {
  if (!value?.trim()) return <Faint>{empty}</Faint>;
  return (
    <span className="min-w-0 whitespace-pre-wrap text-left select-text [overflow-wrap:anywhere]">
      {value}
    </span>
  );
}

export function OverviewSection({ detail }: { detail: SubscriptionDetail }) {
  const sub = detail.subscription;
  const navigate = useNavigate();
  const m = sub.monthly_equivalent;
  const suffix = cycleSuffix(sub.billing_cycle, sub.billing_cycle_months);
  const preview = detail.cycle_preview;
  const ended = sub.usage_status === "expired" || sub.usage_status === "revoked";
  const promo = promoText(sub.price_breakdown, suffix);
  // 自动续费和手动续费下一期都还要付钱；手动续费是自己去付，日期叫「付款」而不是「扣费」
  const renewing = renews(sub.renewal_mode);
  const payWord = sub.renewal_mode === "manual" ? "付款" : "扣费";

  const price: PropItem[] = [
    {
      key: "current",
      label: "当前价格",
      icon: Banknote,
      value: (
        <span className="inline-flex flex-col items-end gap-0.5">
          <Money
            amount={sub.current_price_amount}
            currency={sub.current_price_currency}
            suffix={suffix}
          />
          {/* 现价是怎么来的：原价划线 + 优惠幅度 */}
          {promo && (promo.regular || promo.discount) && (
            <span className="text-[12.5px] text-ink-3">
              {promo.regular && (
                <>
                  原价 <s className="num">{promo.regular}</s>
                </>
              )}
              {promo.regular && promo.discount && " · "}
              {promo.discount}
            </span>
          )}
        </span>
      ),
    },
    ...(sub.price_breakdown?.promo_end_at
      ? [
          {
            key: "promo",
            label: "优惠截止",
            hint: (
              <InfoTip
                content={`这一天之前按当前价格，这一天起按预计续费价格${payWord}`}
                label="优惠截止的说明"
              />
            ),
            value: (
              <span className="inline-flex flex-col items-end gap-0.5">
                <DateValue value={sub.promo_end_at} />
                <span className="text-[12.5px] text-ink-3">
                  {/* 不续费时优惠结束就不再付钱，不写「之后 $xx」免得误会 */}
                  {!renewing
                    ? `${label("renewal_mode", sub.renewal_mode)}，到这天不再扣费`
                    : sub.price_breakdown.promo_active
                      ? promo?.after
                      : `已结束 · ${promo?.after ?? ""}`}
                </span>
              </span>
            ),
          },
        ]
      : []),
    {
      key: "renewal",
      label: "预计续费价格",
      value: <Money amount={sub.renewal_price_amount} currency={sub.renewal_price_currency} />,
    },
    ...(sub.list_price_amount !== null
      ? [
          {
            key: "list",
            label: "参考标价",
            value: <Money amount={sub.list_price_amount} currency={sub.list_price_currency} />,
          },
        ]
      : []),
    {
      key: "monthly",
      label: "月均",
      hint: (
        <InfoTip
          content={`${label("monthly_basis", m.basis)}：${m.explanation}`}
          label="月均的依据"
        />
      ),
      value:
        m.basis === "included_in_parent" ? (
          <span>由权益包承担</span>
        ) : m.amount === null ? (
          <Faint>{label("monthly_basis", m.basis)}</Faint>
        ) : (
          <Money amount={m.amount} currency={m.currency} suffix="/月" />
        ),
    },
    {
      key: "cycle",
      label: "计费周期",
      icon: Repeat,
      value: (
        <span>
          {cycleLabel(sub.billing_cycle, sub.billing_cycle_months)}
          {sub.cycle_anchor && (
            <span className="ml-1.5 text-ink-3">{label("cycle_anchor", sub.cycle_anchor)}</span>
          )}
        </span>
      ),
    },
    {
      key: "next",
      label: `下次${payWord}`,
      icon: CalendarClock,
      // 日期后面跟这一次的金额（服务端按优惠期取价，免费期写「免费」）
      value: (
        <span>
          <DateValue value={sub.next_charge_at} empty={renewing ? "未知" : "无"} />
          {chargeAmountText(sub.next_charge) && (
            <span className="ml-1.5 text-ink-3">{chargeAmountText(sub.next_charge)}</span>
          )}
        </span>
      ),
    },
    ...(preview
      ? [
          {
            key: "preview",
            label: `之后的${payWord}日`,
            hint: <InfoTip content={preview.note} label={`之后的${payWord}日的说明`} />,
            value: (
              <span className="flex flex-wrap justify-end gap-1">
                {preview.dates.map((d) => (
                  <span key={d} className="num rounded-[6px] bg-sunk px-1.5 text-[15px]">
                    {d}
                  </span>
                ))}
              </span>
            ),
          },
        ]
      : []),
    {
      key: "cancel",
      label: "取消截止",
      value: <DateValue value={sub.cancel_deadline} empty="未记录" />,
    },
  ];

  const status: PropItem[] = [
    { key: "usage", label: "使用状态", value: label("usage_status", sub.usage_status) },
    {
      key: "range",
      label: "有效期",
      icon: CalendarRange,
      value: (
        <span className="flex flex-wrap items-center justify-end gap-1">
          <DateValue value={sub.start_at} empty="开始未知" />
          <span className="text-ink-3">至</span>
          {sub.end_at ? (
            <DateValue value={sub.end_at} />
          ) : sub.validity_kind === "perpetual" ? (
            <span>明确长期有效</span>
          ) : (
            <Faint>{renewing && !ended ? "随续费延续" : "结束未知"}</Faint>
          )}
        </span>
      ),
    },
    {
      key: "renew",
      label: "续费方式",
      value: (
        <span className="flex flex-wrap items-center justify-end gap-1.5">
          {label("renewal_mode", sub.renewal_mode)}
          {sub.renewal_checked_at && (
            <Faint>
              核对于{" "}
              <span className="num text-[15px]">{formatFlexDate(sub.renewal_checked_at)}</span>
            </Faint>
          )}
        </span>
      ),
    },
    ...(sub.claim_deadline || sub.usage_status === "pending_claim"
      ? [{ key: "claim", label: "领取截止", value: <DateValue value={sub.claim_deadline} /> }]
      : []),
    ...(sub.activation_deadline || sub.usage_status === "pending_activation"
      ? [
          {
            key: "activation",
            label: "激活截止",
            value: <DateValue value={sub.activation_deadline} />,
          },
        ]
      : []),
    ...(sub.activated_at
      ? [{ key: "activated", label: "实际激活", value: <DateValue value={sub.activated_at} /> }]
      : []),
    { key: "validity", label: "有效期性质", value: label("validity_kind", sub.validity_kind) },
    {
      key: "basis",
      label: "可用性依据",
      block: true,
      value: <Text value={sub.availability_basis} />,
    },
  ];

  const owner: PropItem[] = [
    {
      key: "service",
      label: "服务",
      value: (
        <button
          type="button"
          onClick={() =>
            void navigate({ to: "/library", search: { tab: "services", id: sub.service.id } })
          }
          className="inline-flex items-center gap-1.5 rounded-[6px] hover:underline focus-visible:outline-2 focus-visible:outline-ink"
        >
          <CategorySeal category={sub.service.category_name} />
          {sub.service.name}
          <ChevronRight aria-hidden className="size-3.5 text-ink-3" />
        </button>
      ),
    },
    {
      key: "account",
      label: "账号",
      value: sub.account ? (
        <span>
          {sub.account.alias}
          {sub.account.workspace_name && (
            <span className="ml-1.5 text-ink-3">{sub.account.workspace_name}</span>
          )}
        </span>
      ) : (
        <Faint>未关联</Faint>
      ),
    },
    {
      key: "category",
      label: "分类",
      value: <Text value={sub.service.category_name} empty="未分类" />,
    },
    {
      key: "tags",
      label: "标签",
      icon: Tag,
      value: sub.service.tags.length ? (
        <span className="flex flex-wrap justify-end gap-1">
          {sub.service.tags.map((t) => (
            <span key={t} className="rounded-[6px] bg-sunk px-2 py-0.5 text-[13px]">
              {t}
            </span>
          ))}
        </span>
      ) : (
        <Faint>没有</Faint>
      ),
    },
    {
      key: "source",
      label: "获得方式",
      value: (
        <span>
          {label("source_type", sub.source_type)}
          {sub.source_name && <span className="ml-1.5 text-ink-3">{sub.source_name}</span>}
        </span>
      ),
    },
    { key: "credit", label: "是否积分制", value: label("credit_based", sub.credit_based) },
    ...(sub.parent
      ? [
          {
            key: "parent",
            label: "所属 Pass",
            icon: Layers,
            value: (
              <button
                type="button"
                onClick={() =>
                  void navigate({ to: "/subscriptions/$id", params: { id: sub.parent!.id } })
                }
                className="inline-flex items-center gap-1 rounded-[6px] hover:underline focus-visible:outline-2 focus-visible:outline-ink"
              >
                {sub.parent.title}
                <span className="text-ink-3">
                  {label("parent_dependency", sub.parent_dependency)}
                </span>
                <ChevronRight aria-hidden className="size-3.5 text-ink-3" />
              </button>
            ),
          },
        ]
      : []),
  ];

  const legacy = [
    ["legacy_status", sub.legacy_status],
    ["legacy_monthly_fee", sub.legacy_monthly_fee],
    ["legacy_actual_fee", sub.legacy_actual_fee],
    ["legacy_currency", sub.legacy_currency],
    ["legacy_rollover_months", sub.legacy_rollover_months],
    ["legacy_url", sub.legacy_url],
  ].filter(([, v]) => v) as [string, string][];

  const notes: PropItem[] = [
    {
      key: "status_basis",
      label: "状态依据",
      block: true,
      value: <Text value={sub.status_basis} />,
    },
    {
      key: "rule",
      label: "规则来源",
      icon: Link2,
      block: true,
      value: (
        <span className="grid gap-0.5">
          <Text value={sub.rule_source} />
          {sub.rule_checked_at && (
            <Faint>
              核对于 <span className="num text-[15px]">{formatFlexDate(sub.rule_checked_at)}</span>
            </Faint>
          )}
        </span>
      ),
    },
    { key: "notes", label: "备注", icon: FileText, block: true, value: <Text value={sub.notes} /> },
    ...legacy.map(([k, v]) => ({
      key: k,
      label: fieldLabel(k),
      value: <span className="select-text">{v}</span>,
    })),
  ];

  return (
    <div className="grid gap-3">
      {sub.attention.length > 0 && (
        <div className="flex gap-2.5 rounded-[12px] bg-yellow/25 px-3.5 py-3 text-[14px] desk:text-[13.5px]">
          <CircleAlert aria-hidden className="mt-0.5 size-4 shrink-0" />
          <ul className="grid gap-1">
            {sub.attention.map((a) => (
              <li key={a.code}>{a.message}</li>
            ))}
          </ul>
        </div>
      )}
      <div className="grid gap-3 desk:grid-cols-2 desk:items-start">
        <Panel title="价格与周期" icon={Banknote}>
          <PropList items={price} />
        </Panel>
        <Panel title="状态与日期" icon={CalendarRange}>
          <PropList items={status} />
        </Panel>
        <Panel title="归属" icon={Layers}>
          <PropList items={owner} />
        </Panel>
        <Panel title="依据与备注" icon={FileText}>
          <PropList items={notes} />
        </Panel>
      </div>
      {detail.children.length > 0 && (
        <Panel title="包含" icon={Layers} count={detail.children.length}>
          <MiniList
            items={detail.children.map((c) => ({
              id: c.id,
              title: c.title,
              detail: label("parent_dependency", c.parent_dependency),
              trailing: label("availability", c.availability),
              serviceName: c.service_name,
              iconKey: c.icon_key,
              brandColor: c.brand_color,
            }))}
          />
        </Panel>
      )}
    </div>
  );
}

/** 关联订阅的小行（包含的子服务、所属 Pass）：点开进入那个订阅。 */
export function MiniList({
  items,
}: {
  items: {
    id: string;
    title: string;
    detail?: string;
    trailing?: ReactNode;
    serviceName?: string;
    iconKey?: string | null;
    brandColor?: string | null;
  }[];
}) {
  const navigate = useNavigate();
  return (
    <ul className="grid gap-1.5">
      {items.map((item) => (
        <li key={item.id}>
          <button
            type="button"
            onClick={() => void navigate({ to: "/subscriptions/$id", params: { id: item.id } })}
            className="flex min-h-12 w-full items-center gap-2.5 rounded-[12px] border border-line px-3 text-left transition-colors duration-120 ease-ui hover:border-ink-3 focus-visible:outline-2 focus-visible:outline-ink"
          >
            <ServiceMark
              name={item.serviceName ?? item.title}
              iconKey={item.iconKey}
              brandColor={item.brandColor}
            />
            <span className="min-w-0 flex-1 truncate text-[14.5px] font-medium desk:text-[14px]">
              {item.title}
              {item.detail && <span className="ml-1.5 font-normal text-ink-3">{item.detail}</span>}
            </span>
            {item.trailing && (
              <span className="shrink-0 text-[13px] text-ink-2">{item.trailing}</span>
            )}
            <ChevronRight aria-hidden className="size-4 shrink-0 text-ink-3" />
          </button>
        </li>
      ))}
    </ul>
  );
}
