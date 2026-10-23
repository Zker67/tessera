import type { AutoRenew, UsageStatus } from "./enums.ts";

export interface LegacyStatusMapping {
  usage_status: UsageStatus;
  auto_renew: AutoRenew;
  basis: string;
}

// RULE-003：原台账"订阅状态"到使用状态 / 自动续费的建议映射。
// 映射不出可用性的（如"未取消续费"）保持 unknown，由日期或人工核对决定。
const TABLE: Record<string, LegacyStatusMapping> = {
  未取消续费: {
    usage_status: "unknown",
    auto_renew: "on",
    basis: "原状态“未取消续费”→ 自动续费开启；可用性待日期或人工核对",
  },
  已停止自动续费: {
    usage_status: "unknown",
    auto_renew: "off",
    basis: "原状态“已停止自动续费”→ 自动续费关闭；有效期内仍可使用",
  },
  无需取消: {
    usage_status: "unknown",
    auto_renew: "not_applicable",
    basis: "原状态“无需取消”→ 无需续费；可用性独立判断",
  },
  已到期: {
    usage_status: "expired",
    auto_renew: "unknown",
    basis: "原状态“已到期”→ 已到期；续费设置未知",
  },
  已领取未激活: {
    usage_status: "pending_activation",
    auto_renew: "unknown",
    basis: "原状态“已领取未激活”→ 待激活；续费设置未知",
  },
};

export function mapLegacyStatus(raw: string): LegacyStatusMapping | null {
  return TABLE[raw.trim()] ?? null;
}
