import { z } from "zod";
import { ENTITIES, ENTITY_TYPES, entityDef } from "./entities.ts";
import * as enums from "./enums.ts";

// 字段说明给界面表单和 MCP Agent 共用：同一份 schema 同时决定校验和描述
export function describeEntity(type: string) {
  const def = entityDef(type);
  const json = (schema: z.ZodType) =>
    z.toJSONSchema(schema, { io: "input", unrepresentable: "any" }) as Record<string, unknown>;
  return {
    type: def.type,
    label: def.label,
    id_prefix: `${def.prefix}_`,
    archivable: def.archivable,
    list_filters: def.filters,
    create_schema: json(def.create),
    update_schema: json(def.update),
  };
}

export function describeAll() {
  return {
    entity_types: ENTITY_TYPES.map((type) => ({
      type,
      label: ENTITIES[type].label,
      prefix: `${ENTITIES[type].prefix}_`,
      archivable: ENTITIES[type].archivable,
    })),
    enums: {
      usage_status: enums.USAGE_STATUS,
      auto_renew: enums.AUTO_RENEW,
      validity_kind: enums.VALIDITY_KIND,
      source_type: enums.SOURCE_TYPE,
      parent_dependency: enums.PARENT_DEPENDENCY,
      billing_cycle: enums.BILLING_CYCLE,
      cycle_anchor: enums.CYCLE_ANCHOR,
      credit_based: enums.TRI_STATE,
      entitlement_kind: enums.ENTITLEMENT_KIND,
      refresh_method: enums.REFRESH_METHOD,
      rollover: enums.ROLLOVER,
      rollover_term_kind: enums.ROLLOVER_TERM_KIND,
      value_kind: enums.VALUE_KIND,
      sync_status: enums.SYNC_STATUS,
      payment_kind: enums.PAYMENT_KIND,
      payment_confirmation: enums.PAYMENT_CONFIRMATION,
      link_kind: enums.LINK_KIND,
      reminder_event: enums.REMINDER_EVENT,
      reminder_channel: enums.REMINDER_CHANNEL,
      token_scope: enums.TOKEN_SCOPE,
    },
    conventions: {
      dates:
        "日期可写成 YYYY-MM-DD（只有日期）、YYYY-MM-DDTHH:mm（有时间、时区未知）或带 Z / ±HH:mm 的 ISO 时间（明确时区）",
      money: '金额用十进制字符串（如 "12.50"）加 ISO 4217 币种；币种不清楚时留空，不要猜',
      unknown: "不知道的信息留空或使用 unknown，不要填 0；0 只表示明确的零",
      update: "更新时只提交要修改的字段，未提交的字段保持不变；显式 null 表示清空",
      version: "更新和删除必须带上读取时拿到的 version，版本不一致会返回冲突",
      request_id: "新增和追加类操作可带 request_id，重试时用同一个值，避免重复记录",
    },
  };
}
