import { Router, type Request } from "express";
import {
  acknowledgeReminderJob,
  backupDatabase,
  createAccessToken,
  createRecord,
  deleteRecord,
  describeAll,
  describeEntity,
  exportData,
  getBalances,
  getRecord,
  getServiceLinks,
  getSettings,
  getSpendingSummary,
  getSubscriptionDetail,
  getUpcomingEvents,
  listAccessTokens,
  listAppDevices,
  listAuditLog,
  listRecords,
  listReminderJobPage,
  listSubscriptions,
  recordBalance,
  retryReminderJob,
  revokeAccessToken,
  revokeAppDevice,
  searchServices,
  setRenewalStatus,
  updateRecord,
  updateSettings,
  validationError,
  type Ctx,
  type DeleteMode,
} from "@tessera/core";
import type { ServerConfig } from "./config.ts";
import { handle, parseQuery } from "./http.ts";

type CtxOf = (req: Request) => Ctx;

const SUBSCRIPTION_QUERY_TYPES = {
  needs_attention: "boolean",
  include_archived: "boolean",
  limit: "number",
} as const;

function body(req: Request): Record<string, unknown> {
  if (!req.body || typeof req.body !== "object" || Array.isArray(req.body)) {
    throw validationError([{ field: "(root)", message: "请求体应为 JSON 对象" }]);
  }
  return req.body as Record<string, unknown>;
}

function param(req: Request, name: string): string {
  return String(req.params[name]);
}

// 界面使用的 REST 接口。每个处理函数只做参数转换，规则全部在 @tessera/core
export function apiRouter(ctxOf: CtxOf, config: ServerConfig): Router {
  const r = Router();

  // ---------- 元数据 ----------
  r.get(
    "/meta",
    handle((_req, res) => res.json(describeAll())),
  );
  r.get(
    "/meta/:type",
    handle((req, res) => res.json(describeEntity(param(req, "type")))),
  );

  // ---------- 通用记录 ----------
  r.get(
    "/records/:type",
    handle((req, res) => {
      const q = parseQuery(req.query, { include_archived: "boolean", limit: "number" });
      const { include_archived, cursor, limit, ...filters } = q;
      res.json(
        listRecords(ctxOf(req), param(req, "type"), {
          filters: filters as Record<string, string>,
          include_archived: include_archived as boolean | undefined,
          cursor: (cursor as string) ?? null,
          limit: limit as number | undefined,
        }),
      );
    }),
  );
  r.get(
    "/records/:type/:id",
    handle((req, res) => res.json(getRecord(ctxOf(req), param(req, "type"), param(req, "id")))),
  );
  r.post(
    "/records/:type",
    handle((req, res) => {
      const requestId = req.get("Idempotency-Key") ?? undefined;
      const result = createRecord(ctxOf(req), param(req, "type"), body(req), {
        request_id: requestId,
      });
      res.status(result.replayed ? 200 : 201).json(result);
    }),
  );
  r.patch(
    "/records/:type/:id",
    handle((req, res) => {
      const { version, data } = body(req);
      res.json(
        updateRecord(ctxOf(req), param(req, "type"), param(req, "id"), data, {
          version: version as number,
        }),
      );
    }),
  );
  r.delete(
    "/records/:type/:id",
    handle((req, res) => {
      const q = parseQuery(req.query, { version: "number" });
      res.json(
        deleteRecord(ctxOf(req), param(req, "type"), param(req, "id"), {
          version: q.version as number,
          mode: q.mode as DeleteMode | undefined,
        }),
      );
    }),
  );

  // ---------- 订阅视图 ----------
  r.get(
    "/subscriptions",
    handle((req, res) =>
      res.json(listSubscriptions(ctxOf(req), parseQuery(req.query, SUBSCRIPTION_QUERY_TYPES))),
    ),
  );
  r.get(
    "/subscriptions/:id",
    handle((req, res) => res.json(getSubscriptionDetail(ctxOf(req), param(req, "id")))),
  );
  r.post(
    "/subscriptions/:id/renewal",
    handle((req, res) =>
      res.json(
        setRenewalStatus(ctxOf(req), param(req, "id"), {
          ...body(req),
          request_id: req.get("Idempotency-Key") ?? undefined,
        }),
      ),
    ),
  );
  r.get(
    "/search/services",
    handle((req, res) =>
      res.json(
        searchServices(
          ctxOf(req),
          parseQuery(req.query, {
            available_only: "boolean",
            include_archived: "boolean",
            limit: "number",
          }),
        ),
      ),
    ),
  );
  r.get(
    "/links",
    handle((req, res) => res.json(getServiceLinks(ctxOf(req), parseQuery(req.query)))),
  );
  r.get(
    "/upcoming",
    handle((req, res) =>
      res.json(getUpcomingEvents(ctxOf(req), parseQuery(req.query, { days: "number" }))),
    ),
  );
  r.get(
    "/spending",
    handle((req, res) => {
      const q = parseQuery(req.query, { forecast_days: "number" });
      res.json(
        getSpendingSummary(ctxOf(req), {
          ...q,
          display_currency:
            q.display_currency === "none" ? null : (q.display_currency as string | undefined),
        }),
      );
    }),
  );
  r.get(
    "/balances",
    handle((req, res) => res.json(getBalances(ctxOf(req), parseQuery(req.query)))),
  );
  r.post(
    "/balances",
    handle((req, res) => {
      const result = recordBalance(ctxOf(req), {
        ...body(req),
        request_id: req.get("Idempotency-Key") ?? undefined,
      });
      res.status(result.replayed ? 200 : 201).json(result);
    }),
  );

  // ---------- 提醒任务 ----------
  r.get(
    "/reminder-jobs",
    handle((req, res) => {
      const q = parseQuery(req.query, { unacknowledged_only: "boolean", limit: "number" });
      res.json(
        listReminderJobPage(ctxOf(req), {
          ...q,
          status: typeof q.status === "string" ? q.status.split(",") : undefined,
        }),
      );
    }),
  );
  r.post(
    "/reminder-jobs/:id/retry",
    handle((req, res) => res.json(retryReminderJob(ctxOf(req), param(req, "id")))),
  );
  r.post(
    "/reminder-jobs/:id/acknowledge",
    handle((req, res) => res.json(acknowledgeReminderJob(ctxOf(req), param(req, "id")))),
  );

  // ---------- 设置、令牌、历史、导出 ----------
  r.get(
    "/settings",
    handle((req, res) =>
      res.json({ ...getSettings(ctxOf(req).db), ntfy_configured: config.ntfy !== null }),
    ),
  );
  r.patch(
    "/settings",
    handle((req, res) => {
      const ctx = ctxOf(req);
      const settings = updateSettings(ctx.db, body(req));
      res.json({ ...settings, ntfy_configured: config.ntfy !== null });
    }),
  );
  r.get(
    "/tokens",
    handle((req, res) => res.json(listAccessTokens(ctxOf(req)))),
  );
  r.post(
    "/tokens",
    handle((req, res) => res.status(201).json(createAccessToken(ctxOf(req), body(req)))),
  );
  r.post(
    "/tokens/:id/revoke",
    handle((req, res) => res.json(revokeAccessToken(ctxOf(req), param(req, "id")))),
  );
  r.get(
    "/app-devices",
    handle((req, res) => res.json(listAppDevices(ctxOf(req)))),
  );
  r.post(
    "/app-devices/:id/revoke",
    handle((req, res) => res.json(revokeAppDevice(ctxOf(req), param(req, "id")))),
  );
  r.get(
    "/audit",
    handle((req, res) => {
      res.json(listAuditLog(ctxOf(req), parseQuery(req.query, { limit: "number" })));
    }),
  );
  r.get(
    "/export",
    handle((req, res) => {
      const data = exportData(ctxOf(req));
      res.setHeader(
        "Content-Disposition",
        `attachment; filename="tessera-export-${data.exported_at.slice(0, 10)}.json"`,
      );
      res.json(data);
    }),
  );
  r.post(
    "/backup",
    handle((req, res) => {
      const ctx = ctxOf(req);
      const stamp = ctx.now().toString().replace(/[:.]/g, "-");
      const file = `${config.backupDir}/tessera-${stamp}.db`;
      backupDatabase(ctx.handle, file);
      res.status(201).json({
        file,
        note: "已在服务器数据目录生成完整的数据库副本；访问令牌和会话也包含在副本中，请妥善保管",
      });
    }),
  );

  return r;
}
