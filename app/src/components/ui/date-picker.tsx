import { useState } from "react";
import { cn } from "cn";
import { CalendarDays, ChevronLeft, ChevronRight, X } from "lucide-react";
import { todayIso } from "@/lib/format";
import { isFlexDate } from "@/lib/form";
import { Input } from "./input";
import { PickerPopover } from "./popover";

// 日期输入：文本框 + 日历浮层（自建，不用系统日期控件）。
// 只有日期时写 YYYY-MM-DD；需要时间时可以直接在文本框里写 YYYY-MM-DDTHH:mm（灵活精度，见 docs/api.md）。
// 空着就是"未知"，不会自动填今天。建议日期（例如 cycle_preview 推出来的下次扣费日）显示成可点的胶囊。

const WEEKDAYS = ["一", "二", "三", "四", "五", "六", "日"];

function pad(n: number) {
  return String(n).padStart(2, "0");
}

function monthDays(year: number, month: number): (string | null)[] {
  const first = new Date(year, month, 1);
  const lead = (first.getDay() + 6) % 7; // 周一开始
  const count = new Date(year, month + 1, 0).getDate();
  const cells: (string | null)[] = Array.from({ length: lead }, () => null);
  for (let d = 1; d <= count; d++) cells.push(`${year}-${pad(month + 1)}-${pad(d)}`);
  return cells;
}

export interface CalendarProps {
  value: string | null;
  onSelect: (date: string) => void;
}

export function Calendar({ value, onSelect }: CalendarProps) {
  const today = todayIso();
  const base = value && isFlexDate(value) ? value.slice(0, 10) : today;
  const [cursor, setCursor] = useState(() => ({
    year: Number(base.slice(0, 4)),
    month: Number(base.slice(5, 7)) - 1,
  }));
  const shift = (step: number) =>
    setCursor(({ year, month }) => {
      const d = new Date(year, month + step, 1);
      return { year: d.getFullYear(), month: d.getMonth() };
    });
  const selected = value?.slice(0, 10);
  const nav =
    "grid size-10 place-items-center rounded-[8px] text-ink-2 hover:bg-sunk hover:text-ink desk:size-8";
  return (
    <div className="w-[min(308px,calc(100vw-40px))] p-1.5">
      <div className="mb-1.5 flex items-center justify-between">
        <button type="button" aria-label="上个月" className={nav} onClick={() => shift(-1)}>
          <ChevronLeft aria-hidden className="size-4" />
        </button>
        <span className="text-[15px] font-semibold desk:text-[14px]" aria-live="polite">
          <span className="num text-[17px]">{cursor.year}</span> 年{" "}
          <span className="num text-[17px]">{cursor.month + 1}</span> 月
        </span>
        <button type="button" aria-label="下个月" className={nav} onClick={() => shift(1)}>
          <ChevronRight aria-hidden className="size-4" />
        </button>
      </div>
      <div role="grid" className="grid grid-cols-7 gap-0.5 text-center">
        {WEEKDAYS.map((w) => (
          <span key={w} role="columnheader" className="py-1 text-[12px] text-ink-3">
            {w}
          </span>
        ))}
        {monthDays(cursor.year, cursor.month).map((day, i) =>
          day ? (
            <button
              key={day}
              type="button"
              role="gridcell"
              aria-selected={day === selected}
              aria-label={day}
              onClick={() => onSelect(day)}
              className={cn(
                "num h-10 rounded-[10px] text-[17px] transition-colors duration-120 ease-ui desk:h-9 desk:text-[16px]",
                day === selected
                  ? "bg-ink text-on-ink"
                  : "hover:bg-sunk " + (day === today ? "ring-1 ring-line ring-inset" : ""),
              )}
            >
              {Number(day.slice(8))}
            </button>
          ) : (
            <span key={`blank-${i}`} />
          ),
        )}
      </div>
    </div>
  );
}

export interface DateInputProps {
  value: string;
  onValueChange: (value: string) => void;
  /** 失焦时校验（表单在这里显示错误） */
  onBlur?: () => void;
  placeholder?: string;
  /** 可点选的建议日期 */
  suggestions?: { value: string; label: string }[];
  id?: string;
  "aria-invalid"?: boolean;
  "aria-describedby"?: string;
  disabled?: boolean;
}

export function DateInput({
  value,
  onValueChange,
  onBlur,
  placeholder = "未知",
  suggestions,
  disabled,
  ...aria
}: DateInputProps) {
  const [open, setOpen] = useState(false);
  return (
    <div className="grid gap-2">
      <Input
        {...aria}
        value={value}
        disabled={disabled}
        invalid={aria["aria-invalid"]}
        placeholder={placeholder}
        inputMode="numeric"
        spellCheck={false}
        autoComplete="off"
        className="num text-[18px] desk:text-[16px]"
        onChange={(e) => onValueChange(e.target.value)}
        onBlur={onBlur}
        end={
          <span className="-mr-1.5 flex shrink-0 items-center">
            {value && !disabled && (
              <button
                type="button"
                aria-label="清空日期"
                onClick={() => onValueChange("")}
                className="grid size-9 place-items-center rounded-full text-ink-3 hover:bg-sunk hover:text-ink desk:size-7"
              >
                <X aria-hidden className="size-4 desk:size-3.5" />
              </button>
            )}
            <PickerPopover
              open={open}
              onOpenChange={setOpen}
              align="end"
              trigger={
                <button
                  type="button"
                  aria-label="选择日期"
                  disabled={disabled}
                  className="grid size-9 place-items-center rounded-[8px] text-ink-2 hover:bg-sunk hover:text-ink data-[popup-open]:bg-sunk desk:size-7"
                >
                  <CalendarDays aria-hidden className="size-[18px] desk:size-4" />
                </button>
              }
            >
              <Calendar
                value={value || null}
                onSelect={(day) => {
                  onValueChange(day);
                  setOpen(false);
                }}
              />
            </PickerPopover>
          </span>
        }
      />
      {suggestions && suggestions.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {suggestions.map((s) => (
            <button
              key={s.value}
              type="button"
              aria-pressed={s.value === value}
              disabled={disabled}
              onClick={() => onValueChange(s.value)}
              className={cn(
                "inline-flex h-9 items-center gap-1 rounded-full border px-3 text-[14px] transition-colors duration-120 ease-ui desk:h-7 desk:px-2.5 desk:text-[13px]",
                s.value === value
                  ? "border-ink bg-ink text-on-ink"
                  : "border-line bg-card text-ink-2 hover:text-ink",
              )}
            >
              {s.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
