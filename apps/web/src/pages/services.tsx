import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { PlusIcon, SearchIcon } from "lucide-react";
import { cn } from "cn";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  EmptyState,
  ErrorState,
  LoadingBlock,
  PageHeader,
  Pill,
  Section,
} from "@/components/common";
import { DeleteRecordDialog, RecordDialog, useDialogState } from "@/components/record-dialog";
import { AddButton, RowActions } from "@/components/sections";
import { categoryFields, serviceFields, tagFields } from "@/lib/fields";
import { useCategories, useServices, useTags } from "@/lib/queries";
import type { Category, Tag } from "@/lib/types";

export function ServicesPage() {
  return (
    <>
      <PageHeader title="服务" description="订阅所属的产品，以及它们的分类和标签" />
      <Tabs defaultValue="services">
        <TabsList>
          <TabsTrigger value="services">服务</TabsTrigger>
          <TabsTrigger value="categories">分类</TabsTrigger>
          <TabsTrigger value="tags">标签</TabsTrigger>
        </TabsList>
        <TabsContent value="services" className="mt-4">
          <ServiceList />
        </TabsContent>
        <TabsContent value="categories" className="mt-4">
          <Categories />
        </TabsContent>
        <TabsContent value="tags" className="mt-4">
          <Tags />
        </TabsContent>
      </Tabs>
    </>
  );
}

function ServiceList() {
  const [includeArchived, setIncludeArchived] = useState(false);
  const [text, setText] = useState("");
  const services = useServices(includeArchived);
  const categories = useCategories();
  const [creating, setCreating] = useState(false);
  const categoryName = new Map((categories.data ?? []).map((c) => [c.id, c.name]));
  const q = text.trim().toLowerCase();
  const list = (services.data ?? []).filter(
    (s) =>
      !q ||
      s.name.toLowerCase().includes(q) ||
      s.tags.some((t) => t.toLowerCase().includes(q)) ||
      (s.description ?? "").toLowerCase().includes(q),
  );

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-0 flex-1 basis-60">
          <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="按名称、标签或简介筛选"
            aria-label="筛选服务"
            className="pl-8"
          />
        </div>
        <label className="flex items-center gap-2 text-sm">
          <Checkbox
            checked={includeArchived}
            onCheckedChange={(c) => setIncludeArchived(c === true)}
          />
          包含已归档
        </label>
        <Button onClick={() => setCreating(true)}>
          <PlusIcon />
          新建服务
        </Button>
      </div>
      {services.isPending ? (
        <LoadingBlock rows={5} />
      ) : services.isError ? (
        <ErrorState error={services.error} onRetry={() => services.refetch()} />
      ) : list.length === 0 ? (
        <EmptyState
          title={q ? "没有匹配的服务" : "还没有服务"}
          description={q ? undefined : "新建订阅时也可以顺手创建服务"}
        />
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {list.map((s) => (
            <li key={s.id}>
              <Link
                to="/services/$id"
                params={{ id: s.id }}
                className={cn(
                  "flex h-full flex-col gap-2 rounded-xl border bg-card p-4 transition-colors hover:border-foreground/20 active:bg-muted",
                  s.archived_at && "opacity-60",
                )}
              >
                <div className="flex items-start justify-between gap-2">
                  <span className="font-medium">{s.name}</span>
                  {s.archived_at && <Pill tone="off">已归档</Pill>}
                </div>
                <span className="text-xs text-muted-foreground">
                  {s.category_id ? (categoryName.get(s.category_id) ?? "分类") : "未分类"}
                </span>
                {s.description && (
                  <p className="line-clamp-2 text-sm text-muted-foreground">{s.description}</p>
                )}
                {s.tags.length > 0 && (
                  <span className="mt-auto flex flex-wrap gap-1">
                    {s.tags.map((t) => (
                      <Pill key={t}>{t}</Pill>
                    ))}
                  </span>
                )}
              </Link>
            </li>
          ))}
        </ul>
      )}
      <RecordDialog
        open={creating}
        onOpenChange={setCreating}
        type="services"
        title="新建服务"
        fields={serviceFields((categories.data ?? []).map((c) => ({ value: c.id, label: c.name })))}
        record={null}
        wide
      />
    </div>
  );
}

function Categories() {
  const categories = useCategories();
  const services = useServices(true);
  const dialog = useDialogState<Category>();
  const [toDelete, setToDelete] = useState<Category | null>(null);
  const count = (id: string) => (services.data ?? []).filter((s) => s.category_id === id).length;
  return (
    <Section
      title="分类"
      description="每个服务最多属于一个分类"
      action={<AddButton onClick={dialog.openCreate}>新建分类</AddButton>}
    >
      {categories.isPending ? (
        <LoadingBlock rows={3} />
      ) : categories.isError ? (
        <ErrorState error={categories.error} onRetry={() => categories.refetch()} />
      ) : categories.data.length === 0 ? (
        <EmptyState title="还没有分类" />
      ) : (
        <ul className="divide-y">
          {categories.data.map((c) => (
            <li key={c.id} className="flex items-center justify-between gap-3 py-2.5">
              <div className="min-w-0">
                <p className="text-sm font-medium">{c.name}</p>
                <p className="text-xs text-muted-foreground">
                  {count(c.id)} 个服务{c.description && ` · ${c.description}`}
                </p>
              </div>
              <RowActions
                name={c.name}
                onEdit={() => dialog.openEdit(c)}
                onDelete={() => setToDelete(c)}
              />
            </li>
          ))}
        </ul>
      )}
      <RecordDialog
        open={dialog.open}
        onOpenChange={dialog.setOpen}
        type="categories"
        title={dialog.record ? "编辑分类" : "新建分类"}
        fields={categoryFields}
        record={dialog.record}
      />
      <DeleteRecordDialog
        open={toDelete !== null}
        onOpenChange={(o) => !o && setToDelete(null)}
        type="categories"
        record={toDelete}
        name={toDelete?.name ?? ""}
        consequence="不会删除服务，原来属于这个分类的服务会变成“未分类”。"
      />
    </Section>
  );
}

function Tags() {
  const tags = useTags();
  const services = useServices(true);
  const dialog = useDialogState<Tag>();
  const [toDelete, setToDelete] = useState<Tag | null>(null);
  const count = (name: string) => (services.data ?? []).filter((s) => s.tags.includes(name)).length;
  return (
    <Section
      title="标签"
      description="服务可以有多个标签；在服务表单里输入新标签会自动创建"
      action={<AddButton onClick={dialog.openCreate}>新建标签</AddButton>}
    >
      {tags.isPending ? (
        <LoadingBlock rows={3} />
      ) : tags.isError ? (
        <ErrorState error={tags.error} onRetry={() => tags.refetch()} />
      ) : tags.data.length === 0 ? (
        <EmptyState title="还没有标签" />
      ) : (
        <ul className="divide-y">
          {tags.data.map((t) => (
            <li key={t.id} className="flex items-center justify-between gap-3 py-2.5">
              <div>
                <p className="text-sm font-medium">{t.name}</p>
                <p className="text-xs text-muted-foreground">{count(t.name)} 个服务</p>
              </div>
              <RowActions
                name={t.name}
                onEdit={() => dialog.openEdit(t)}
                onDelete={() => setToDelete(t)}
              />
            </li>
          ))}
        </ul>
      )}
      <RecordDialog
        open={dialog.open}
        onOpenChange={dialog.setOpen}
        type="tags"
        title={dialog.record ? "重命名标签" : "新建标签"}
        fields={tagFields}
        record={dialog.record}
      />
      <DeleteRecordDialog
        open={toDelete !== null}
        onOpenChange={(o) => !o && setToDelete(null)}
        type="tags"
        record={toDelete}
        name={toDelete?.name ?? ""}
        consequence="会从所有服务上移除这个标签，服务本身不受影响。"
      />
    </Section>
  );
}
