import { cn } from "cn";
import type { CycleMode, CycleState, CycleUnit } from "@/lib/cycle";
import { Segmented } from "./segmented";

// 计费周期：「每 [N] [月 / 年]」，另有一次性、不适用、未知（换算见 lib/cycle.ts）。

const MODES: { value: CycleMode; label: string }[] = [
  { value: "recurring", label: "周期" },
  { value: "one_time", label: "一次性" },
  { value: "not_applicable", label: "不适用" },
  { value: "unknown", label: "未知" },
];

export interface CyclePickerProps {
  value: CycleState;
  onValueChange: (value: CycleState) => void;
  id?: string;
  "aria-invalid"?: boolean;
  "aria-describedby"?: string;
  disabled?: boolean;
}

export function CyclePicker({ value, onValueChange, id, disabled, ...aria }: CyclePickerProps) {
  return (
    <div className="grid gap-2">
      <Segmented
        aria-label="周期类型"
        value={value.mode}
        options={MODES}
        onValueChange={(mode) => onValueChange({ ...value, mode })}
      />
      {value.mode === "recurring" && (
        <div className="flex items-center gap-2 text-[15px] desk:text-[14px]">
          <span className="text-ink-2">每</span>
          <input
            id={id}
            {...aria}
            disabled={disabled}
            value={value.count}
            inputMode="numeric"
            maxLength={3}
            aria-label="周期数"
            onChange={(e) => onValueChange({ ...value, count: e.target.value.replace(/\D/g, "") })}
            className={cn(
              "num h-12 w-16 rounded-[8px] border border-line bg-card text-center text-[19px] outline-none",
              "transition-[border-color,box-shadow] duration-120 ease-ui hover:border-ink-3 focus:border-ink",
              "focus:shadow-[0_0_0_3px_color-mix(in_srgb,var(--ink)_12%,transparent)] aria-[invalid=true]:border-red desk:h-[38px] desk:text-[17px]",
            )}
          />
          <Segmented<CycleUnit>
            aria-label="周期单位"
            value={value.unit}
            options={[
              { value: "month", label: "月" },
              { value: "year", label: "年" },
            ]}
            onValueChange={(unit) => onValueChange({ ...value, unit })}
            className="w-32"
          />
        </div>
      )}
    </div>
  );
}
