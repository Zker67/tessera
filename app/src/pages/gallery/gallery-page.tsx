import { useState, type ReactNode } from "react";
import {
  Archive,
  BellRing,
  Check,
  CircleAlert,
  Copy,
  Ellipsis,
  Pencil,
  Plus,
  Search,
  Server,
  Settings2,
  Trash2,
  Wallet,
} from "lucide-react";
import { CategorySeal } from "@/components/ticket/category-seal";
import { TicketCard, TicketSkeleton, TicketView } from "@/components/ticket/ticket-card";
import type { TicketMeter, TicketModel } from "@/components/ticket/ticket";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Chips } from "@/components/ui/chips";
import { CommandPalette, type CommandItem } from "@/components/ui/command";
import { ConfirmDialog, Dialog } from "@/components/ui/dialog";
import { EmptyState } from "@/components/ui/empty-state";
import { Field } from "@/components/ui/field";
import { IconButton } from "@/components/ui/icon-button";
import { Input, SearchInput } from "@/components/ui/input";
import { Kbd } from "@/components/ui/kbd";
import { ListRow } from "@/components/ui/list-row";
import { Menu } from "@/components/ui/menu";
import { Modal } from "@/components/ui/modal";
import { Segmented } from "@/components/ui/segmented";
import { Select } from "@/components/ui/select";
import { Sheet } from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import { Stepper } from "@/components/ui/stepper";
import { Switch } from "@/components/ui/switch";
import { notify } from "@/lib/toast";

// 组件陈列（只在开发时有，/gallery）：G5 写页面前在这里看组件的状态和交互。
// 数据全是虚构的。外观由用户在真实窗口里确认，不用截图判断。

const base: TicketModel = {
  id: "t1",
  name: "Lumen AI",
  plan: "Pro 月付",
  initial: "L",
  cat: "ai",
  categoryName: "AI 工具",
  tone: "normal",
  stamp: null,
  stub: { kind: "days", days: 12, event: "扣费" },
  event: { label: "扣费", date: "12-14" },
  price: "$20/月",
  renew: "on",
  pass: false,
  creditBased: false,
};

const SAMPLES: { ticket: TicketModel; meter?: TicketMeter | null }[] = [
  { ticket: base },
  {
    ticket: {
      ...base,
      id: "t2",
      name: "Northwind 云盘",
      plan: "2 TB 年付",
      initial: "N",
      cat: "storage",
      tone: "urgent",
      stub: { kind: "days", days: 2, event: "扣费" },
      event: { label: "扣费", date: "12-04" },
      price: "¥298/年",
    },
  },
  {
    ticket: {
      ...base,
      id: "t3",
      name: "Pixel Forge",
      plan: "试用",
      initial: "P",
      cat: "design",
      tone: "trial",
      stub: { kind: "days", days: 0, event: "到期" },
      event: { label: "到期", date: "12-02" },
      price: "价格未知",
    },
  },
  {
    ticket: {
      ...base,
      id: "t4",
      name: "Codex Cloud",
      plan: "积分包",
      initial: "C",
      cat: "dev",
      creditBased: true,
      pass: true,
      price: "$50/月",
    },
    meter: { kind: "level", value: "1,460", unit: "积分", ratio: 0.73, over: false, stale: false },
  },
  {
    ticket: {
      ...base,
      id: "t5",
      name: "Echo 音乐",
      plan: null,
      initial: "E",
      cat: "media",
      stamp: { kind: "review", text: "需核对" },
      stub: { kind: "unknown" },
      event: null,
      price: "¥15/月",
    },
    meter: { kind: "unknown", unit: "小时", stale: true },
  },
  {
    ticket: {
      ...base,
      id: "t6",
      name: "Relay VPN",
      plan: "季付",
      initial: "R",
      cat: "net",
      tone: "muted",
      stamp: { kind: "ended", text: "已到期" },
      stub: { kind: "ended", date: "11-20" },
      event: null,
      price: "$30/3 个月",
    },
    meter: { kind: "unlimited" },
  },
];

const DEMO_ITEMS: CommandItem[] = [
  {
    id: "a",
    label: "Lumen AI",
    detail: "Pro 月付",
    hint: "扣费 12-14 · $20/月",
    group: "订阅",
    onSelect: () => notify.info("打开 Lumen AI"),
  },
  {
    id: "b",
    label: "Northwind 云盘",
    detail: "2 TB 年付",
    hint: "扣费 12-04 · ¥298/年",
    group: "订阅",
    onSelect: () => notify.info("打开 Northwind 云盘"),
  },
  {
    id: "c",
    label: "提醒规则",
    icon: BellRing,
    group: "设置",
    onSelect: () => notify.info("打开提醒规则"),
  },
];

export function GalleryPage() {
  const [dialog, setDialog] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [sheet, setSheet] = useState(false);
  const [modal, setModal] = useState(false);
  const [palette, setPalette] = useState(false);
  const [query, setQuery] = useState("");
  const [text, setText] = useState("");
  const [currency, setCurrency] = useState<string | null>("USD");
  const [segment, setSegment] = useState<"overview" | "balance" | "payments">("overview");
  const [chip, setChip] = useState<"all" | "active" | "trial">("all");
  const [on, setOn] = useState(true);
  const [days, setDays] = useState(3);
  const [selected, setSelected] = useState("t1");

  const results = DEMO_ITEMS.filter(
    (i) => !query.trim() || i.label.toLowerCase().includes(query.trim().toLowerCase()),
  );

  return (
    <div className="h-dvh overflow-y-auto bg-bg">
      <div className="mx-auto grid max-w-[960px] gap-8 px-4 py-6 desk:px-8">
        <h1 className="text-[22px] font-semibold">组件</h1>

        <Block title="按钮">
          <Row>
            <Button variant="primary" icon={Plus}>
              新建
            </Button>
            <Button icon={Pencil}>编辑</Button>
            <Button variant="ghost" icon={Copy}>
              复制
            </Button>
            <Button variant="danger" icon={Trash2}>
              删除
            </Button>
            <Button variant="primary" pending>
              保存
            </Button>
            <Button disabled>不可用</Button>
          </Row>
          <Row>
            <IconButton icon={Settings2} label="设置" shortcut="Ctrl+," />
            <IconButton icon={Search} label="搜索" active />
            <Menu
              trigger={<IconButton icon={Ellipsis} label="更多" />}
              items={[
                { label: "编辑", icon: Pencil, onSelect: () => notify.info("编辑"), shortcut: "E" },
                { label: "复制", icon: Copy, onSelect: () => notify.info("复制") },
                {
                  label: "归档",
                  icon: Archive,
                  onSelect: () => notify.undo("已归档 Lumen AI", () => notify.info("已撤销")),
                },
                "separator",
                { label: "删除", icon: Trash2, tone: "danger", onSelect: () => setConfirm(true) },
              ]}
            />
            <Kbd>Ctrl</Kbd>
            <Kbd>K</Kbd>
          </Row>
        </Block>

        <Block title="提示（顶部正中）">
          <Row>
            <Button onClick={() => notify.success("已记录付款，下次扣费日改为 2027-01-31")}>
              成功
            </Button>
            <Button onClick={() => notify.error("访问密码不正确")}>失败</Button>
            <Button onClick={() => notify.info("已复制")}>说明</Button>
            <Button
              onClick={() =>
                notify.undo("已关闭续费（只改了本系统的记录）", () => notify.info("已撤销"))
              }
            >
              带撤销
            </Button>
          </Row>
        </Block>

        <Block title="输入">
          <div className="grid gap-4 desk:grid-cols-2">
            <SearchInput value={text} onValueChange={setText} />
            <Field
              label="服务地址"
              icon={Server}
              error={text === "x" ? "这个地址上不是 Tessera 服务" : null}
            >
              {(control) => <Input {...control} placeholder="https://tessera.example.net" />}
            </Field>
            <Field label="币种" icon={Wallet}>
              {(control) => (
                <Select
                  id={control.id}
                  value={currency}
                  onValueChange={setCurrency}
                  options={[
                    { value: "USD", label: "USD 美元" },
                    { value: "CNY", label: "CNY 人民币" },
                    { value: "EUR", label: "EUR 欧元" },
                  ]}
                />
              )}
            </Field>
            <Field label="提前提醒">
              {() => (
                <Stepper
                  aria-label="提前提醒天数"
                  value={days}
                  onValueChange={setDays}
                  min={0}
                  max={60}
                  format={(v) => (v === 0 ? "当天" : `${v} 天`)}
                  presets={[1, 3, 7, 14]}
                />
              )}
            </Field>
          </div>
          <Row>
            <Segmented
              aria-label="分段"
              value={segment}
              onValueChange={setSegment}
              options={[
                { value: "overview", label: "概况" },
                { value: "balance", label: "权益与余额" },
                { value: "payments", label: "付款" },
              ]}
              className="w-full max-w-[420px]"
            />
            <Switch checked={on} onCheckedChange={setOn} aria-label="自动续费" />
          </Row>
          <Chips
            aria-label="筛选"
            value={chip}
            onValueChange={setChip}
            options={[
              { value: "all", label: "全部", count: 12 },
              { value: "active", label: "使用中", count: 9 },
              { value: "trial", label: "试用", count: 1 },
            ]}
          />
          <Row>
            <Badge tone="ok" icon={Check}>
              可用
            </Badge>
            <Badge tone="warn">待激活</Badge>
            <Badge tone="bad" icon={CircleAlert}>
              需核对
            </Badge>
            <Badge>已归档</Badge>
            <CategorySeal category="AI 工具" />
            <CategorySeal category="影音" />
          </Row>
        </Block>

        <Block title="弹层">
          <Row>
            <Button onClick={() => setDialog(true)}>对话框</Button>
            <Button onClick={() => setSheet(true)}>底部面板</Button>
            <Button onClick={() => setModal(true)}>随布局切换</Button>
            <Button variant="danger" onClick={() => setConfirm(true)}>
              确认删除
            </Button>
            <Button icon={Search} onClick={() => setPalette(true)}>
              搜索面板
            </Button>
          </Row>
        </Block>

        <Block title="票根">
          <div className="grid gap-3 desk:grid-cols-2">
            {SAMPLES.map(({ ticket, meter }) => (
              <TicketCard
                key={ticket.id}
                ticket={ticket}
                meter={meter}
                selected={selected === ticket.id}
                onClick={() => setSelected(ticket.id)}
              />
            ))}
            <TicketCard ticket={{ ...base, id: "t7", creditBased: true }} meterLoading />
            <TicketSkeleton />
            <TicketView ticket={base} />
          </div>
        </Block>

        <Block title="状态">
          <div className="grid gap-3 desk:grid-cols-2">
            <div className="grid gap-2 rounded-[16px] bg-card p-4">
              <Skeleton className="h-4 w-1/3" />
              <Skeleton className="h-3 w-2/3" />
              <Skeleton className="h-3 w-1/2" />
            </div>
            <EmptyState
              icon={Search}
              text="没有符合条件的订阅"
              action={{ label: "清除筛选", variant: "secondary", onClick: () => {} }}
            />
            <div className="grid rounded-[16px] bg-card p-1">
              <ListRow
                icon={Server}
                title="服务器"
                status="tessera.example.net"
                trailing={<Badge tone="ok">已连接</Badge>}
              />
              <ListRow
                icon={BellRing}
                title="提醒规则"
                status="3 条"
                onClick={() => notify.info("打开提醒规则")}
              />
            </div>
          </div>
        </Block>
      </div>

      <Dialog
        open={dialog}
        onOpenChange={setDialog}
        title="编辑订阅"
        icon={Pencil}
        footer={
          <>
            <Button onClick={() => setDialog(false)}>取消</Button>
            <Button variant="primary" icon={Check} onClick={() => setDialog(false)}>
              保存
            </Button>
          </>
        }
      >
        <LongText />
      </Dialog>
      <Sheet
        open={sheet}
        onOpenChange={setSheet}
        title="记录付款"
        icon={Wallet}
        footer={
          <Button variant="primary" icon={Check} block onClick={() => setSheet(false)}>
            保存
          </Button>
        }
      >
        <LongText />
      </Sheet>
      <Modal open={modal} onOpenChange={setModal} title="新建订阅" icon={Plus} height="full">
        <LongText />
      </Modal>
      <ConfirmDialog
        open={confirm}
        onOpenChange={setConfirm}
        title="删除 Lumen AI？"
        consequence="付款记录、余额和提醒会一起删除，不能撤销。只是不再使用的话，可以改为归档。"
        confirmLabel="删除"
        confirmIcon={Trash2}
        onConfirm={() => new Promise((resolve) => setTimeout(resolve, 600))}
        alternative={{
          label: "改为归档",
          icon: Archive,
          onSelect: () => notify.undo("已归档 Lumen AI", () => notify.info("已撤销")),
        }}
      />
      <CommandPalette
        open={palette}
        onOpenChange={setPalette}
        query={query}
        onQueryChange={setQuery}
        items={results}
        create={{ label: (q) => `新建订阅「${q}」`, onSelect: (q) => notify.info(`新建「${q}」`) }}
      />
    </div>
  );
}

function Block({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="grid gap-3">
      <h2 className="text-[13px] font-medium text-ink-3">{title}</h2>
      {children}
    </section>
  );
}

function Row({ children }: { children: ReactNode }) {
  return <div className="flex flex-wrap items-center gap-2">{children}</div>;
}

function LongText() {
  return (
    <div className="grid gap-3 text-[15px] text-ink-2 desk:text-[14px]">
      {Array.from({ length: 12 }, (_, i) => (
        <p key={i}>第 {i + 1} 段：弹层内容区单独滚动，滚到头也不会带动下面的页面。</p>
      ))}
    </div>
  );
}
