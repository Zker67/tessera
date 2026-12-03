import { useId, type ReactNode } from "react";
import { cn } from "cn";
import { AnimatePresence, motion } from "motion/react";
import { CircleAlert, type LucideIcon } from "lucide-react";
import { motionTokens } from "@/lib/motion";
import { InfoTip } from "./info-tip";

// 表单字段：标签（带图标）+ 控件 + 就地错误。保存失败时错误写在字段下面，不只弹提示。
// 必填在标签后标「*」；补充说明收进标签旁的问号 tooltip。错误不做成实时播报区域：
// 提交失败时焦点会移到第一个出错的字段，读屏通过 aria-describedby 读出错误。

export interface FieldControlProps {
  id: string;
  "aria-invalid": boolean;
  "aria-required"?: boolean;
  "aria-describedby"?: string;
}

export interface FieldProps {
  label: string;
  icon?: LucideIcon;
  /** 字段错误；有值时控件标红 */
  error?: string | null;
  /** 标签右侧的补充（例如「可选」、说明按钮） */
  aside?: ReactNode;
  /** 控件的 id（表单要按 id 把焦点移到出错的字段）；默认自动生成 */
  id?: string;
  required?: boolean;
  /** 补充说明（tooltip） */
  hint?: string;
  className?: string;
  children: (control: FieldControlProps) => ReactNode;
}

export function Field({
  label,
  icon: Icon,
  error,
  aside,
  id: givenId,
  required,
  hint,
  className,
  children,
}: FieldProps) {
  const autoId = useId();
  const id = givenId ?? autoId;
  const errorId = `${id}-error`;
  return (
    <div className={cn("grid gap-1.5", className)}>
      <div className="flex items-center gap-1.5">
        <label htmlFor={id} className="inline-flex items-center gap-1.5 text-[13px] text-ink-2">
          {Icon && <Icon aria-hidden className="size-4" />}
          {label}
          {required && (
            <span aria-hidden className="text-red">
              *
            </span>
          )}
        </label>
        {hint && <InfoTip content={hint} label={`${label}的说明`} />}
        {aside && <span className="ml-auto text-[12.5px] text-ink-3">{aside}</span>}
      </div>
      {children({
        id,
        "aria-invalid": error ? true : false,
        "aria-required": required || undefined,
        "aria-describedby": error ? errorId : undefined,
      })}
      <AnimatePresence initial={false}>
        {error && (
          <motion.p
            id={errorId}
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: "auto" }}
            exit={{ opacity: 0, height: 0 }}
            transition={motionTokens.base}
            className="flex items-start gap-1.5 overflow-hidden text-[12.5px] text-red"
          >
            <CircleAlert aria-hidden className="mt-px size-3.5 shrink-0" />
            {error}
          </motion.p>
        )}
      </AnimatePresence>
    </div>
  );
}
