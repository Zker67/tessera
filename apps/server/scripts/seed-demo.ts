// 演示数据：把 plans/2026-11-02-flutter-client/prototypes/data.js 里的虚构数据写进一个独立的演示库，
// 用于在 App 里看效果。所有写入都走 @tessera/core 的领域函数（与 REST / MCP 同一套校验和审计）。
//
// 用法（在 apps/server 下）：
//   pnpm run seed:demo            # 演示库不存在时创建
//   pnpm run seed:demo -- --reset # 删除已有演示库后重建
// 然后用演示库启动服务：TESSERA_DATA_DIR=data/demo pnpm start
//
// 安全约束：数据目录固定为 apps/server/data/demo/，不接受其他目录；已有数据时必须显式 --reset。
// 日期以"今天"为基准平移：原型里的"今天"是 2026-11-02，其余日期保持相对间隔。
import { existsSync, rmSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import {
  createCtx,
  createRecord,
  ensureDefaultReminderRules,
  openDatabase,
  recordBalance,
  updateSettings,
  type Actor,
  type Ctx,
} from "@tessera/core";

const SERVER_DIR = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const DEMO_DIR = resolve(SERVER_DIR, "data", "demo");
const DB_FILE = join(DEMO_DIR, "tessera.db");
const TIME_ZONE = "Asia/Shanghai";
const PROTOTYPE_TODAY = "2026-11-02";

const SEED_ACTOR: Actor = { channel: "system", id: "seed-demo", label: "演示数据" };

// ---------- 安全检查 ----------

function fail(message: string): never {
  console.error(`seed:demo 已中止：${message}`);
  process.exit(1);
}

function checkTarget(reset: boolean) {
  const envDir = process.env.TESSERA_DATA_DIR;
  if (envDir && resolve(SERVER_DIR, envDir) !== DEMO_DIR) {
    fail(
      `TESSERA_DATA_DIR=${envDir} 不是演示目录。演示数据只写入 ${relative(SERVER_DIR, DEMO_DIR)}${sep}，` +
        "请去掉该环境变量或设为 data/demo",
    );
  }
  if (!DEMO_DIR.endsWith(join("data", "demo"))) fail(`意外的演示目录 ${DEMO_DIR}`);
  if (existsSync(DB_FILE)) {
    if (!reset) fail(`${DB_FILE} 已存在。要重建演示库请加 --reset（会删除整个 data/demo 目录）`);
    try {
      rmSync(DEMO_DIR, { recursive: true, force: true });
    } catch (err) {
      fail(`无法删除旧的演示库（是否有服务正在使用它？）：${String(err)}`);
    }
  }
}

// ---------- 日期平移 ----------

const today = Temporal.Now.plainDateISO(TIME_ZONE);
const offsetDays = Temporal.PlainDate.from(PROTOTYPE_TODAY).until(today, {
  largestUnit: "days",
}).days;

function day(prototypeDate: string): string {
  return Temporal.PlainDate.from(prototypeDate).add({ days: offsetDays }).toString();
}

function addMonths(date: string, months: number): string {
  return Temporal.PlainDate.from(date).add({ months }).toString();
}

// ---------- 原型数据（节选自 prototypes/data.js，字段换成数据库枚举） ----------

type Cycle = "monthly" | "yearly" | "one_time" | "not_applicable" | "unknown";
type ValueKind = "measured" | "user_recorded" | "estimated";

interface DemoEntitlement {
  name: string;
  unit?: string;
  kind: "periodic" | "capacity" | "unlimited" | "unknown";
  grant?: number;
  refresh: "subscription_cycle" | "calendar_month" | "not_applicable" | "unknown";
  refreshAt?: string;
  rollover: "none" | "supported" | "unknown";
  rolloverMonths?: number;
  observations?: { value: number; kind: ValueKind; at: string; note?: string }[];
  batches?: {
    label: string;
    granted: number;
    remaining: number;
    grantedAt: string;
    expiresAt: string;
  }[];
}

interface DemoPayment {
  date: string;
  amount: string;
  currency: string;
  confirmation: "user_confirmed" | "trusted_record";
}

interface DemoSubscription {
  key: string;
  service: string;
  plan: string;
  account?: { alias: string; hint: string };
  category: string;
  tags: string[];
  usage: string;
  autoRenew: "on" | "off" | "not_applicable" | "unknown";
  source: "self_purchase" | "bundle_pass" | "gift" | "trial" | "unknown";
  price?: { amount?: string; currency?: string };
  cycle: Cycle;
  startAt?: string;
  endAt?: string;
  nextChargeAt?: string;
  cancelDeadline?: string;
  activationDeadline?: string;
  credit: "yes" | "no" | "unknown";
  parent?: string;
  legacy?: { monthlyFee: string; currency: string; url: string };
  entitlements?: DemoEntitlement[];
  links: { kind: "feature" | "manage" | "cancel"; label: string; url: string }[];
  useCases: string[];
  payments?: DemoPayment[];
  // 按月订阅：从这一天往前自动补 n 期付款（不早于开始日期）
  monthlyHistory?: { anchor: string; count: number };
  notes?: string;
}

const ACCOUNTS = {
  work: { alias: "工作账号", hint: "work@…" },
  me: { alias: "个人账号", hint: "me@…" },
  family: { alias: "家庭账号", hint: "家庭共享" },
};

const CATEGORIES = ["AI 工具", "开发", "设计", "存储", "影音", "网络", "效率"];

const SUBSCRIPTIONS: DemoSubscription[] = [
  {
    key: "lumen",
    service: "Lumen AI",
    plan: "Pro",
    account: ACCOUNTS.work,
    category: "AI 工具",
    tags: ["写作", "代码", "翻译"],
    usage: "active",
    autoRenew: "on",
    source: "self_purchase",
    price: { amount: "20.00", currency: "USD" },
    cycle: "monthly",
    startAt: "2025-03-05",
    nextChargeAt: "2026-11-05",
    credit: "yes",
    entitlements: [
      {
        name: "高级模型消息",
        unit: "条",
        kind: "periodic",
        grant: 2000,
        refresh: "subscription_cycle",
        refreshAt: "2026-11-05",
        rollover: "none",
        observations: [
          { value: 1820, kind: "measured", at: "2026-10-20" },
          { value: 1460, kind: "measured", at: "2026-11-01", note: "控制台用量页" },
        ],
      },
      {
        name: "图像生成",
        unit: "张",
        kind: "periodic",
        grant: 100,
        refresh: "subscription_cycle",
        refreshAt: "2026-11-05",
        rollover: "none",
        observations: [{ value: 38, kind: "user_recorded", at: "2026-10-28" }],
      },
    ],
    links: [
      { kind: "feature", label: "打开 Lumen", url: "https://lumen.example/app" },
      { kind: "manage", label: "账单", url: "https://lumen.example/billing" },
      { kind: "cancel", label: "取消续费", url: "https://lumen.example/billing/cancel" },
    ],
    useCases: ["长文写作与改写", "代码审查", "中英翻译"],
    monthlyHistory: { anchor: "2026-10-05", count: 6 },
  },
  {
    key: "northwind",
    service: "Northwind Dev Pass",
    plan: "年度 Pass",
    account: ACCOUNTS.me,
    category: "开发",
    tags: ["权益包"],
    usage: "active",
    autoRenew: "off",
    source: "bundle_pass",
    price: { amount: "199.00", currency: "USD" },
    cycle: "yearly",
    startAt: "2025-11-15",
    endAt: "2026-11-15",
    credit: "no",
    links: [
      { kind: "feature", label: "Pass 权益页", url: "https://northwind.example/pass" },
      { kind: "manage", label: "管理", url: "https://northwind.example/account" },
    ],
    useCases: ["一次领取多个开发工具"],
    payments: [
      { date: "2025-11-15", amount: "199.00", currency: "USD", confirmation: "user_confirmed" },
    ],
  },
  {
    key: "codewell",
    service: "Codewell Copilot",
    plan: "Pass 附带",
    account: ACCOUNTS.me,
    category: "开发",
    tags: ["代码"],
    usage: "active",
    autoRenew: "not_applicable",
    source: "bundle_pass",
    price: { amount: "0", currency: "USD" },
    cycle: "not_applicable",
    startAt: "2025-11-15",
    endAt: "2026-11-15",
    credit: "unknown",
    parent: "northwind",
    links: [
      { kind: "feature", label: "打开", url: "https://codewell.example" },
      { kind: "manage", label: "订阅设置", url: "https://codewell.example/settings/billing" },
    ],
    useCases: ["IDE 代码补全"],
  },
  {
    key: "framely",
    service: "Framely Design",
    plan: "Pro",
    account: ACCOUNTS.work,
    category: "设计",
    tags: ["UI", "原型"],
    usage: "active",
    autoRenew: "on",
    source: "self_purchase",
    price: { amount: "12.99", currency: "USD" },
    cycle: "monthly",
    startAt: "2025-01-28",
    nextChargeAt: "2026-11-28",
    credit: "no",
    entitlements: [
      {
        name: "编辑席位",
        unit: "席",
        kind: "capacity",
        grant: 1,
        refresh: "not_applicable",
        rollover: "none",
        observations: [{ value: 1, kind: "user_recorded", at: "2026-09-01" }],
      },
    ],
    links: [
      { kind: "feature", label: "打开 Framely", url: "https://framely.example" },
      { kind: "cancel", label: "取消", url: "https://framely.example/plan" },
    ],
    useCases: ["界面原型", "设计稿交付"],
    monthlyHistory: { anchor: "2026-10-28", count: 4 },
  },
  {
    key: "pixa",
    service: "Pixa Studio",
    plan: "Creator",
    account: ACCOUNTS.me,
    category: "AI 工具",
    tags: ["图像", "视频"],
    usage: "active",
    autoRenew: "on",
    source: "self_purchase",
    price: { amount: "30.00", currency: "USD" },
    cycle: "monthly",
    startAt: "2026-05-09",
    nextChargeAt: "2026-12-09",
    credit: "yes",
    entitlements: [
      {
        name: "生成积分",
        unit: "积分",
        kind: "periodic",
        grant: 3000,
        refresh: "subscription_cycle",
        refreshAt: "2026-12-09",
        rollover: "supported",
        rolloverMonths: 2,
        observations: [{ value: 4200, kind: "measured", at: "2026-11-02" }],
        batches: [
          {
            label: "上期滚存",
            granted: 3000,
            remaining: 1200,
            grantedAt: "2026-09-09",
            expiresAt: "2026-11-09",
          },
          {
            label: "本期发放",
            granted: 3000,
            remaining: 3000,
            grantedAt: "2026-11-09",
            expiresAt: "2027-01-09",
          },
        ],
      },
    ],
    links: [
      { kind: "feature", label: "打开 Pixa", url: "https://pixa.example" },
      { kind: "manage", label: "账单", url: "https://pixa.example/billing" },
      { kind: "cancel", label: "取消", url: "https://pixa.example/billing" },
    ],
    useCases: ["封面图", "短视频素材"],
    monthlyHistory: { anchor: "2026-10-09", count: 6 },
  },
  {
    key: "cloudnest",
    service: "Cloudnest",
    plan: "2TB",
    account: ACCOUNTS.family,
    category: "存储",
    tags: ["备份", "相册"],
    usage: "active",
    autoRenew: "on",
    source: "self_purchase",
    price: { amount: "68.00", currency: "CNY" },
    cycle: "monthly",
    startAt: "2023-02-12",
    nextChargeAt: "2026-11-12",
    credit: "no",
    entitlements: [
      {
        name: "存储空间",
        unit: "GB",
        kind: "capacity",
        grant: 2048,
        refresh: "not_applicable",
        rollover: "none",
        observations: [{ value: 1260, kind: "measured", at: "2026-10-30", note: "已用 788 GB" }],
      },
    ],
    links: [
      { kind: "feature", label: "打开网盘", url: "https://cloudnest.example" },
      { kind: "manage", label: "套餐", url: "https://cloudnest.example/plan" },
    ],
    useCases: ["手机相册备份", "家庭共享"],
    monthlyHistory: { anchor: "2026-10-12", count: 6 },
  },
  {
    key: "vexa",
    service: "Vexa Music",
    plan: "家庭版",
    account: ACCOUNTS.family,
    category: "影音",
    tags: ["音乐"],
    usage: "active",
    autoRenew: "on",
    source: "self_purchase",
    price: { amount: "15.00", currency: "CNY" },
    cycle: "monthly",
    startAt: "2022-08-18",
    nextChargeAt: "2026-11-18",
    credit: "no",
    entitlements: [
      {
        name: "家庭成员",
        unit: "人",
        kind: "capacity",
        grant: 6,
        refresh: "not_applicable",
        rollover: "none",
        observations: [{ value: 2, kind: "user_recorded", at: "2026-06-01", note: "已用 4 人" }],
      },
    ],
    links: [{ kind: "feature", label: "打开", url: "https://vexa.example" }],
    useCases: ["通勤听歌"],
    monthlyHistory: { anchor: "2026-10-18", count: 3 },
  },
  {
    key: "inkpad",
    service: "Inkpad Notes",
    plan: "年度会员",
    account: ACCOUNTS.me,
    category: "效率",
    tags: ["笔记"],
    usage: "active",
    autoRenew: "on",
    source: "self_purchase",
    price: { amount: "123.00", currency: "CNY" },
    cycle: "yearly",
    startAt: "2024-12-01",
    nextChargeAt: "2026-12-01",
    credit: "no",
    entitlements: [
      {
        name: "AI 摘要",
        unit: "次",
        kind: "unknown",
        refresh: "unknown",
        rollover: "unknown",
      },
    ],
    links: [
      { kind: "feature", label: "打开", url: "https://inkpad.example" },
      { kind: "manage", label: "会员", url: "https://inkpad.example/vip" },
    ],
    useCases: ["读书笔记", "会议记录"],
    payments: [
      { date: "2025-12-01", amount: "123.00", currency: "CNY", confirmation: "user_confirmed" },
    ],
  },
  {
    key: "quill",
    service: "Quill Writer",
    plan: "Pro 试用",
    account: ACCOUNTS.me,
    category: "AI 工具",
    tags: ["写作"],
    usage: "trial",
    autoRenew: "on",
    source: "trial",
    price: { amount: "12.00", currency: "USD" },
    cycle: "monthly",
    startAt: "2026-10-24",
    endAt: "2026-11-07",
    nextChargeAt: "2026-11-07",
    cancelDeadline: "2026-11-07",
    credit: "no",
    entitlements: [
      { name: "AI 改写", kind: "unlimited", refresh: "not_applicable", rollover: "none" },
    ],
    links: [
      { kind: "feature", label: "打开", url: "https://quill.example" },
      { kind: "cancel", label: "取消试用", url: "https://quill.example/account" },
    ],
    useCases: ["润色公众号文章"],
  },
  {
    key: "orbit",
    service: "Orbit VPN",
    plan: "两年码",
    category: "网络",
    tags: ["网络"],
    usage: "pending_activation",
    autoRenew: "not_applicable",
    source: "gift",
    cycle: "one_time",
    activationDeadline: "2026-11-20",
    credit: "no",
    links: [{ kind: "feature", label: "兑换页", url: "https://orbit.example/redeem" }],
    useCases: ["出差网络"],
    notes: "朋友赠送的兑换码，激活后两年有效",
  },
  {
    key: "tally",
    service: "Tally Sheets",
    plan: "Team",
    account: ACCOUNTS.work,
    category: "效率",
    tags: ["表格"],
    usage: "active",
    autoRenew: "unknown",
    source: "unknown",
    cycle: "unknown",
    startAt: "2024-04-01",
    endAt: "2026-10-01",
    credit: "no",
    legacy: { monthlyFee: "8.00", currency: "USD", url: "https://tally.example/team" },
    links: [],
    useCases: ["团队排期表"],
  },
  {
    key: "echo",
    service: "Echo Transcribe",
    plan: "Basic",
    account: ACCOUNTS.me,
    category: "AI 工具",
    tags: ["语音"],
    usage: "active",
    autoRenew: "on",
    source: "self_purchase",
    price: { currency: "USD" },
    cycle: "monthly",
    startAt: "2026-02-14",
    credit: "yes",
    entitlements: [
      {
        name: "转写时长",
        unit: "分钟",
        kind: "periodic",
        grant: 300,
        refresh: "calendar_month",
        refreshAt: "2026-12-01",
        rollover: "none",
        observations: [{ value: 95, kind: "estimated", at: "2026-09-10" }],
      },
    ],
    links: [{ kind: "feature", label: "打开", url: "https://echo.example" }],
    useCases: ["会议录音转文字"],
  },
  {
    key: "reel",
    service: "Reelbox",
    plan: "标准版",
    account: ACCOUNTS.family,
    category: "影音",
    tags: ["视频"],
    usage: "expired",
    autoRenew: "off",
    source: "self_purchase",
    price: { amount: "25.00", currency: "CNY" },
    cycle: "monthly",
    startAt: "2025-06-01",
    endAt: "2026-09-30",
    credit: "no",
    links: [{ kind: "feature", label: "打开", url: "https://reelbox.example" }],
    useCases: ["周末看剧"],
    monthlyHistory: { anchor: "2026-08-30", count: 3 },
  },
];

// ---------- 写入 ----------

function create(ctx: Ctx, type: string, data: Record<string, unknown>): string {
  return createRecord(ctx, type, data).id;
}

function paymentsOf(s: DemoSubscription): DemoPayment[] {
  const list = [...(s.payments ?? [])];
  if (s.monthlyHistory && s.price?.amount && s.price.currency) {
    for (let i = 0; i < s.monthlyHistory.count; i++) {
      const date = addMonths(s.monthlyHistory.anchor, -i);
      if (s.startAt && date < s.startAt) break;
      list.push({
        date,
        amount: s.price.amount,
        currency: s.price.currency,
        confirmation: i < 2 ? "user_confirmed" : "trusted_record",
      });
    }
  }
  return list;
}

function seed(ctx: Ctx) {
  updateSettings(ctx.db, { time_zone: TIME_ZONE, display_currency: "CNY" });
  ensureDefaultReminderRules(ctx);

  const categoryIds = new Map<string, string>();
  for (const name of CATEGORIES) categoryIds.set(name, create(ctx, "categories", { name }));

  const subIds = new Map<string, string>();
  const counts = {
    entitlements: 0,
    observations: 0,
    batches: 0,
    payments: 0,
    links: 0,
    useCases: 0,
  };

  for (const s of SUBSCRIPTIONS) {
    const serviceId = create(ctx, "services", {
      name: s.service,
      category_id: categoryIds.get(s.category),
      website_url: s.links.find((l) => l.kind === "feature")?.url,
      tags: s.tags,
    });
    const accountId = s.account
      ? create(ctx, "accounts", {
          service_id: serviceId,
          alias: s.account.alias,
          identifier_hint: s.account.hint,
        })
      : undefined;

    const finite = s.endAt !== undefined;
    const subId = create(ctx, "subscriptions", {
      service_id: serviceId,
      account_id: accountId,
      plan_name: s.plan,
      usage_status: s.usage,
      auto_renew: s.autoRenew,
      source_type: s.source,
      credit_based: s.credit,
      parent_subscription_id: s.parent ? subIds.get(s.parent) : undefined,
      parent_dependency: s.parent ? "depends_on_parent" : undefined,
      start_at: s.startAt && day(s.startAt),
      end_at: s.endAt && day(s.endAt),
      validity_kind: finite ? "finite" : s.cycle === "one_time" ? "unknown" : undefined,
      next_charge_at: s.nextChargeAt && day(s.nextChargeAt),
      cancel_deadline: s.cancelDeadline && day(s.cancelDeadline),
      activation_deadline: s.activationDeadline && day(s.activationDeadline),
      billing_cycle: s.cycle,
      current_price_amount: s.price?.amount,
      current_price_currency: s.price?.currency,
      legacy_monthly_fee: s.legacy?.monthlyFee,
      legacy_currency: s.legacy?.currency,
      legacy_url: s.legacy?.url,
      notes: s.notes,
    });
    subIds.set(s.key, subId);

    for (const e of s.entitlements ?? []) {
      const entId = create(ctx, "entitlements", {
        subscription_id: subId,
        name: e.name,
        unit: e.unit,
        kind: e.kind,
        grant_amount: e.grant,
        refresh_method: e.refresh,
        next_refresh_at: e.refreshAt && day(e.refreshAt),
        rollover: e.rollover,
        rollover_term_kind: e.rolloverMonths ? "fixed_duration" : undefined,
        rollover_months: e.rolloverMonths,
      });
      counts.entitlements++;
      for (const o of e.observations ?? []) {
        recordBalance(ctx, {
          entitlement_id: entId,
          value: o.value,
          value_kind: o.kind,
          observed_at: day(o.at),
          source_note: o.note,
        });
        counts.observations++;
      }
      for (const b of e.batches ?? []) {
        create(ctx, "credit_batches", {
          entitlement_id: entId,
          label: b.label,
          granted_amount: b.granted,
          remaining_amount: b.remaining,
          granted_at: day(b.grantedAt),
          expires_at: day(b.expiresAt),
          observed_at: today.toString(),
        });
        counts.batches++;
      }
    }

    for (const p of paymentsOf(s)) {
      const paidAt = day(p.date);
      if (paidAt > today.toString()) continue;
      create(ctx, "payments", {
        subscription_id: subId,
        kind: "payment",
        amount: p.amount,
        currency: p.currency,
        paid_at: paidAt,
        coverage_start: paidAt,
        coverage_end: Temporal.PlainDate.from(paidAt)
          .add(s.cycle === "yearly" ? { years: 1 } : { months: 1 })
          .subtract({ days: 1 })
          .toString(),
        confirmation: p.confirmation,
      });
      counts.payments++;
    }

    for (const l of s.links) {
      create(ctx, "links", { service_id: serviceId, ...l });
      counts.links++;
    }
    for (const title of s.useCases) {
      create(ctx, "use_cases", { service_id: serviceId, title });
      counts.useCases++;
    }
  }

  // 一条额外的全局提醒（默认规则之外）：扣费前一周
  create(ctx, "reminder_rules", { event_type: "charge", lead_days: 7, channel: "in_app" });

  create(ctx, "exchange_rates", {
    base_currency: "USD",
    quote_currency: "CNY",
    rate: "7.11",
    as_of: today.subtract({ days: 1 }).toString(),
    source: "演示数据（虚构）",
  });

  return { subscriptions: subIds.size, categories: categoryIds.size, ...counts };
}

const reset = process.argv.includes("--reset");
checkTarget(reset);
const handle = openDatabase(DB_FILE);
try {
  const ctx = createCtx(handle, SEED_ACTOR);
  const summary = seed(ctx);
  console.log(`演示库已写入 ${DB_FILE}`);
  console.log(`今天按 ${today.toString()} 计（原型日期平移 ${offsetDays} 天）`);
  console.log(JSON.stringify(summary));
  console.log("启动：TESSERA_DATA_DIR=data/demo pnpm start（另需 TESSERA_PASSWORD）");
} finally {
  handle.close();
}
