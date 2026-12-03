import { useId, useState, type ReactNode } from "react";
import { CircleAlert, RefreshCw, Save, Trash2, TriangleAlert, type LucideIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/dialog";
import { Modal } from "@/components/ui/modal";
import { api } from "@/lib/api";
import { dependentsText, invalidateData, notifyError } from "@/lib/queries";
import { notify } from "@/lib/toast";
import type { EntityType, Row } from "@/lib/types";
import { RecordFields } from "./record-fields";
import { useRecordForm, type RecordFormState, type UseRecordFormOptions } from "./use-record-form";

// 新建 / 编辑记录的弹层：桌面居中对话框，手机底部面板（components/ui/modal.tsx）。
// 保存按钮固定在底部；保存成功直接关闭，不另外提示「保存成功」（新的内容出现在列表里就是反馈）。
// 版本冲突时保留输入，提示「数据已被修改」并给「刷新后重试」。

export interface RecordDialogProps extends Omit<UseRecordFormOptions, "onSaved"> {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  icon?: LucideIcon;
  size?: "sm" | "md" | "lg";
  saveLabel?: string;
  /** 自定义表单内容；默认按 fields 画 */
  render?: (form: RecordFormState) => ReactNode;
  onSaved?: (result: unknown) => void;
}

export function RecordDialog(props: RecordDialogProps) {
  // 每次打开都是新的表单状态；关闭动画期间保留原来的内容
  const [session, setSession] = useState(0);
  const [wasOpen, setWasOpen] = useState(props.open);
  if (props.open !== wasOpen) {
    setWasOpen(props.open);
    if (props.open) setSession((s) => s + 1);
  }
  return <RecordDialogInner key={session} {...props} />;
}

function RecordDialogInner({
  open,
  onOpenChange,
  title,
  icon,
  size = "md",
  saveLabel = "保存",
  render,
  onSaved,
  ...options
}: RecordDialogProps) {
  const domId = useId();
  const form = useRecordForm({
    ...options,
    onSaved: (result) => {
      onSaved?.(result);
      onOpenChange(false);
    },
  });
  return (
    <Modal
      open={open}
      onOpenChange={(next) => {
        if (!form.pending) onOpenChange(next);
      }}
      title={title}
      icon={icon}
      size={size}
      height="auto"
      footer={
        <>
          <Button variant="secondary" disabled={form.pending} onClick={() => onOpenChange(false)}>
            取消
          </Button>
          <Button
            type="submit"
            form={domId}
            variant="primary"
            icon={Save}
            pending={form.pending}
            className="max-desk:flex-1"
          >
            {saveLabel}
          </Button>
        </>
      }
    >
      <form
        id={domId}
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          void form.save();
        }}
        className="grid gap-4"
      >
        <FormNotice form={form} />
        {render ? render(form) : <RecordFields fields={options.fields} form={form} />}
      </form>
    </Modal>
  );
}

/** 表单顶部的提示：版本冲突（带「刷新后重试」）和不属于某个字段的错误。 */
export function FormNotice({ form }: { form: RecordFormState }) {
  if (form.conflict) {
    return (
      <div className="grid gap-2 rounded-[12px] bg-yellow/25 px-3.5 py-3 text-[14px] desk:text-[13.5px]">
        <p className="flex items-start gap-2 font-semibold">
          <TriangleAlert aria-hidden className="mt-0.5 size-4 shrink-0" />
          数据已被修改
        </p>
        {form.overlapText ? (
          <p className="text-ink-2">
            「{form.overlapText}」在别处也改过，现在填的是你的输入；确认无误后再保存。
          </p>
        ) : (
          <p className="text-ink-2">你的输入还在；刷新会取最新的记录，保留你改过的字段再保存。</p>
        )}
        {!form.conflict.rebased && (
          <Button
            size="sm"
            variant="primary"
            icon={RefreshCw}
            pending={form.pending}
            onClick={() => void form.refreshAndRetry()}
            className="w-fit"
          >
            刷新后重试
          </Button>
        )}
      </div>
    );
  }
  if (form.formError) {
    return (
      <p role="alert" className="flex items-start gap-2 text-[14px] text-red desk:text-[13.5px]">
        <CircleAlert aria-hidden className="mt-0.5 size-4 shrink-0" />
        {form.formError}
      </p>
    );
  }
  return null;
}

export interface DeleteRecordDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  type: EntityType;
  record: Pick<Row, "id" | "version"> | null;
  /** 对象的名字，用在标题和提示里 */
  name: string;
  /** 后果：会一起删除什么、什么不受影响 */
  consequence: ReactNode;
  /** 能归档的对象给「改为归档」 */
  onArchive?: () => unknown;
  onDeleted?: () => void;
}

/** 彻底删除：确认一次，正文写后果；被引用时说明还有哪些记录在用它，对话框不关。 */
export function DeleteRecordDialog({
  open,
  onOpenChange,
  type,
  record,
  name,
  consequence,
  onArchive,
  onDeleted,
}: DeleteRecordDialogProps) {
  return (
    <ConfirmDialog
      open={open}
      onOpenChange={onOpenChange}
      title={`删除「${name}」？`}
      consequence={consequence}
      confirmLabel="删除"
      confirmIcon={Trash2}
      alternative={onArchive ? { label: "改为归档", onSelect: onArchive } : undefined}
      onConfirm={async () => {
        if (!record) return;
        try {
          await api.remove(type, record.id, record.version, "delete");
        } catch (error) {
          const deps = dependentsText(error);
          if (deps) notify.error(`还有${deps}在用「${name}」，先处理这些记录再删除`);
          else notifyError(error, "删除失败");
          throw error;
        }
        await invalidateData();
        notify.success(`已删除「${name}」`);
        onDeleted?.();
      }}
    />
  );
}
