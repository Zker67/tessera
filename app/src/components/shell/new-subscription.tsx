import { Check, Plus, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Modal } from "@/components/ui/modal";
import { useOverlay } from "@/lib/overlay";

// 新建订阅：桌面居中对话框、手机底部面板（components/ui/modal.tsx），开关在地址的 ?overlay=new 里，
// 手机返回键能关闭。G4 只放占位，表单（服务搜索、价格、周期、日期……）在 G5 做。

export function NewSubscription() {
  const overlay = useOverlay("new");
  return (
    <Modal
      open={overlay.open}
      onOpenChange={overlay.setOpen}
      title="新建订阅"
      icon={Plus}
      size="lg"
      footer={
        <>
          <Button onClick={overlay.hide}>取消</Button>
          <Button variant="primary" icon={Check} disabled>
            保存
          </Button>
        </>
      }
    >
      <div className="grid gap-4">
        <Field label="服务">
          {(control) => (
            <Input {...control} defaultValue={overlay.draft ?? ""} key={overlay.draft} />
          )}
        </Field>
        <p className="flex items-center gap-2 text-[14px] text-ink-2">
          <Sparkles aria-hidden className="size-4" />
          完整表单在 G5 实现
        </p>
      </div>
    </Modal>
  );
}
