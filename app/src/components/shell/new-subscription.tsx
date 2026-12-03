import { useEffect, useRef } from "react";
import { useNavigate } from "@tanstack/react-router";
import { useOverlay } from "@/lib/overlay";
import { SubscriptionForm } from "@/pages/subscriptions/subscription-form";

// 全局的新建订阅：桌面居中对话框、手机底部面板，开关在地址的 ?overlay=new 里（手机返回键能关闭）。
// draft 可以是服务 id、「parent:订阅 id」（新建子订阅）或服务名（搜索里的「新建订阅「q」」）。
// 保存后用新订阅的详情替换掉弹层这条历史：桌面在订阅页选中它，手机进入它的详情。

export function NewSubscription() {
  const overlay = useOverlay("new");
  const navigate = useNavigate();
  const saved = useRef(false);
  // 每次打开都重新开始；保存后关闭时不再退回历史（已经用详情页替换掉了）
  useEffect(() => {
    if (overlay.open) saved.current = false;
  }, [overlay.open]);
  return (
    <SubscriptionForm
      open={overlay.open}
      draft={overlay.draft}
      onOpenChange={(next) => {
        if (!next && !saved.current) overlay.hide();
      }}
      onSaved={(id) => {
        saved.current = true;
        void navigate({ to: "/subscriptions/$id", params: { id }, replace: true });
      }}
    />
  );
}
