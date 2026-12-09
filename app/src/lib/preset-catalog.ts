import type { Preset, PresetCatalog } from "./types";

// 预设目录的兜底：客户端和服务端可能不是同一版本（例如手机先更新、服务端还是旧的），
// 旧服务端返回的预设没有 plans 等新字段。在请求层把缺失的数组补成空数组，页面不会因此崩溃，
// 只是按单档预设显示。

type LooseCatalog = Partial<Omit<PresetCatalog, "presets">> & {
  presets?: (Partial<Preset> & Pick<Preset, "key" | "name">)[] | null;
};

export function normalizePresetCatalog(raw: LooseCatalog | null | undefined): PresetCatalog {
  return {
    version: raw?.version ?? 0,
    upstream: raw?.upstream ?? { repo: "", commit: "", license: "" },
    categories: raw?.categories ?? [],
    presets: (raw?.presets ?? []).map(
      (p) =>
        ({
          ...p,
          aliases: p.aliases ?? [],
          plans: p.plans ?? [],
        }) as Preset,
    ),
  };
}
