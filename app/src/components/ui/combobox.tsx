import { useId, useRef, useState, type KeyboardEvent } from "react";
import { cn } from "cn";
import { Check, ChevronDown, LoaderCircle, Plus, Search, type LucideIcon } from "lucide-react";
import { looseMatch, normalizeText } from "@/lib/search";
import { optionClass, PickerPopover, pickerTriggerClass } from "./popover";

// 可搜索的选择器：服务、分类、账号这类来自真实数据的选项。搜索宽松匹配；
// 搜不到时末尾有「新建「q」」，直接用输入的名字新建（zker67-ui-way「添加要另开表单」）。
// ↑↓ 选择，Enter 确认（输入法组字时不触发），Esc 关闭。

export interface ComboOption {
  value: string;
  label: string;
  /** 名字后面的淡色补充 */
  detail?: string;
}

export interface ComboboxProps {
  value: string;
  onValueChange: (value: string) => void;
  options: ComboOption[];
  placeholder?: string;
  icon?: LucideIcon;
  /** 可以不选：列表最前面有一项「不选」 */
  clearable?: boolean;
  clearLabel?: string;
  /** 搜不到时新建；返回新记录的 id。失败时抛错（调用方提示），浮层保持打开 */
  onCreate?: (query: string) => Promise<string>;
  createLabel?: (query: string) => string;
  disabled?: boolean;
  id?: string;
  "aria-invalid"?: boolean;
  "aria-describedby"?: string;
  "aria-label"?: string;
  className?: string;
}

interface Row {
  key: string;
  label: string;
  detail?: string;
  selected?: boolean;
  icon?: LucideIcon;
  run: () => void;
}

export function Combobox({
  value,
  onValueChange,
  options,
  placeholder = "请选择",
  icon: Icon,
  clearable = false,
  clearLabel = "不选",
  onCreate,
  createLabel = (q) => `新建「${q}」`,
  disabled,
  className,
  ...aria
}: ComboboxProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const [creating, setCreating] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const listId = useId();
  const current = options.find((o) => o.value === value);
  const q = query.trim();

  function choose(next: string) {
    onValueChange(next);
    setOpen(false);
    setQuery("");
  }

  const rows: Row[] = [];
  if (clearable && !q) {
    rows.push({ key: "", label: clearLabel, selected: value === "", run: () => choose("") });
  }
  for (const o of options) {
    if (!looseMatch([o.label, o.detail], q)) continue;
    rows.push({
      key: o.value,
      label: o.label,
      detail: o.detail,
      selected: o.value === value,
      run: () => choose(o.value),
    });
  }
  const exact = options.some((o) => normalizeText(o.label) === normalizeText(q));
  if (onCreate && q && !exact) {
    rows.push({
      key: "__create",
      label: createLabel(q),
      icon: Plus,
      run: () => {
        if (creating) return;
        setCreating(true);
        onCreate(q)
          .then((id) => choose(id))
          .catch(() => undefined)
          .finally(() => setCreating(false));
      },
    });
  }
  const activeIndex = Math.min(active, Math.max(rows.length - 1, 0));

  function onKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      const step = e.key === "ArrowDown" ? 1 : -1;
      setActive((activeIndex + step + rows.length) % Math.max(rows.length, 1));
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (e.nativeEvent.isComposing || e.keyCode === 229) return;
      rows[activeIndex]?.run();
    }
  }

  return (
    <PickerPopover
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) {
          setQuery("");
          setActive(
            Math.max(
              0,
              rows.findIndex((r) => r.selected),
            ),
          );
        }
      }}
      initialFocus={inputRef}
      matchWidth
      className="w-[min(360px,calc(100vw-24px))] p-0"
      trigger={
        <button
          type="button"
          disabled={disabled}
          {...aria}
          aria-invalid={aria["aria-invalid"] || undefined}
          className={cn(pickerTriggerClass, className)}
        >
          {Icon && <Icon aria-hidden className="size-[18px] shrink-0 text-ink-2 desk:size-4" />}
          <span className={cn("min-w-0 flex-1 truncate", !current && "text-ink-3")}>
            {current ? current.label : placeholder}
            {current?.detail && <span className="ml-1.5 text-ink-3">{current.detail}</span>}
          </span>
          <ChevronDown
            aria-hidden
            className="size-4 shrink-0 text-ink-3 transition-transform duration-200 ease-ui group-data-[popup-open]/picker:rotate-180"
          />
        </button>
      }
    >
      <div className="sticky top-0 flex items-center gap-2 border-b border-line bg-card px-3">
        <Search aria-hidden className="size-4 shrink-0 text-ink-3" />
        <input
          ref={inputRef}
          type="search"
          role="combobox"
          aria-expanded
          aria-controls={listId}
          aria-activedescendant={rows[activeIndex] ? `${listId}-${activeIndex}` : undefined}
          aria-autocomplete="list"
          value={query}
          placeholder="搜索"
          spellCheck={false}
          autoComplete="off"
          enterKeyHint="go"
          onChange={(e) => {
            setQuery(e.target.value);
            setActive(0);
          }}
          onKeyDown={onKeyDown}
          className="h-12 min-w-0 flex-1 bg-transparent text-[16px] outline-none placeholder:text-ink-3 desk:h-10 desk:text-[14px] [&::-webkit-search-cancel-button]:hidden"
        />
      </div>
      <div id={listId} role="listbox" className="grid gap-0.5 p-1.5">
        {rows.map((row, i) => (
          <div
            key={row.key}
            id={`${listId}-${i}`}
            role="option"
            aria-selected={row.selected || false}
            data-active={i === activeIndex}
            onMouseMove={() => setActive(i)}
            onClick={row.run}
            className={cn(optionClass, row.key === "__create" && "font-medium")}
          >
            {row.key === "__create" && creating ? (
              <LoaderCircle aria-hidden className="size-4 shrink-0 animate-spin" />
            ) : (
              row.icon && <row.icon aria-hidden className="size-4 shrink-0" />
            )}
            <span className="min-w-0 flex-1 truncate">
              {row.label}
              {row.detail && <span className="ml-1.5 text-ink-3">{row.detail}</span>}
            </span>
            {row.selected && <Check aria-hidden className="size-4 shrink-0" />}
          </div>
        ))}
        {rows.length === 0 && <p className="px-2.5 py-3 text-[14px] text-ink-3">没有找到「{q}」</p>}
      </div>
    </PickerPopover>
  );
}
