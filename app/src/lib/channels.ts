import { useQuery } from "@tanstack/react-query";
import { MessageSquareText, Send, Webhook, Feather, type LucideIcon } from "lucide-react";
import { api } from "./api";
import { label } from "./labels";
import { keys } from "./queries";
import type { ChannelType, NotificationChannel } from "./types";

// 通知渠道（SV18）：类型、各类型的配置字段，以及提醒任务里渠道名的显示。
// 字段与服务端 internal/core/notify.go 的 channelSpecs 一一对应。

export const CHANNEL_TYPES: ChannelType[] = ["telegram", "wecom_robot", "feishu_app", "webhook"];

export const CHANNEL_TYPE_LABELS: Record<ChannelType, string> = {
  telegram: "Telegram",
  wecom_robot: "企业微信群机器人",
  feishu_app: "飞书应用机器人",
  webhook: "Webhook",
};

export const CHANNEL_ICONS: Record<ChannelType, LucideIcon> = {
  telegram: Send,
  wecom_robot: MessageSquareText,
  feishu_app: Feather,
  webhook: Webhook,
};

export interface ChannelFieldSpec {
  key: string;
  label: string;
  kind: "text" | "url" | "enum" | "headers";
  secret?: boolean;
  required?: boolean;
  placeholder?: string;
  hint?: string;
  options?: { value: string; label: string }[];
  defaultValue?: string;
}

export const CHANNEL_FIELDS: Record<ChannelType, ChannelFieldSpec[]> = {
  telegram: [
    {
      key: "bot_token",
      label: "Bot Token",
      kind: "text",
      secret: true,
      required: true,
      placeholder: "123456789:AA…",
      hint: "在 @BotFather 创建机器人后获得",
    },
    {
      key: "chat_id",
      label: "Chat ID",
      kind: "text",
      required: true,
      placeholder: "例如 123456789 或 @频道名",
      hint: "先给机器人发一条消息，机器人才能发给你",
    },
  ],
  wecom_robot: [
    {
      key: "webhook_url",
      label: "Webhook 地址",
      kind: "url",
      secret: true,
      required: true,
      placeholder: "https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=…",
      hint: "群设置 → 群机器人 → 添加后复制",
    },
  ],
  feishu_app: [
    { key: "app_id", label: "App ID", kind: "text", required: true, placeholder: "cli_…" },
    { key: "app_secret", label: "App Secret", kind: "text", secret: true, required: true },
    {
      key: "receive_id_type",
      label: "接收者类型",
      kind: "enum",
      defaultValue: "open_id",
      options: [
        { value: "open_id", label: "Open ID" },
        { value: "user_id", label: "User ID" },
        { value: "union_id", label: "Union ID" },
        { value: "email", label: "邮箱" },
        { value: "chat_id", label: "群 Chat ID" },
      ],
    },
    {
      key: "receive_id",
      label: "接收者",
      kind: "text",
      required: true,
      hint: "应用需开通机器人能力，并已发布、对接收者可见",
    },
  ],
  webhook: [
    {
      key: "url",
      label: "地址",
      kind: "url",
      required: true,
      placeholder: "https://example.com/hook",
      hint: "以 POST 发送 JSON",
    },
    {
      key: "headers",
      label: "请求头",
      kind: "headers",
      secret: true,
      placeholder: "Authorization: Bearer …",
      hint: "可选，每行一个「名称: 值」",
    },
  ],
};

/** 把「名称: 值」每行一个的文本解析成请求头；有一行不对就返回错误。 */
export function parseHeaders(
  text: string,
): { ok: true; value: Record<string, string> } | { ok: false; error: string } {
  const value: Record<string, string> = {};
  const lines = text.split(/\r?\n/);
  for (const [i, raw] of lines.entries()) {
    const line = raw.trim();
    if (!line) continue;
    const at = line.indexOf(":");
    const name = at > 0 ? line.slice(0, at).trim() : "";
    if (!name) return { ok: false, error: `第 ${i + 1} 行应为「名称: 值」` };
    value[name] = line.slice(at + 1).trim();
  }
  return { ok: true, value };
}

export function useChannels() {
  return useQuery<NotificationChannel[]>({ queryKey: keys.channels, queryFn: api.channels });
}

/**
 * 提醒任务的 channel：in_app 是站内，其余是通知渠道的 id。
 * 返回把 channel 转成显示名的函数；渠道删掉了显示「已删除的渠道」，还没加载到时显示「通知渠道」。
 */
export function useChannelLabel(): (channel: string) => string {
  const channels = useChannels();
  return (channel) => channelLabel(channel, channels.data);
}

export function channelLabel(channel: string, channels: NotificationChannel[] | undefined): string {
  if (channel === "in_app") return label("reminder_channel", channel);
  if (!channels) return "通知渠道";
  return channels.find((c) => c.id === channel)?.name ?? "已删除的渠道";
}
