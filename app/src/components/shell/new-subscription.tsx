import { useEffect, useRef } from "react";
import { useNavigate, useRouter } from "@tanstack/react-router";
import { useOverlay } from "@/lib/overlay";
import { PresetPicker } from "@/pages/subscriptions/preset-picker";
import { PRESET_DRAFT } from "@/pages/subscriptions/presets";
import { BLANK_DRAFT, SubscriptionForm } from "@/pages/subscriptions/subscription-form";

// 全局的新建订阅：桌面居中对话框、手机底部面板，开关在地址的 ?overlay=new 里（手机返回键能关闭）。
// 没有 draft 时先选预设（第一步），选中后把 draft 写进地址进入表单（第二步，返回键回到选预设）。
// draft 可以是服务 id、「parent:订阅 id」（新建子订阅）、「preset:预设 key」、「blank:」（自定义）
// 或服务名（搜索里的「新建订阅「q」」）；带 draft 打开时直接进表单。
// 保存后用新订阅的详情替换掉弹层这条历史：桌面在订阅页选中它，手机进入它的详情。

export function NewSubscription() {
  const overlay = useOverlay("new");
  const navigate = useNavigate();
  const router = useRouter();
  const saved = useRef(false);
  // 从选预设进入的表单：关闭时连同选预设那一条历史一起退回
  const fromPicker = useRef(false);
  // 每次打开都重新开始；保存后关闭时不再退回历史（已经用详情页替换掉了）
  useEffect(() => {
    if (overlay.open) saved.current = false;
    else fromPicker.current = false;
  }, [overlay.open]);

  const toForm = (draft: string) => {
    fromPicker.current = true;
    void navigate({
      to: ".",
      search: (prev: Record<string, unknown>) => ({ ...prev, overlay: "new", draft }),
    });
  };

  return (
    <>
      <PresetPicker
        open={overlay.open && !overlay.draft}
        onOpenChange={(next) => {
          if (!next) overlay.hide();
        }}
        onChoose={(choice) => {
          if (choice.kind === "preset") toForm(`${PRESET_DRAFT}${choice.preset.key}`);
          else if (choice.kind === "service") toForm(choice.service.id);
          else toForm(choice.name ?? BLANK_DRAFT);
        }}
      />
      <SubscriptionForm
        open={overlay.open && Boolean(overlay.draft)}
        draft={overlay.draft}
        onOpenChange={(next) => {
          if (next || saved.current) return;
          if (fromPicker.current) {
            fromPicker.current = false;
            router.history.go(-2);
          } else overlay.hide();
        }}
        onSaved={(id) => {
          saved.current = true;
          void navigate({ to: "/subscriptions/$id", params: { id }, replace: true });
        }}
      />
    </>
  );
}
