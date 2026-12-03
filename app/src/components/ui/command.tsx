import { useId, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { cn } from "cn";
import { Dialog as DialogPrimitive } from "@base-ui/react/dialog";
import { CornerDownLeft, LoaderCircle, Plus, Search, type LucideIcon } from "lucide-react";
import { Kbd } from "./kbd";

// 命令面板（桌面 Ctrl+K 搜索）：输入框 + 结果列表，↑↓ 选择、Enter 打开，Esc 先清空再关闭。
// 结果末尾固定一项「新建订阅「q」」，搜不到也能直接用输入的名字新建。
// 搜索本身由调用方做（服务端的 q 参数），这里只负责展示和键盘操作；输入法组字时的 Enter 不触发。

export interface CommandItem {
  id: string;
  label: string;
  /** 名字后面的淡色小字，例如套餐 */
  detail?: string;
  /** 第二行小字，例如下次扣费 */
  hint?: ReactNode;
  icon?: LucideIcon;
  /** 图标位置的自定义内容（首字母方块、分类小方章等） */
  leading?: ReactNode;
  /** 右侧内容（状态徽标等） */
  trailing?: ReactNode;
  /** 分组名；同组的项连在一起，按第一次出现的顺序排 */
  group?: string;
  onSelect: () => void;
}

export interface CommandPaletteProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  query: string;
  onQueryChange: (query: string) => void;
  items: CommandItem[];
  /** 正在搜索：输入框右侧转圈，旧结果保留 */
  loading?: boolean;
  /** 结果末尾的新建项；不给时没有 */
  create?: { label: (query: string) => string; onSelect: (query: string) => void };
  /** 还没输入时列表的内容 */
  idle?: ReactNode;
  /** 没有结果时的说明 */
  emptyText?: (query: string) => string;
  placeholder?: string;
}

interface Option {
  id: string;
  item: CommandItem | null;
  label: string;
  onSelect: () => void;
}

export function CommandPalette({
  open,
  onOpenChange,
  query,
  onQueryChange,
  items,
  loading = false,
  create,
  idle,
  emptyText = (q) => `没有找到「${q}」`,
  placeholder = "搜索",
}: CommandPaletteProps) {
  const baseId = useId();
  const listId = `${baseId}-list`;
  const inputRef = useRef<HTMLInputElement>(null);
  const q = query.trim();

  const options: Option[] = items.map((item) => ({
    id: item.id,
    item,
    label: item.label,
    onSelect: item.onSelect,
  }));
  if (create && q) {
    options.push({
      id: "create",
      item: null,
      label: create.label(q),
      onSelect: () => create.onSelect(q),
    });
  }

  // 输入变化后高亮回到第一项
  const [active, setActive] = useState(0);
  const [activeFor, setActiveFor] = useState(query);
  if (activeFor !== query) {
    setActiveFor(query);
    setActive(0);
  }
  const current = Math.min(active, options.length - 1);
  const optionId = (o: Option) => `${baseId}-o-${o.id}`;
  const activeOption = current >= 0 ? options[current] : undefined;

  function choose(index: number) {
    const o = options[index];
    if (!o) return;
    onOpenChange(false);
    o.onSelect();
  }

  function onKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (e.nativeEvent.isComposing || e.keyCode === 229) return;
    const n = options.length;
    if (n === 0) return;
    let next: number | null = null;
    if (e.key === "ArrowDown") next = (current + 1) % n;
    else if (e.key === "ArrowUp") next = (current - 1 + n) % n;
    else if (e.key === "Enter") {
      e.preventDefault();
      choose(current);
      return;
    }
    if (next === null) return;
    e.preventDefault();
    setActive(next);
    document.getElementById(optionId(options[next]!))?.scrollIntoView({ block: "nearest" });
  }

  // 分组：保持传入顺序，同组连在一起
  const groups: { name: string | undefined; options: { option: Option; index: number }[] }[] = [];
  options.forEach((option, index) => {
    const name = option.item?.group;
    const last = groups.at(-1);
    if (option.item === null || !last || last.name !== name)
      groups.push({ name: option.item ? name : undefined, options: [] });
    groups.at(-1)!.options.push({ option, index });
  });

  const showEmpty = q !== "" && items.length === 0 && !loading;

  return (
    <DialogPrimitive.Root
      open={open}
      onOpenChange={(next, details) => {
        // Esc：有输入时先清空，再按一次才关闭
        if (!next && details.reason === "escape-key" && query) {
          details.cancel();
          onQueryChange("");
          return;
        }
        onOpenChange(next);
      }}
      modal="trap-focus"
    >
      <DialogPrimitive.Portal>
        <DialogPrimitive.Backdrop
          className={cn(
            "overlay-backdrop fixed inset-0 z-50 bg-scrim transition-opacity duration-150 ease-ui",
            "data-[starting-style]:opacity-0 data-[ending-style]:opacity-0",
          )}
        />
        <DialogPrimitive.Popup
          aria-label="搜索"
          initialFocus={inputRef}
          className={cn(
            "fixed top-[calc(var(--titlebar-h)+48px)] left-1/2 z-50 w-[min(620px,calc(100vw-32px))] -translate-x-1/2",
            "overflow-hidden overscroll-contain rounded-[16px] bg-card text-ink shadow-[var(--shadow-modal)] outline-none",
            "transition-[opacity,scale] duration-150 ease-ui data-[starting-style]:scale-97 data-[starting-style]:opacity-0",
            "data-[ending-style]:scale-97 data-[ending-style]:opacity-0",
          )}
        >
          <div className="flex items-center gap-2.5 border-b border-line px-4">
            <Search aria-hidden className="size-5 shrink-0 text-ink-3" />
            <input
              ref={inputRef}
              role="combobox"
              aria-expanded
              aria-controls={listId}
              aria-autocomplete="list"
              aria-activedescendant={activeOption ? optionId(activeOption) : undefined}
              value={query}
              onChange={(e) => onQueryChange(e.target.value)}
              onKeyDown={onKeyDown}
              placeholder={placeholder}
              autoComplete="off"
              spellCheck={false}
              className="h-14 min-w-0 flex-1 bg-transparent text-[17px] outline-none placeholder:text-ink-3 [&::-webkit-search-cancel-button]:hidden"
              type="search"
            />
            {loading && (
              <LoaderCircle aria-hidden className="size-4 shrink-0 animate-spin text-ink-3" />
            )}
            <Kbd>Esc</Kbd>
          </div>
          <div
            id={listId}
            role="listbox"
            aria-label="搜索结果"
            className="overlay-scroll max-h-[min(380px,calc(100dvh-var(--titlebar-h)-180px))] p-2 empty:hidden"
          >
            {!q && options.length === 0 && idle}
            {showEmpty && <p className="px-3 py-3 text-[14px] text-ink-2">{emptyText(q)}</p>}
            {groups.map((group, gi) => (
              <div
                key={group.name ?? `group-${gi}`}
                role="group"
                aria-label={group.name}
                className={cn(
                  gi > 0 &&
                    group.options[0]?.option.item === null &&
                    "mt-1 border-t border-line pt-1",
                )}
              >
                {group.name && (
                  <div className="px-3 pt-2 pb-1 text-[12px] font-medium text-ink-3">
                    {group.name}
                  </div>
                )}
                {group.options.map(({ option, index }) => (
                  <CommandRow
                    key={option.id}
                    id={optionId(option)}
                    option={option}
                    active={index === current}
                    onHover={() => setActive(index)}
                    onChoose={() => choose(index)}
                  />
                ))}
              </div>
            ))}
          </div>
        </DialogPrimitive.Popup>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}

function CommandRow({
  id,
  option,
  active,
  onHover,
  onChoose,
}: {
  id: string;
  option: Option;
  active: boolean;
  onHover: () => void;
  onChoose: () => void;
}) {
  const item = option.item;
  const Icon = item ? item.icon : Plus;
  return (
    <div
      id={id}
      role="option"
      aria-selected={active}
      onPointerMove={onHover}
      onClick={onChoose}
      className={cn(
        "flex min-h-[52px] cursor-pointer items-center gap-3 rounded-[10px] px-3 py-1.5 select-none",
        active && "bg-sunk",
      )}
    >
      {item?.leading ??
        (Icon && (
          <span className="grid size-[34px] shrink-0 place-items-center rounded-[9px] bg-sunk text-ink-2">
            <Icon aria-hidden className="size-[18px]" />
          </span>
        ))}
      <span className="flex min-w-0 flex-1 flex-col">
        <span className={cn("truncate text-[15px]", !item && "font-medium")}>
          {option.label}
          {item?.detail && <span className="ml-1.5 text-ink-3">{item.detail}</span>}
        </span>
        {item?.hint && <span className="truncate text-[12.5px] text-ink-3">{item.hint}</span>}
      </span>
      {item?.trailing}
      {active && <CornerDownLeft aria-hidden className="size-4 shrink-0 text-ink-3" />}
    </div>
  );
}
