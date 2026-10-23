import { useState, type ReactNode } from "react";
import { toast } from "sonner";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { RecordForm, type FieldGroup, type FieldSpec } from "@/components/record-form";
import { ConfirmDialog } from "@/components/common";
import { api, ApiError } from "@/lib/api";
import { label } from "@/lib/labels";
import { errorMessage, invalidateData } from "@/lib/queries";
import type { EntityType, Row, WriteResult } from "@/lib/types";

// 新建或编辑一条记录：编辑时带上 version，冲突由表单提示重新加载
export async function saveRecord(
  type: EntityType,
  record: Row | null,
  data: Record<string, unknown>,
): Promise<WriteResult> {
  const result = record
    ? await api.update(type, record.id, record.version, data)
    : await api.create(type, data);
  await invalidateData();
  return result;
}

export interface DialogState<T extends Row = Row> {
  open: boolean;
  record: T | null;
}

export function useDialogState<T extends Row = Row>() {
  const [state, setState] = useState<DialogState<T>>({ open: false, record: null });
  return {
    ...state,
    openCreate: () => setState({ open: true, record: null }),
    openEdit: (record: T) => setState({ open: true, record }),
    close: () => setState((s) => ({ ...s, open: false })),
    setOpen: (open: boolean) => setState((s) => ({ ...s, open })),
  };
}

export function RecordDialog({
  open,
  onOpenChange,
  type,
  title,
  description,
  fields,
  groups,
  record,
  defaults,
  hiddenDefaults,
  wide,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  type: EntityType;
  title: string;
  description?: ReactNode;
  fields: FieldSpec[];
  groups?: FieldGroup[];
  record: Row | null;
  defaults?: Record<string, unknown>;
  // 新建时总会带上、但不显示为表单字段的值（例如所属服务、所属订阅）
  hiddenDefaults?: Record<string, unknown>;
  wide?: boolean;
  onSaved?: (result: WriteResult) => void;
}) {
  // 冲突后重新读取的最新记录
  const [fresh, setFresh] = useState<Row | null>(null);
  const current = fresh && record && fresh.id === record.id ? fresh : record;
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) setFresh(null);
        onOpenChange(next);
      }}
    >
      <DialogContent
        className={
          wide
            ? "max-h-[90svh] overflow-y-auto sm:max-w-2xl"
            : "max-h-[90svh] overflow-y-auto sm:max-w-lg"
        }
      >
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          {description && <DialogDescription>{description}</DialogDescription>}
        </DialogHeader>
        {open && (
          <RecordForm
            key={current ? `${current.id}:${current.version}` : "new"}
            fields={fields}
            groups={groups}
            record={current}
            defaults={defaults}
            onCancel={() => onOpenChange(false)}
            onReload={
              current
                ? async () => {
                    setFresh(await api.get(type, current.id));
                  }
                : undefined
            }
            onSubmit={async (data) => {
              if (current && Object.keys(data).length === 0) {
                toast.info("没有需要保存的修改");
                onOpenChange(false);
                return;
              }
              const result = await saveRecord(
                type,
                current,
                current ? data : { ...hiddenDefaults, ...data },
              );
              toast.success(current ? "已保存" : "已创建");
              setFresh(null);
              onOpenChange(false);
              onSaved?.(result);
            }}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

// 删除确认：展示阻止删除的依赖；有归档能力的对象建议改为归档
export function DeleteRecordDialog({
  open,
  onOpenChange,
  type,
  record,
  name,
  consequence,
  onDeleted,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  type: EntityType;
  record: Row | null;
  name: string;
  consequence?: ReactNode;
  onDeleted?: () => void;
}) {
  const [pending, setPending] = useState(false);
  const [blocked, setBlocked] = useState<ApiError | null>(null);
  return (
    <ConfirmDialog
      open={open}
      onOpenChange={(next) => {
        if (!next) setBlocked(null);
        onOpenChange(next);
      }}
      title={`删除${label("entity_type", type)}“${name}”？`}
      description={consequence ?? "删除后无法恢复，操作会写入变更历史。"}
      confirmLabel="永久删除"
      destructive
      pending={pending}
      onConfirm={async () => {
        if (!record) return;
        setPending(true);
        try {
          const result = await api.remove(type, record.id, record.version, "delete");
          await invalidateData();
          const affected = result.affected?.filter((a) => a.count > 0) ?? [];
          toast.success(
            affected.length > 0
              ? `已删除；同时处理了 ${affected.map((a) => `${a.count} 条${label("entity_type", a.entity_type)}`).join("、")}`
              : "已删除",
          );
          onOpenChange(false);
          onDeleted?.();
        } catch (error) {
          if (error instanceof ApiError && error.code === "dependency_conflict") setBlocked(error);
          else toast.error(errorMessage(error));
        } finally {
          setPending(false);
        }
      }}
    >
      {blocked && <DependencyList error={blocked} />}
    </ConfirmDialog>
  );
}

export function DependencyList({ error }: { error: ApiError }) {
  return (
    <div role="alert" className="rounded-lg bg-destructive/10 p-3 text-sm text-destructive">
      <p className="font-medium">{error.message}</p>
      {error.dependents.length > 0 && (
        <ul className="mt-1 list-disc pl-5">
          {error.dependents.map((d) => (
            <li key={d.entity_type}>
              {label("entity_type", d.entity_type)}：{d.count} 条
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
