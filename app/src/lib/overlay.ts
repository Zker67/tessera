import { useCallback } from "react";
import { useNavigate, useRouter, useSearch } from "@tanstack/react-router";

// 大弹层（新建面板、手机上的筛选面板等）的开关放在地址的 ?overlay= 里：
// 打开时新增一条历史，关闭时退回这一条。MyGo 在 Android 上把返回键当成浏览器后退，
// 这样返回键会先关掉弹层，而不是离开当前页。
// 关闭后要去别的页面时，直接 navigate({ ..., replace: true })，用新页面替换掉弹层这条历史。

/** 由 useOverlay 打开的弹层所在的历史位置；地址是直接打开的（没有可退回的那一条）时没有记录。 */
const openedAt = new Map<string, number>();

export interface OverlaySearch {
  /** 当前打开的弹层名 */
  overlay?: string;
  /** 新建弹层的预填名称（例如搜索里的「新建订阅「q」」） */
  draft?: string;
}

export function validateOverlaySearch(search: Record<string, unknown>): OverlaySearch {
  return {
    overlay: typeof search.overlay === "string" && search.overlay ? search.overlay : undefined,
    draft: typeof search.draft === "string" && search.draft ? search.draft : undefined,
  };
}

export interface Overlay {
  open: boolean;
  /** 预填内容（打开时传入的 draft） */
  draft: string | undefined;
  show: (draft?: string) => void;
  hide: () => void;
  /** 给 Dialog / Sheet 的 onOpenChange 用 */
  setOpen: (open: boolean) => void;
}

export function useOverlay(name: string): Overlay {
  const search = useSearch({ strict: false }) as OverlaySearch;
  const navigate = useNavigate();
  const router = useRouter();
  const open = search.overlay === name;

  const isOpenNow = useCallback(
    () => (router.state.location.search as OverlaySearch).overlay === name,
    [name, router],
  );

  const show = useCallback(
    (draft?: string) => {
      if (isOpenNow()) return;
      openedAt.set(name, router.history.location.state.__TSR_index + 1);
      void navigate({
        to: ".",
        search: (prev: Record<string, unknown>) => ({
          ...prev,
          overlay: name,
          draft: draft || undefined,
        }),
      });
    },
    [name, navigate, router, isOpenNow],
  );

  const hide = useCallback(() => {
    if (!isOpenNow()) return;
    const at = openedAt.get(name);
    openedAt.delete(name);
    if (at !== undefined && router.history.location.state.__TSR_index === at) {
      router.history.back();
      return;
    }
    void navigate({
      to: ".",
      search: (prev: Record<string, unknown>) => ({
        ...prev,
        overlay: undefined,
        draft: undefined,
      }),
      replace: true,
    });
  }, [name, navigate, router, isOpenNow]);

  const setOpen = useCallback((next: boolean) => (next ? show() : hide()), [show, hide]);

  return { open, draft: open ? search.draft : undefined, show, hide, setOpen };
}
