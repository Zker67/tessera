import { useMemo, useState } from "react";
import { FolderTree, Pencil, Plus, Tag as TagIcon, Trash2 } from "lucide-react";
import { DeleteRecordDialog, RecordDialog } from "@/components/form/record-dialog";
import { CategorySeal } from "@/components/ticket/category-seal";
import { Button } from "@/components/ui/button";
import { IconButton } from "@/components/ui/icon-button";
import { api } from "@/lib/api";
import { categoryFields, tagFields } from "@/lib/fields";
import { invalidateData, notifyError, useCategories, useServices, useTags } from "@/lib/queries";
import { looseMatch, normalizeText } from "@/lib/search";
import type { Category, Tag } from "@/lib/types";
import { countBy, tagUsage } from "./library-data";
import {
  CountCell,
  DetailSection,
  ItemRow,
  LoadError,
  NoMatch,
  Toolbar,
  type LibraryState,
} from "./library-ui";

// 分类与标签：两列（手机上下排），各自增删改。内置分类只是模板，和自建的一样能改能删。
// 搜不到时可以直接用搜索词新建分类或标签。

type Editing =
  | { kind: "category"; record: Category | null; defaults?: Record<string, unknown> }
  | { kind: "tag"; record: Tag | null; defaults?: Record<string, unknown> }
  | null;

type Deleting = { kind: "category"; record: Category } | { kind: "tag"; record: Tag } | null;

export function CategoriesTab({ state }: { state: LibraryState }) {
  const categories = useCategories();
  const tags = useTags();
  const services = useServices(true);
  const [editing, setEditing] = useState<Editing>(null);
  const [deleting, setDeleting] = useState<Deleting>(null);

  const serviceCount = useMemo(() => countBy(services.data, (s) => s.category_id), [services.data]);
  const tagCount = useMemo(() => tagUsage(services.data), [services.data]);
  const cats = (categories.data ?? [])
    .filter((c) => looseMatch([c.name, c.description], state.q))
    .sort((a, b) => a.name.localeCompare(b.name));
  const tagRows = (tags.data ?? [])
    .filter((t) => looseMatch(t.name, state.q))
    .sort((a, b) => a.name.localeCompare(b.name));
  const q = state.q.trim();
  const exact =
    (categories.data ?? []).some((c) => normalizeText(c.name) === normalizeText(q)) ||
    (tags.data ?? []).some((t) => normalizeText(t.name) === normalizeText(q));

  async function quickCreate(kind: "categories" | "tags", name: string) {
    try {
      await api.create(kind, { name });
      await invalidateData();
      state.setQ("");
    } catch (error) {
      notifyError(error, kind === "categories" ? "分类没有建成" : "标签没有建成");
    }
  }

  const failed = [categories, tags].find((q) => q.isError && !q.data);
  const body = failed ? (
    <LoadError error={failed.error} onRetry={() => void failed.refetch()} />
  ) : (
    <div className="grid gap-3 desk:grid-cols-2 desk:items-start desk:p-5">
      {q && cats.length === 0 && tagRows.length === 0 && (
        <div className="desk:col-span-2">
          <NoMatch q={q} onClear={() => state.setQ("")} />
        </div>
      )}
      {q && !exact && (
        <div className="flex flex-wrap gap-2 desk:col-span-2">
          <Button icon={Plus} onClick={() => void quickCreate("categories", q)}>
            新建分类「{q}」
          </Button>
          <Button icon={Plus} onClick={() => void quickCreate("tags", q)}>
            新建标签「{q}」
          </Button>
        </div>
      )}
      <DetailSection
        icon={FolderTree}
        title="分类"
        count={cats.length}
        onAdd={() => setEditing({ kind: "category", record: null })}
        addLabel="新建分类"
      >
        {cats.map((c) => (
          <ItemRow
            key={c.id}
            leading={
              <span className="grid size-9 shrink-0 place-items-center rounded-[10px] bg-sunk">
                <CategorySeal category={c.name} />
              </span>
            }
            title={c.name}
            sub={c.description ?? undefined}
            trailing={
              <>
                <CountCell value={services.data ? (serviceCount.get(c.id) ?? 0) : undefined} />
                <span className="mr-1 text-[12.5px] text-ink-3">个服务</span>
                <IconButton
                  icon={Pencil}
                  label="编辑分类"
                  onClick={() => setEditing({ kind: "category", record: c })}
                />
                <IconButton
                  icon={Trash2}
                  label="删除分类"
                  onClick={() => setDeleting({ kind: "category", record: c })}
                />
              </>
            }
          />
        ))}
        {categories.data && categories.data.length === 0 && (
          <p className="px-2 pb-2 text-[14px] text-ink-3">还没有分类</p>
        )}
      </DetailSection>
      <DetailSection
        icon={TagIcon}
        title="标签"
        count={tagRows.length}
        onAdd={() => setEditing({ kind: "tag", record: null })}
        addLabel="新建标签"
      >
        {tagRows.map((t) => (
          <ItemRow
            key={t.id}
            icon={TagIcon}
            title={t.name}
            trailing={
              <>
                <CountCell value={services.data ? (tagCount.get(t.name) ?? 0) : undefined} />
                <span className="mr-1 text-[12.5px] text-ink-3">个服务</span>
                <IconButton
                  icon={Pencil}
                  label="重命名标签"
                  onClick={() => setEditing({ kind: "tag", record: t })}
                />
                <IconButton
                  icon={Trash2}
                  label="删除标签"
                  onClick={() => setDeleting({ kind: "tag", record: t })}
                />
              </>
            }
          />
        ))}
        {tags.data && tags.data.length === 0 && (
          <p className="px-2 pb-2 text-[14px] text-ink-3">还没有标签</p>
        )}
      </DetailSection>
    </div>
  );

  const toolbar = (
    <Toolbar
      count={categories.data ? cats.length : undefined}
      unit="个分类"
      q={state.q}
      onQ={state.setQ}
      placeholder="搜索分类和标签"
      createLabel="新建分类"
      onCreate={() => setEditing({ kind: "category", record: null })}
    />
  );

  return (
    <>
      {state.desktop ? (
        <div className="flex min-h-0 flex-1 flex-col">
          <div className="shrink-0 border-b border-line px-5 py-3">{toolbar}</div>
          <div className="min-h-0 flex-1 overflow-y-auto">{body}</div>
        </div>
      ) : (
        <div className="grid gap-3">
          {toolbar}
          {body}
        </div>
      )}
      <RecordDialog
        open={editing?.kind === "category"}
        onOpenChange={(open) => !open && setEditing(null)}
        type="categories"
        title={
          editing?.kind === "category" && editing.record
            ? `编辑分类「${editing.record.name}」`
            : "新建分类"
        }
        icon={FolderTree}
        size="sm"
        fields={categoryFields}
        record={editing?.kind === "category" ? editing.record : null}
      />
      <RecordDialog
        open={editing?.kind === "tag"}
        onOpenChange={(open) => !open && setEditing(null)}
        type="tags"
        title={editing?.kind === "tag" && editing.record ? "重命名标签" : "新建标签"}
        icon={TagIcon}
        size="sm"
        fields={tagFields}
        record={editing?.kind === "tag" ? editing.record : null}
      />
      <DeleteRecordDialog
        open={deleting !== null}
        onOpenChange={(open) => !open && setDeleting(null)}
        type={deleting?.kind === "tag" ? "tags" : "categories"}
        record={deleting?.record ?? null}
        name={deleting?.record.name ?? ""}
        consequence={
          deleting?.kind === "tag"
            ? "会从所有服务上移除这个标签，服务本身不受影响。"
            : "不会删除服务，原来属于这个分类的服务会变成未分类。"
        }
      />
    </>
  );
}
