import { ArrowRightLeft, Boxes, FolderTree, UserRound } from "lucide-react";
import { Tabs } from "@/components/ui/tabs";
import type { LibraryTab } from "@/lib/search-params";
import { AccountsTab } from "./accounts";
import { CategoriesTab } from "./categories";
import { useLibraryState } from "./library-ui";
import { RatesTab } from "./rates";
import { ServicesTab } from "./services";

// 资料页（.ui/layouts.md）：页签 服务 / 账号 / 分类与标签 / 汇率。
// 桌面：页签 → 一行工具条 → 表格（表头吸顶）+ 选中对象的详情栏，各自滚动；手机：整页滚动的列表，详情是全屏页。
// 页签、搜索词、选中的对象都在地址里（?tab= &q= &id=），切换用 replace，不新增历史。

const TABS: { value: LibraryTab; label: string; icon: typeof Boxes }[] = [
  { value: "services", label: "服务", icon: Boxes },
  { value: "accounts", label: "账号", icon: UserRound },
  { value: "categories", label: "分类与标签", icon: FolderTree },
  { value: "rates", label: "汇率", icon: ArrowRightLeft },
];

export function LibraryPage() {
  const state = useLibraryState();
  const body =
    state.tab === "accounts" ? (
      <AccountsTab state={state} />
    ) : state.tab === "categories" ? (
      <CategoriesTab state={state} />
    ) : state.tab === "rates" ? (
      <RatesTab state={state} />
    ) : (
      <ServicesTab state={state} />
    );

  // 手机上打开了详情：详情占满，不显示页签
  if (!state.desktop && state.id && (state.tab === "services" || state.tab === "accounts")) {
    return body;
  }

  return (
    <div className={state.desktop ? "flex h-full min-h-0 flex-col" : "grid gap-3"}>
      <Tabs
        aria-label="资料"
        value={state.tab}
        onValueChange={state.setTab}
        options={TABS}
        className={state.desktop ? "shrink-0 bg-card px-4" : "-mx-4 px-3"}
      />
      {body}
    </div>
  );
}
