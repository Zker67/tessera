"""把预设图标统一转成小尺寸 WebP，写到 app/public/presets/<key>.webp。

在仓库根目录运行：

    uv run --with pillow python tools/presets/icons.py --src C:/Users/Windows/.tessera/subnook-ref

做这几件事：

1. 上游图标：Subnook 的 drawable-nodpi/preset_<key>.{png,jpg,webp}，等比缩放到 SIZE×SIZE
   居中放在透明画布上（保留透明底；完全不透明的图存成不带 alpha 的 WebP，体积更小）。
2. 增量预设复用上游图标：EXTRA_ICONS 里写成 ("upstream", <上游 key>) 的条目。
3. 增量预设用 Simple Icons（CC0）的单色 SVG：EXTRA_ICONS 里写成 ("simpleicons", <slug>) 的条目，
   下载固定版本的 SVG，用本文件里的小型路径光栅化器画成「品牌色底 + 白色（浅底时用深色）图形」。
   Pillow 不能渲染 SVG，这里只支持 Simple Icons 用到的 <path d="..."> 语法，不引入额外依赖。
4. Simple Icons 没有的品牌用官网图标：EXTRA_ICONS 里写成 ("favicon", <域名>) 的条目，
   通过 Google 网站图标服务取该域名最大的图标（PNG），边长不足 FAVICON_MIN 时跳过，免得放大后发糊。
   带透明的图标垫白底、四周留白，和上游的整块 App 图标观感一致。
5. 没有品牌图形的通用预设（房租、宽带等）和网站图标太小的品牌，用 Material Icons（Apache-2.0）
   的设计图标：EXTRA_ICONS 里写成 ("material", <图标名>) 的条目，画法同第 3 条（品牌色底 + 白色图形）。
--no-simple-icons 跳过第 3–5 步的所有下载（例如离线时），保留上次生成的图标；
没有图标的预设由客户端回退到品牌色首字母。

最后删除输出目录里不再对应任何预设的旧 .webp（NOTICE.txt 等其他文件不动），并检查总大小预算。
生成完图标后再运行 go run ./tools/presets/gen，让 catalog.json 的 has_icon 跟上。
"""

from __future__ import annotations

import argparse
import io
import math
import re
import sys
import tempfile
import urllib.request
from itertools import pairwise
from pathlib import Path

from PIL import Image

SIZE = 96
QUALITY = 80
BUDGET_BYTES = 800 * 1024
SIMPLE_ICONS_VERSION = "16.40.0"
SIMPLE_ICONS_URL = "https://cdn.jsdelivr.net/npm/simple-icons@{ver}/icons/{slug}.svg"
MATERIAL_ICONS_VERSION = "0.14.15"
MATERIAL_ICONS_URL = "https://cdn.jsdelivr.net/npm/@material-design-icons/svg@{ver}/filled/{name}.svg"
FAVICON_URL = "https://www.google.com/s2/favicons?domain={domain}&sz=256"
FAVICON_MIN = 64

UPSTREAM_PSV = Path("tools/presets/upstream_subnook.psv")
EXTRA_PSV = Path("tools/presets/extra.psv")
OUT_DIR = Path("app/public/presets")

# 增量预设的图标来源。上游已有图标的 key（包括 extra.psv 覆盖的上游行）不需要写在这里。
EXTRA_ICONS: dict[str, tuple[str, str]] = {
    # 复用上游同一品牌的图标
    "openaiapi": ("upstream", "chatgpt"),
    # Simple Icons（CC0，品牌标识的权利归各品牌方）
    "windsurf": ("simpleicons", "windsurf"),
    "v0": ("simpleicons", "v0"),
    "replit": ("simpleicons", "replit"),
    "anthropicapi": ("simpleicons", "anthropic"),
    "geminiapi": ("simpleicons", "googlegemini"),
    "deepseekapi": ("simpleicons", "deepseek"),
    "openrouter": ("simpleicons", "openrouter"),
    "railway": ("simpleicons", "railway"),
    "cloudflare": ("simpleicons", "cloudflare"),
    "supabase": ("simpleicons", "supabase"),
    "githubpro": ("simpleicons", "github"),
    "warpdev": ("simpleicons", "warp"),
    "n8n": ("simpleicons", "n8n"),
    "netlify": ("simpleicons", "netlify"),
    "flyio": ("simpleicons", "flydotio"),
    "hetzner": ("simpleicons", "hetzner"),
    "linear": ("simpleicons", "linear"),
    "vercel": ("simpleicons", "vercel"),
    # Simple Icons：上游没有图标的品牌
    "honorcloud": ("simpleicons", "honor"),
    "playpass": ("simpleicons", "googleplay"),
    "eaplay": ("simpleicons", "ea"),
    "ubisoftplus": ("simpleicons", "ubisoft"),
    # 官网图标（Simple Icons 没有收录；图标权利归各品牌方）
    "lovable": ("favicon", "lovable.dev"),
    "manus": ("favicon", "manus.im"),
    "factoryai": ("favicon", "factory.ai"),
    "gumloop": ("favicon", "gumloop.com"),
    "higgsfield": ("favicon", "higgsfield.ai"),
    "magicpatterns": ("favicon", "magicpatterns.com"),
    "pangram": ("favicon", "pangram.com"),
    "granola": ("favicon", "granola.ai"),
    "wisprflow": ("favicon", "wisprflow.ai"),
    "gamma": ("favicon", "gamma.app"),
    "kling": ("favicon", "klingai.com"),
    "jimeng": ("favicon", "jimeng.jianying.com"),
    "jam": ("favicon", "jam.dev"),
    "brainfm": ("favicon", "brain.fm"),
    "parallels": ("favicon", "parallels.com"),
    "mobbin": ("favicon", "mobbin.com"),
    "supercut": ("favicon", "supercut.ai"),
    "lennyspass": ("favicon", "lennysproductpass.com"),
    "readwise": ("favicon", "read.readwise.io"),
    "wakingup": ("favicon", "wakingup.com"),
    "webshare": ("favicon", "webshare.io"),
    # Material Icons：通用预设，以及官网图标只有 32px 的品牌
    "g_server": ("material", "dns"),
    "g_domain": ("material", "language"),
    "g_phone": ("material", "phone_android"),
    "g_broadband": ("material", "router"),
    "g_rent": ("material", "home"),
    "g_gym": ("material", "fitness_center"),
    "g_insurance": ("material", "health_and_safety"),
    "g_airport": ("material", "flight"),
    "tencentcloud": ("material", "dns"),
    "smartone": ("material", "sim_card"),
}


# ---------------------------------------------------------------- 预设表


def read_psv(path: Path) -> dict[str, list[str]]:
    rows: dict[str, list[str]] = {}
    for line in path.read_text(encoding="utf-8").splitlines():
        if not line.strip() or line.lstrip().startswith("#"):
            continue
        cols = [c.strip() for c in line.split("|")]
        if len(cols) == 13:
            rows[cols[0]] = cols
    return rows


# ---------------------------------------------------------------- 上游位图


def find_drawables(src: Path) -> Path:
    for cand in (src / "Subnook/app/src/main/res/drawable-nodpi", src / "app/src/main/res/drawable-nodpi"):
        if cand.is_dir():
            return cand
    sys.exit(f"错误: 在 {src} 下找不到 app/src/main/res/drawable-nodpi，--src 应指向 Subnook 克隆目录")


def fit(im: Image.Image, size: int) -> Image.Image:
    """等比缩放到 size×size 以内并居中放到透明画布上。"""
    im = im.convert("RGBA")
    w, h = im.size
    scale = size / max(w, h)
    nw, nh = max(1, round(w * scale)), max(1, round(h * scale))
    im = im.resize((nw, nh), Image.Resampling.LANCZOS)
    canvas = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    canvas.paste(im, ((size - nw) // 2, (size - nh) // 2))
    return canvas


def save_webp(im: Image.Image, path: Path, quality: int) -> None:
    if im.mode == "RGBA" and im.getchannel("A").getextrema()[0] == 255:
        im = im.convert("RGB")
    im.save(path, "WEBP", quality=quality, method=6)


# ---------------------------------------------------------------- Simple Icons


def fetch_cached(url: str, path: Path, label: str) -> bytes | None:
    """下载到缓存文件（已缓存就直接读），超过 256 KB 或下载失败时返回 None。"""
    if not path.exists():
        path.parent.mkdir(parents=True, exist_ok=True)
        try:
            # 地址是本文件里写死的 https 地址
            with urllib.request.urlopen(url, timeout=20) as resp:
                data = resp.read(256 * 1024 + 1)
        except OSError as exc:
            print(f"  跳过 {label}: 下载失败 {exc}")
            return None
        if len(data) > 256 * 1024:
            print(f"  跳过 {label}: 文件过大")
            return None
        path.write_bytes(data)
    return path.read_bytes()


def fetch_svg(kind: str, ref: str, cache: Path) -> str | None:
    if kind == "material":
        url = MATERIAL_ICONS_URL.format(ver=MATERIAL_ICONS_VERSION, name=ref)
        path = cache / f"material-{MATERIAL_ICONS_VERSION}" / f"{ref}.svg"
    else:
        url = SIMPLE_ICONS_URL.format(ver=SIMPLE_ICONS_VERSION, slug=ref)
        path = cache / f"{ref}.svg"
    data = fetch_cached(url, path, ref)
    return data.decode("utf-8", errors="replace") if data else None


def render_favicon(domain: str, cache: Path, size: int) -> Image.Image | None:
    """官网图标：不透明的整块图标直接缩放；带透明的垫白底并留白。"""
    data = fetch_cached(FAVICON_URL.format(domain=domain), cache / "favicon" / f"{domain}.img", domain)
    if not data:
        return None
    try:
        im = Image.open(io.BytesIO(data))
        im.load()
    except OSError:
        print(f"  跳过 {domain}: 不是图片")
        return None
    if min(im.size) < FAVICON_MIN:
        print(f"  跳过 {domain}: 图标只有 {im.size[0]}px")
        return None
    im = im.convert("RGBA")
    if im.getchannel("A").getextrema()[0] == 255:
        return fit(im, size)
    tile = Image.new("RGBA", (size, size), (255, 255, 255, 255))
    inner = fit(im, round(size * 0.8))
    tile.alpha_composite(inner, ((size - inner.width) // 2, (size - inner.height) // 2))
    return tile


NUM_RE = re.compile(r"[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?")
ARGS = {"M": 2, "L": 2, "T": 2, "H": 1, "V": 1, "C": 6, "S": 4, "Q": 4, "A": 7, "Z": 0}


def tokenize(d: str):
    """把 path 的 d 属性拆成 (命令, 参数列表)。处理 Simple Icons 常见的紧凑写法（如 .5.5、弧线标志无分隔）。"""
    i, n, cmd = 0, len(d), None
    while i < n:
        ch = d[i]
        if ch in " ,\t\r\n":
            i += 1
            continue
        if ch.isalpha():
            cmd = ch
            i += 1
            if cmd in "Zz":
                yield cmd, []
                continue
        elif cmd is None:
            raise ValueError("路径不以命令开头")
        count = ARGS[cmd.upper()]
        args: list[float] = []
        for k in range(count):
            while i < n and d[i] in " ,\t\r\n":
                i += 1
            if cmd in "Aa" and k in (3, 4):  # 弧线的两个标志位只有一个字符
                args.append(float(d[i]))
                i += 1
                continue
            m = NUM_RE.match(d, i)
            if not m:
                raise ValueError(f"无法解析数字: {d[i:i + 10]!r}")
            args.append(float(m.group()))
            i = m.end()
        yield cmd, args
        if cmd == "M":
            cmd = "L"
        elif cmd == "m":
            cmd = "l"


def arc_points(x1, y1, rx, ry, phi_deg, large, sweep, x2, y2):
    """SVG 端点式椭圆弧 → 折线点（按 SVG 规范 F.6.5 换成中心式）。"""
    if rx == 0 or ry == 0:
        return [(x2, y2)]
    rx, ry = abs(rx), abs(ry)
    phi = math.radians(phi_deg)
    cp, sp = math.cos(phi), math.sin(phi)
    dx, dy = (x1 - x2) / 2, (y1 - y2) / 2
    x1p, y1p = cp * dx + sp * dy, -sp * dx + cp * dy
    lam = (x1p * x1p) / (rx * rx) + (y1p * y1p) / (ry * ry)
    if lam > 1:
        rx, ry = rx * math.sqrt(lam), ry * math.sqrt(lam)
    num = rx * rx * ry * ry - rx * rx * y1p * y1p - ry * ry * x1p * x1p
    den = rx * rx * y1p * y1p + ry * ry * x1p * x1p
    coef = math.sqrt(max(0.0, num / den)) if den else 0.0
    if large == sweep:
        coef = -coef
    cxp, cyp = coef * rx * y1p / ry, -coef * ry * x1p / rx
    cx = cp * cxp - sp * cyp + (x1 + x2) / 2
    cy = sp * cxp + cp * cyp + (y1 + y2) / 2

    def ang(ux, uy, vx, vy):
        a = math.atan2(ux * vy - uy * vx, ux * vx + uy * vy)
        return a

    t1 = ang(1, 0, (x1p - cxp) / rx, (y1p - cyp) / ry)
    dt = ang((x1p - cxp) / rx, (y1p - cyp) / ry, (-x1p - cxp) / rx, (-y1p - cyp) / ry)
    if not sweep and dt > 0:
        dt -= 2 * math.pi
    elif sweep and dt < 0:
        dt += 2 * math.pi
    steps = max(4, int(abs(dt) / (math.pi / 32)))
    pts = []
    for s in range(1, steps + 1):
        t = t1 + dt * s / steps
        ex, ey = rx * math.cos(t), ry * math.sin(t)
        pts.append((cp * ex - sp * ey + cx, sp * ex + cp * ey + cy))
    return pts


def flatten(d: str) -> list[list[tuple[float, float]]]:
    """把路径展开成若干闭合折线（子路径）。"""
    subpaths: list[list[tuple[float, float]]] = []
    cur: list[tuple[float, float]] = []
    x = y = sx = sy = 0.0
    last_ctrl = None  # (命令类型, 控制点)，供 S / T 反射
    steps = 16
    for cmd, a in tokenize(d):
        rel = cmd.islower()
        c = cmd.upper()
        ox, oy = (x, y) if rel else (0.0, 0.0)
        if c == "M":
            if len(cur) > 1:
                subpaths.append(cur)
            x, y = a[0] + ox, a[1] + oy
            sx, sy = x, y
            cur = [(x, y)]
            last_ctrl = None
        elif c == "Z":
            if len(cur) > 1:
                subpaths.append(cur)
            x, y = sx, sy
            cur = [(x, y)]
            last_ctrl = None
        elif c in "LHV":
            if c == "L":
                x, y = a[0] + ox, a[1] + oy
            elif c == "H":
                x = a[0] + (x if rel else 0.0)
            else:
                y = a[0] + (y if rel else 0.0)
            cur.append((x, y))
            last_ctrl = None
        elif c in "CS":
            if c == "C":
                c1 = (a[0] + ox, a[1] + oy)
                c2, end = (a[2] + ox, a[3] + oy), (a[4] + ox, a[5] + oy)
            else:
                c1 = (2 * x - last_ctrl[1][0], 2 * y - last_ctrl[1][1]) if last_ctrl and last_ctrl[0] == "C" else (x, y)
                c2, end = (a[0] + ox, a[1] + oy), (a[2] + ox, a[3] + oy)
            p0 = (x, y)
            for s in range(1, steps + 1):
                t = s / steps
                mt = 1 - t
                cur.append((
                    mt**3 * p0[0] + 3 * mt * mt * t * c1[0] + 3 * mt * t * t * c2[0] + t**3 * end[0],
                    mt**3 * p0[1] + 3 * mt * mt * t * c1[1] + 3 * mt * t * t * c2[1] + t**3 * end[1],
                ))
            x, y = end
            last_ctrl = ("C", c2)
        elif c in "QT":
            if c == "Q":
                q, end = (a[0] + ox, a[1] + oy), (a[2] + ox, a[3] + oy)
            else:
                q = (2 * x - last_ctrl[1][0], 2 * y - last_ctrl[1][1]) if last_ctrl and last_ctrl[0] == "Q" else (x, y)
                end = (a[0] + ox, a[1] + oy)
            p0 = (x, y)
            for s in range(1, steps + 1):
                t = s / steps
                mt = 1 - t
                cur.append((
                    mt * mt * p0[0] + 2 * mt * t * q[0] + t * t * end[0],
                    mt * mt * p0[1] + 2 * mt * t * q[1] + t * t * end[1],
                ))
            x, y = end
            last_ctrl = ("Q", q)
        elif c == "A":
            end = (a[5] + ox, a[6] + oy)
            cur.extend(arc_points(x, y, a[0], a[1], a[2], int(a[3]), int(a[4]), end[0], end[1]))
            x, y = end
            last_ctrl = None
    if len(cur) > 1:
        subpaths.append(cur)
    return subpaths


def rasterize(subpaths, size: int, scale: float, offset: float) -> Image.Image:
    """按非零环绕规则填充，返回 size×size 的灰度遮罩（在像素中心采样，靠超采样抗锯齿）。"""
    rows: list[list[tuple[float, float, float, int]]] = [[] for _ in range(size)]
    for poly in subpaths:
        pts = [(px * scale + offset, py * scale + offset) for px, py in poly]
        for (x0, y0), (x1, y1) in zip(pts, pts[1:] + pts[:1]):
            if y0 == y1:
                continue
            direction = 1 if y1 > y0 else -1
            lo, hi = min(y0, y1), max(y0, y1)
            first = max(0, math.ceil(lo - 0.5))
            last = min(size - 1, math.ceil(hi - 0.5) - 1)
            for r in range(first, last + 1):
                rows[r].append((x0, y0, (x1 - x0) / (y1 - y0), direction))
    mask = bytearray(size * size)
    for r in range(size):
        yc = r + 0.5
        xs = sorted((x0 + (yc - y0) * k, dirn) for x0, y0, k, dirn in rows[r])
        wind = 0
        for (xa, da), (xb, _) in pairwise(xs):
            wind += da
            if wind != 0:
                start = max(0, math.ceil(xa - 0.5))
                end = min(size, math.ceil(xb - 0.5))
                if end > start:
                    mask[r * size + start : r * size + end] = b"\xff" * (end - start)
    return Image.frombytes("L", (size, size), bytes(mask))


def render_simple_icon(svg: str, brand_hex: str, size: int) -> Image.Image | None:
    paths = re.findall(r'<path[^>]*\sd="([^"]+)"', svg)
    if not paths or 'viewBox="0 0 24 24"' not in svg:
        return None
    ss = size * 4  # 4 倍超采样
    inner = ss * 0.6  # 图形占 60%，四周留白
    scale, offset = inner / 24, (ss - inner) / 2
    subpaths = [sp for d in paths for sp in flatten(d)]
    mask = rasterize(subpaths, ss, scale, offset)
    r, g, b = (int(brand_hex[i : i + 2], 16) for i in (1, 3, 5))
    # 相对亮度高的底色用深色图形，否则用白色
    lum = 0.2126 * (r / 255) ** 2.2 + 0.7152 * (g / 255) ** 2.2 + 0.0722 * (b / 255) ** 2.2
    fg = (28, 28, 28, 255) if lum > 0.45 else (255, 255, 255, 255)
    tile = Image.new("RGBA", (ss, ss), (r, g, b, 255))
    tile.paste(Image.new("RGBA", (ss, ss), fg), (0, 0), mask)
    return tile.resize((size, size), Image.Resampling.LANCZOS)


# ---------------------------------------------------------------- 主流程


def main() -> int:
    # Windows 控制台默认编码可能不是 UTF-8，中文提示会报错
    for stream in (sys.stdout, sys.stderr):
        if hasattr(stream, "reconfigure"):
            stream.reconfigure(encoding="utf-8")
    ap = argparse.ArgumentParser(description="把预设图标转成 WebP，输出到 app/public/presets/")
    ap.add_argument("--src", required=True, type=Path, help="Subnook 克隆目录（含 Subnook/app/...）")
    ap.add_argument("--size", type=int, default=SIZE, help=f"边长（像素），默认 {SIZE}")
    ap.add_argument("--quality", type=int, default=QUALITY, help=f"WebP 质量，默认 {QUALITY}")
    ap.add_argument(
        "--no-simple-icons",
        action="store_true",
        help="不下载外部图标（Simple Icons、官网图标、Material Icons），保留上次生成的",
    )
    ap.add_argument(
        "--cache",
        type=Path,
        default=Path(tempfile.gettempdir()) / f"tessera-simple-icons-{SIMPLE_ICONS_VERSION}",
        help="外部图标下载缓存目录",
    )
    opt = ap.parse_args()

    if not UPSTREAM_PSV.exists():
        sys.exit("错误: 请在仓库根目录运行")
    upstream = read_psv(UPSTREAM_PSV)
    extra = read_psv(EXTRA_PSV)
    merged = {**upstream, **extra}
    drawables = find_drawables(opt.src)
    OUT_DIR.mkdir(parents=True, exist_ok=True)

    sources: dict[str, Path] = {}
    for f in sorted(drawables.iterdir()):
        m = re.fullmatch(r"preset_([a-z0-9_]+)\.(png|jpg|jpeg|webp)", f.name)
        if m and m.group(1) in upstream:
            sources[m.group(1)] = f

    written: set[str] = set()
    for key, f in sources.items():
        with Image.open(f) as im:
            save_webp(fit(im, opt.size), OUT_DIR / f"{key}.webp", opt.quality)
        written.add(key)
    print(f"上游图标: {len(written)} 个")

    reused, skipped = 0, []
    drawn = {"simpleicons": 0, "favicon": 0, "material": 0}
    if not opt.no_simple_icons:
        opt.cache.mkdir(parents=True, exist_ok=True)
    for key, (kind, ref) in sorted(EXTRA_ICONS.items()):
        if key not in merged:
            sys.exit(f"错误: EXTRA_ICONS 里的 {key} 不在预设表里")
        if kind == "upstream":
            if ref not in sources:
                skipped.append(key)
                continue
            with Image.open(sources[ref]) as im:
                save_webp(fit(im, opt.size), OUT_DIR / f"{key}.webp", opt.quality)
            reused += 1
        else:
            if opt.no_simple_icons:
                # 离线跳过时保留上次生成的图标，不当作旧文件删掉
                if (OUT_DIR / f"{key}.webp").exists():
                    written.add(key)
                else:
                    skipped.append(key)
                continue
            if kind == "favicon":
                tile = render_favicon(ref, opt.cache, opt.size)
            else:
                svg = fetch_svg(kind, ref, opt.cache)
                tile = render_simple_icon(svg, merged[key][3], opt.size) if svg else None
            if tile is None:
                skipped.append(key)
                continue
            save_webp(tile, OUT_DIR / f"{key}.webp", opt.quality)
            drawn[kind] += 1
        written.add(key)
    print(
        f"增量图标: 复用上游 {reused} 个，Simple Icons {drawn['simpleicons']} 个，"
        f"官网图标 {drawn['favicon']} 个，Material Icons {drawn['material']} 个"
        + (f"，跳过 {', '.join(skipped)}" if skipped else "")
    )

    removed = 0
    for f in OUT_DIR.glob("*.webp"):
        if f.stem not in written:
            f.unlink()
            removed += 1
    if removed:
        print(f"删除旧图标: {removed} 个")

    total = sum(f.stat().st_size for f in OUT_DIR.glob("*.webp"))
    print(f"合计 {len(written)} 个 WebP，{total / 1024:.1f} KB（预算 {BUDGET_BYTES // 1024} KB）")
    if total > BUDGET_BYTES:
        print("超出预算：请降低 --quality 或把 --size 改成 72", file=sys.stderr)
        return 2
    return 0


if __name__ == "__main__":
    sys.exit(main())
