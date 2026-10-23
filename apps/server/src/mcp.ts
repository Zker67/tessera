import type { RequestHandler } from "express";
import { requireBearerAuth } from "@modelcontextprotocol/express";
import { toNodeHandler } from "@modelcontextprotocol/node";
import {
  createMcpHandler,
  McpServer,
  OAuthError,
  OAuthErrorCode,
  type AuthInfo,
} from "@modelcontextprotocol/server";
import * as z from "zod";
import {
  AUTO_RENEW,
  createCtx,
  createRecord,
  DomainError,
  deleteRecord,
  describeAll,
  describeEntity,
  ENTITY_TYPES,
  getBalances,
  getRecord,
  getServiceLinks,
  getSpendingSummary,
  getSubscriptionDetail,
  getUpcomingEvents,
  listRecords,
  listReminderJobPage,
  listSubscriptions,
  recordBalance,
  requireWriteScope,
  REMINDER_CHANNEL,
  REMINDER_JOB_STATUS,
  searchServices,
  setRenewalStatus,
  subscriptionQuerySchema,
  SYSTEM,
  updateRecord,
  VALUE_KIND,
  verifyAccessToken,
  type Ctx,
  type DatabaseHandle,
  type TokenScope,
} from "@tessera/core";
import { errorBody } from "./http.ts";

const SERVER_INFO = { name: "tessera", version: "0.1.0" };

const INSTRUCTIONS = `Tessera 是个人订阅与权益台账。约定：
- 记录 ID 带类型前缀（svc_ 服务、acc_ 账号、sub_ 订阅、ent_ 权益、pay_ 付款……），按 ID 定位，不要按名称猜同一条记录。
- 不知道的信息留空或用 unknown，不要填 0；余额要带实际观测时间 observed_at，不是录入时间。
- 更新、删除要带读取时拿到的 version；新增和追加可带 request_id，重试时用同一个值。
- set_renewal_status 只更新本系统的记录，不会向服务商取消订阅；回复用户时不要说"已取消"。
- 写入前可以用 describe_schema 查看字段和枚举。`;

const typeSchema = z.enum(ENTITY_TYPES).describe("对象类型");
const cursorSchema = z
  .string()
  .nullable()
  .optional()
  .describe("上一页返回的 next_cursor；第一页不传");
const limitSchema = z
  .number()
  .int()
  .min(1)
  .max(100)
  .optional()
  .describe("每页条数，默认 50，最大 100");

function ok(data: unknown) {
  const structured = (Array.isArray(data) ? { items: data } : data) as Record<string, unknown>;
  return {
    content: [{ type: "text" as const, text: JSON.stringify(structured, null, 2) }],
    structuredContent: structured,
  };
}

function fail(err: unknown) {
  const { body } = errorBody(err);
  return {
    isError: true,
    content: [{ type: "text" as const, text: JSON.stringify(body, null, 2) }],
    structuredContent: body as unknown as Record<string, unknown>,
  };
}

interface Caller {
  ctx: Ctx;
  scope: TokenScope;
}

function buildServer(caller: Caller): McpServer {
  const server = new McpServer(SERVER_INFO, { instructions: INSTRUCTIONS });
  const { ctx, scope } = caller;
  // SDK 的回调类型无法与泛型 schema 关联；参数仍由 SDK 按 inputSchema 在运行时校验
  const register = server.registerTool.bind(server) as (
    name: string,
    config: {
      description: string;
      inputSchema: z.ZodObject<any>;
      annotations: Record<string, boolean>;
    },
    cb: (args: any) => Promise<ReturnType<typeof ok> | ReturnType<typeof fail>>,
  ) => void;

  function tool<S extends z.ZodObject<any>>(
    name: string,
    description: string,
    inputSchema: S,
    options: { write: boolean; destructive?: boolean },
    fn: (args: z.infer<S>) => unknown,
  ) {
    register(
      name,
      {
        description,
        inputSchema,
        annotations: {
          readOnlyHint: !options.write,
          destructiveHint: options.destructive ?? false,
          idempotentHint: !options.write,
        },
      },
      async (args: z.infer<S>) => {
        try {
          // 权限由服务端检查，不依赖客户端是否隐藏工具（MCP-011）
          if (options.write) requireWriteScope(scope);
          return ok(fn(args));
        } catch (err) {
          return fail(err);
        }
      },
    );
  }

  // ---------- 查询 ----------
  tool(
    "describe_schema",
    "查看对象类型、字段、枚举取值和写入约定。不传 type 返回总览；传 type 返回该对象的新建与更新字段 JSON Schema",
    z.object({ type: typeSchema.optional() }),
    { write: false },
    ({ type }) => (type ? describeEntity(type) : describeAll()),
  );
  tool(
    "search_services",
    "按用途关键词、标签或分类寻找已有服务。返回匹配的用途场景、相关订阅的可用状态、余额及观测时间、功能入口。默认只返回当前可用的服务（available_only=true）",
    z.object({
      q: z.string().optional().describe("任务关键词，例如“录屏”"),
      tag: z.string().optional(),
      category_id: z.string().optional(),
      available_only: z.boolean().optional(),
      cursor: cursorSchema,
      limit: limitSchema,
    }),
    { write: false },
    (args) => searchServices(ctx, args),
  );
  tool(
    "list_subscriptions",
    "筛选订阅，返回派生的可用性（availability）、待核对项（attention）、下一个事件和月均折算。支持分类、标签、账号、来源、使用状态、续费状态等筛选和游标分页",
    subscriptionQuerySchema,
    { write: false },
    (args) => listSubscriptions(ctx, args),
  );
  tool(
    "get_subscription",
    "订阅详情：套餐、来源、各类日期（含精度）、账号、费用与付款、权益与余额、入口、用途、子服务、提醒和最近修改历史",
    z.object({ id: z.string().describe("sub_ 开头的订阅 ID") }),
    { write: false },
    ({ id }) => getSubscriptionDetail(ctx, id),
  );
  tool(
    "get_balances",
    "查询权益与余额：类型、单位、发放量、刷新与滚存规则、最新观测（数值、性质、观测时间）、已知到期批次、是否需要核对",
    z.object({ subscription_id: z.string().optional(), entitlement_id: z.string().optional() }),
    { write: false },
    (args) => getBalances(ctx, args),
  );
  tool(
    "get_upcoming_events",
    "待处理事项：未来若干天内的预计扣费、服务到期、领取/激活/取消截止、额度失效，以及需要核对的订阅和余额",
    z.object({
      days: z.number().int().min(1).max(3650).optional().describe("向后查看的天数，默认 30"),
    }),
    { write: false },
    (args) => getUpcomingEvents(ctx, args),
  );
  tool(
    "get_spending_summary",
    "费用摘要：实际支出、月均折算、预计续费分开返回，按原币分别汇总；指定 display_currency 且有汇率时附带换算（含汇率来源和日期）",
    z.object({
      from: z.string().optional().describe("统计实际支出的开始日期 YYYY-MM-DD"),
      to: z.string().optional(),
      forecast_days: z.number().int().min(1).max(3650).optional(),
      display_currency: z.string().nullable().optional(),
    }),
    { write: false },
    (args) => getSpendingSummary(ctx, args),
  );
  tool(
    "get_service_links",
    "获取功能、管理、取消续费、定价等入口及适用范围（服务默认或订阅专属）",
    z.object({ service_id: z.string().optional(), subscription_id: z.string().optional() }),
    { write: false },
    (args) => getServiceLinks(ctx, args),
  );
  tool(
    "list_reminders",
    "查看提醒任务：待发送、已发送、失败（含失败原因）或已取消；按计划时间排序，游标分页",
    z.object({
      status: z.array(z.enum(REMINDER_JOB_STATUS)).optional(),
      channel: z.enum(REMINDER_CHANNEL).optional(),
      subscription_id: z.string().optional(),
      order: z.enum(["asc", "desc"]).optional(),
      cursor: cursorSchema,
      limit: limitSchema,
    }),
    { write: false },
    (args) => listReminderJobPage(ctx, args),
  );
  tool(
    "list_records",
    "按对象类型列出原始记录（游标分页）。filters 只支持各类型声明的等值字段，见 describe_schema",
    z.object({
      type: typeSchema,
      filters: z.record(z.string(), z.string()).optional(),
      include_archived: z.boolean().optional(),
      cursor: cursorSchema,
      limit: limitSchema,
    }),
    { write: false },
    ({ type, ...options }) => listRecords(ctx, type, options),
  );
  tool(
    "get_record",
    "按 ID 读取一条原始记录，返回当前 version",
    z.object({ type: typeSchema, id: z.string() }),
    { write: false },
    ({ type, id }) => getRecord(ctx, type, id),
  );

  // ---------- 写入 ----------
  tool(
    "create_record",
    "新增一条记录（服务、账号、订阅、权益、付款、入口、用途、提醒规则、汇率等）。data 的字段见 describe_schema。带 request_id 时，重试不会重复创建",
    z.object({
      type: typeSchema,
      data: z.record(z.string(), z.unknown()),
      request_id: z.string().max(200).optional(),
    }),
    { write: true },
    ({ type, data, request_id }) => createRecord(ctx, type, data, { request_id }),
  );
  tool(
    "update_record",
    "部分更新一条记录：只提交要修改的字段，未提交的保持不变，显式 null 表示清空。version 必须是读取时的版本，不一致返回冲突",
    z.object({
      type: typeSchema,
      id: z.string(),
      version: z.number().int(),
      data: z.record(z.string(), z.unknown()),
    }),
    { write: true },
    ({ type, id, version, data }) => updateRecord(ctx, type, id, data, { version }),
  );
  tool(
    "delete_record",
    "归档、恢复或删除记录。服务、账号、订阅默认归档（保留数据和历史，可恢复）；mode=delete 只用于录错的记录，仍被引用时会返回依赖列表而不删除",
    z.object({
      type: typeSchema,
      id: z.string(),
      version: z.number().int(),
      mode: z.enum(["archive", "restore", "delete"]).optional(),
    }),
    { write: true, destructive: true },
    ({ type, id, version, mode }) => deleteRecord(ctx, type, id, { version, mode }),
  );
  tool(
    "record_balance",
    "追加一次余额观测。observed_at 是实际看到数值的时间（不是现在），不知道就传 null；value 不知道传 null，不要填 0。比现有观测更旧的记录只进入历史",
    z.object({
      entitlement_id: z.string(),
      value: z.number().nullable(),
      value_kind: z.enum(VALUE_KIND).optional(),
      observed_at: z.string().nullable(),
      source_note: z.string().nullable().optional(),
      request_id: z.string().max(200).optional(),
    }),
    { write: true },
    (args) => recordBalance(ctx, args),
  );
  tool(
    "set_renewal_status",
    "更新本系统里记录的自动续费状态（例如用户说已经关闭续费）。只修改记录，不会向服务商执行取消；有效期内的订阅仍然可用",
    z.object({
      subscription_id: z.string(),
      auto_renew: z.enum(AUTO_RENEW),
      version: z.number().int(),
      checked_at: z.string().optional().describe("核对日期，默认今天"),
      note: z.string().optional(),
      request_id: z.string().max(200).optional(),
    }),
    { write: true },
    ({ subscription_id, ...rest }) => setRenewalStatus(ctx, subscription_id, rest),
  );

  return server;
}

// /mcp 路由：Bearer 令牌校验 → 按调用者构建 MCP 服务 → Streamable HTTP
export function mcpHandlers(handle: DatabaseHandle): RequestHandler[] {
  const systemCtx = createCtx(handle, SYSTEM);
  const auth = requireBearerAuth({
    verifier: {
      async verifyAccessToken(token: string): Promise<AuthInfo> {
        try {
          const info = verifyAccessToken(systemCtx, token);
          return {
            token,
            clientId: info.id,
            scopes: [info.scope, info.name],
            // 令牌本身不过期（可随时吊销）；SDK 要求提供 expiresAt，每次校验给一个短窗口
            expiresAt: Math.floor(Date.now() / 1000) + 3600,
          };
        } catch (err) {
          if (err instanceof DomainError)
            throw new OAuthError(OAuthErrorCode.InvalidToken, err.message);
          throw err;
        }
      },
    },
  });
  const node = toNodeHandler(
    createMcpHandler(({ authInfo }) => {
      const [scope, name] = authInfo!.scopes as [TokenScope, string];
      const ctx = createCtx(handle, {
        channel: "mcp",
        id: authInfo!.clientId,
        label: `MCP · ${name}`,
      });
      return buildServer({ ctx, scope });
    }),
  );
  return [auth, (req, res) => void node(req, res, req.body)];
}
