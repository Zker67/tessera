import { useCallback, useId, useMemo, useRef, useState } from "react";
import { api, ApiError, newRequestId } from "@/lib/api";
import type { FieldSpec, FieldValue, FormValues } from "@/lib/fields";
import {
  buildPayload,
  initialValues,
  rebase,
  sameValue,
  splitIssues,
  validateField,
  type FormMode,
} from "@/lib/form";
import { fieldLabel } from "@/lib/labels";
import { errorMessage, invalidateData, useMetaSchema } from "@/lib/queries";
import type { EntityType, Row, WriteResult } from "@/lib/types";

// 记录表单的状态：值、错误、提交、版本冲突。
// - 校验时机：离开字段时（改过才校验）和提交时；输入时只清掉已经修好的错误。
// - 提交失败时焦点移到第一个出错的字段；出错的字段在「更多」里时自动展开。
// - 新建带 Idempotency-Key（同一个表单重试用同一个）；编辑只提交改过的字段，带 version。
// - 409 版本冲突：保留输入，提示「数据已被修改」；「刷新后重试」取最新记录，
//   保留用户改过的字段再提交；用户和别处改了同一个字段时先停下，让用户确认。

export interface SubmitContext {
  mode: FormMode;
  version: number | null;
  requestId: string;
}

export interface UseRecordFormOptions {
  type: EntityType;
  fields: FieldSpec[];
  /** 编辑的记录；没有时是新建 */
  record?: Row | null;
  /** 新建时的默认值 */
  defaults?: Record<string, unknown>;
  /** 新建时一起提交、不显示的字段（例如所属订阅） */
  hidden?: Record<string, unknown>;
  /** 自定义提交（例如余额观测走 /api/balances）；默认是通用记录的新建或更新 */
  submit?: (data: Record<string, unknown>, ctx: SubmitContext) => Promise<unknown>;
  /** 保存成功后（已刷新数据）；编辑时没有改动直接调用，result 为 null */
  onSaved?: (result: unknown) => void;
}

export interface ConflictState {
  /** 用户和别处都改了的字段 */
  overlap: string[];
  /** 已经按最新记录合并过，再保存即可 */
  rebased: boolean;
}

export function useRecordForm({
  type,
  fields,
  record,
  defaults,
  hidden,
  submit,
  onSaved,
}: UseRecordFormOptions) {
  const formId = useId();
  const meta = useMetaSchema(type).data;
  const mode: FormMode = record ? "edit" : "create";
  const [base, setBase] = useState<Row | null>(record ?? null);
  const [initial, setInitial] = useState<FormValues>(() => initialValues(fields, record, defaults));
  const [values, setValues] = useState<FormValues>(initial);
  const valuesRef = useRef(values);
  valuesRef.current = values;
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [conflict, setConflict] = useState<ConflictState | null>(null);
  const [pending, setPending] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const touched = useRef(new Set<string>());
  const requestId = useRef(newRequestId());

  const specs = useMemo(() => new Map(fields.map((f) => [f.name, f])), [fields]);
  const idFor = useCallback((name: string) => `${formId}-${name}`, [formId]);

  const setValue = useCallback(
    (name: string, value: FieldValue) => {
      touched.current.add(name);
      const spec = specs.get(name);
      setValues((prev) => {
        const next = { ...prev, [name]: value };
        for (const r of spec?.resets ?? []) {
          const target = specs.get(r);
          next[r] = target?.kind === "bool" ? false : target?.kind === "tags" ? [] : "";
        }
        return next;
      });
      setErrors((prev) => {
        if (!prev[name] || !spec) return prev;
        const err = validateField(spec, value, mode, meta);
        if (err) return prev;
        const { [name]: _fixed, ...rest } = prev;
        return rest;
      });
    },
    [specs, mode, meta],
  );

  const blur = useCallback(
    (name: string) => {
      const spec = specs.get(name);
      if (!spec || !touched.current.has(name)) return;
      const err = validateField(spec, valuesRef.current[name] ?? "", mode, meta);
      setErrors((prev) => {
        if (err) return { ...prev, [name]: err };
        if (!prev[name]) return prev;
        const { [name]: _ok, ...rest } = prev;
        return rest;
      });
    },
    [specs, mode, meta],
  );

  const showErrors = useCallback(
    (next: Record<string, string>) => {
      setErrors(next);
      const first = fields.find((f) => next[f.name]);
      if (!first) return;
      if (first.more) setMoreOpen(true);
      requestAnimationFrame(() => {
        const el = document.getElementById(idFor(first.name));
        el?.focus();
        el?.scrollIntoView({ block: "nearest" });
      });
    },
    [fields, idFor],
  );

  const dirty = useMemo(
    () => fields.some((f) => !sameValue(values[f.name], initial[f.name])),
    [fields, values, initial],
  );

  const run = useCallback(
    async (current: FormValues, currentInitial: FormValues, currentBase: Row | null) => {
      setFormError(null);
      const payload = buildPayload(fields, current, currentInitial, mode, meta);
      if (Object.keys(payload.errors).length > 0) {
        showErrors(payload.errors);
        setFormError("请先修正标出的字段");
        return false;
      }
      if (mode === "edit" && payload.changed.length === 0) {
        onSaved?.(null);
        return true;
      }
      setPending(true);
      try {
        const ctx: SubmitContext = {
          mode,
          version: currentBase?.version ?? null,
          requestId: requestId.current,
        };
        const data = mode === "create" ? { ...hidden, ...payload.data } : payload.data;
        let result: unknown;
        if (submit) result = await submit(data, ctx);
        else if (mode === "create") result = await api.create(type, data, ctx.requestId);
        else result = await api.update(type, currentBase!.id, currentBase!.version, data);
        await invalidateData();
        requestId.current = newRequestId();
        setConflict(null);
        const record = (result as WriteResult | null)?.record;
        if (mode === "edit" && record) {
          setBase(record);
          const fresh = initialValues(fields, record);
          setInitial(fresh);
          setValues(fresh);
        }
        onSaved?.(result);
        return true;
      } catch (error) {
        if (error instanceof ApiError && error.code === "version_conflict") {
          setConflict({ overlap: [], rebased: false });
          setFormError(null);
        } else if (error instanceof ApiError && error.code === "validation_failed") {
          const { byField, rest } = splitIssues(
            error.issues,
            fields.map((f) => f.name),
          );
          showErrors(byField);
          setFormError(rest.length ? rest.join("；") : "请先修正标出的字段");
        } else {
          setFormError(errorMessage(error));
        }
        return false;
      } finally {
        setPending(false);
      }
    },
    [fields, mode, meta, hidden, submit, type, onSaved, showErrors],
  );

  const save = useCallback(() => run(values, initial, base), [run, values, initial, base]);

  /** 「刷新后重试」：取最新记录，保留用户改过的字段；没有同时改过的字段就直接再保存。 */
  const refreshAndRetry = useCallback(async () => {
    if (!base) return false;
    setPending(true);
    let latest: Row;
    try {
      latest = await api.get(type, base.id);
    } catch (error) {
      setPending(false);
      setFormError(errorMessage(error));
      return false;
    }
    setPending(false);
    const merged = rebase(fields, initial, values, latest);
    setBase(latest);
    setInitial(merged.initial);
    setValues(merged.values);
    if (merged.overlap.length > 0) {
      setConflict({ overlap: merged.overlap, rebased: true });
      return false;
    }
    return run(merged.values, merged.initial, latest);
  }, [base, type, fields, initial, values, run]);

  const overlapText = conflict?.overlap.length
    ? conflict.overlap.map((n) => specs.get(n)?.label ?? fieldLabel(n)).join("、")
    : null;

  return {
    mode,
    meta,
    values,
    initial,
    errors,
    formError,
    conflict,
    overlapText,
    pending,
    dirty,
    moreOpen,
    setMoreOpen,
    setValue,
    blur,
    save,
    refreshAndRetry,
    idFor,
    /** 当前编辑的记录（冲突合并后是最新的那一版） */
    base,
  };
}

export type RecordFormState = ReturnType<typeof useRecordForm>;
