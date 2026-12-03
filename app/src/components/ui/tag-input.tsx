import { useState } from "react";
import { cn } from "cn";
import { Plus, Tag, X } from "lucide-react";
import { looseMatch, normalizeText } from "@/lib/search";

// 标签输入：已选的标签是带 × 的胶囊；输入后回车或逗号加入（输入法组字时不触发），
// 下面列出匹配的已有标签可以直接点；没有的标签保存时由服务端自动创建。

export interface TagInputProps {
  value: string[];
  onValueChange: (value: string[]) => void;
  /** 已有标签，用于提示 */
  suggestions?: string[];
  id?: string;
  "aria-invalid"?: boolean;
  "aria-describedby"?: string;
  disabled?: boolean;
}

export function TagInput({
  value,
  onValueChange,
  suggestions = [],
  disabled,
  ...aria
}: TagInputProps) {
  const [draft, setDraft] = useState("");
  const has = (t: string) => value.some((v) => normalizeText(v) === normalizeText(t));
  function add(raw: string) {
    const parts = raw
      .split(/[,，、]/)
      .map((t) => t.trim())
      .filter((t) => t && !has(t));
    if (parts.length) onValueChange([...value, ...parts]);
    setDraft("");
  }
  const matches = suggestions.filter((s) => !has(s) && looseMatch(s, draft)).slice(0, 8);

  return (
    <div className="grid gap-2">
      <div
        className={cn(
          "flex min-h-12 flex-wrap items-center gap-1.5 rounded-[8px] border border-line bg-card px-2 py-1.5",
          "transition-[border-color,box-shadow] duration-120 ease-ui focus-within:border-ink hover:border-ink-3",
          "focus-within:shadow-[0_0_0_3px_color-mix(in_srgb,var(--ink)_12%,transparent)] desk:min-h-[38px] desk:py-1",
          aria["aria-invalid"] && "border-red",
        )}
      >
        {value.map((t) => (
          <span
            key={t}
            className="inline-flex h-8 items-center gap-1 rounded-[8px] bg-sunk pr-1 pl-2.5 text-[14px] desk:h-7 desk:text-[13px]"
          >
            {t}
            <button
              type="button"
              aria-label={`移除标签 ${t}`}
              disabled={disabled}
              onClick={() => onValueChange(value.filter((v) => v !== t))}
              className="grid size-6 place-items-center rounded-full text-ink-3 hover:bg-card hover:text-ink"
            >
              <X aria-hidden className="size-3.5" />
            </button>
          </span>
        ))}
        <input
          {...aria}
          value={draft}
          disabled={disabled}
          placeholder={value.length ? "" : "输入后回车添加"}
          enterKeyHint="done"
          autoComplete="off"
          onChange={(e) => {
            const v = e.target.value;
            if (/[,，、]$/.test(v)) add(v);
            else setDraft(v);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              if (e.nativeEvent.isComposing || e.keyCode === 229) return;
              add(draft);
            } else if (e.key === "Backspace" && !draft && value.length) {
              onValueChange(value.slice(0, -1));
            }
          }}
          onBlur={() => draft.trim() && add(draft)}
          className="h-8 min-w-24 flex-1 bg-transparent px-1 text-[16px] outline-none placeholder:text-ink-3 desk:h-7 desk:text-[14px]"
        />
      </div>
      {matches.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {matches.map((s) => (
            <button
              key={s}
              type="button"
              disabled={disabled}
              onClick={() => add(s)}
              className="inline-flex h-8 items-center gap-1 rounded-full border border-dashed border-line px-2.5 text-[13.5px] text-ink-2 hover:border-ink-3 hover:text-ink desk:h-7 desk:text-[13px]"
            >
              {draft ? (
                <Plus aria-hidden className="size-3.5" />
              ) : (
                <Tag aria-hidden className="size-3.5" />
              )}
              {s}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
