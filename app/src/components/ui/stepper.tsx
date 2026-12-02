import { cn } from "cn";
import { Minus, Plus } from "lucide-react";

// 步进器：− 数值 + ，可带快捷值（例如提醒提前量「1 天 / 3 天 / 7 天 / 14 天」）。

export interface StepperProps {
  value: number;
  onValueChange: (value: number) => void;
  min?: number;
  max?: number;
  step?: number;
  /** 数值的显示方式，例如 0 显示「当天」 */
  format?: (value: number) => string;
  /** 快捷值 */
  presets?: number[];
  "aria-label": string;
  className?: string;
}

export function Stepper({
  value,
  onValueChange,
  min = 0,
  max = 999,
  step = 1,
  format = String,
  presets,
  className,
  ...aria
}: StepperProps) {
  const clamp = (v: number) => Math.min(max, Math.max(min, v));
  const btn =
    "grid size-11 place-items-center rounded-[8px] text-ink-2 transition-[background-color,color,scale] duration-120 ease-ui " +
    "hover:bg-card hover:text-ink active:scale-[0.94] disabled:pointer-events-none disabled:opacity-35 desk:size-8";
  return (
    <div className={cn("flex flex-wrap items-center gap-2", className)}>
      <div
        role="spinbutton"
        tabIndex={0}
        aria-valuenow={value}
        aria-valuemin={min}
        aria-valuemax={max}
        aria-valuetext={format(value)}
        {...aria}
        onKeyDown={(e) => {
          if (e.key === "ArrowUp" || e.key === "ArrowRight") onValueChange(clamp(value + step));
          else if (e.key === "ArrowDown" || e.key === "ArrowLeft")
            onValueChange(clamp(value - step));
          else return;
          e.preventDefault();
        }}
        className="flex items-center gap-1 rounded-[10px] bg-sunk p-[3px] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
      >
        <button
          type="button"
          tabIndex={-1}
          aria-label="减少"
          className={btn}
          disabled={value <= min}
          onClick={() => onValueChange(clamp(value - step))}
        >
          <Minus aria-hidden className="size-4" />
        </button>
        <span className="num min-w-14 text-center text-[18px] font-semibold desk:min-w-12 desk:text-[16px]">
          {format(value)}
        </span>
        <button
          type="button"
          tabIndex={-1}
          aria-label="增加"
          className={btn}
          disabled={value >= max}
          onClick={() => onValueChange(clamp(value + step))}
        >
          <Plus aria-hidden className="size-4" />
        </button>
      </div>
      {presets?.map((p) => (
        <button
          key={p}
          type="button"
          aria-pressed={p === value}
          onClick={() => onValueChange(clamp(p))}
          className={cn(
            "h-9 rounded-full border px-3 text-[14px] transition-colors duration-120 ease-ui desk:h-7 desk:px-2.5 desk:text-[13px]",
            p === value
              ? "border-ink bg-ink text-on-ink"
              : "border-line bg-card text-ink-2 hover:text-ink",
          )}
        >
          {format(p)}
        </button>
      ))}
    </div>
  );
}
