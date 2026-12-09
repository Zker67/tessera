# 第三方声明（Third-Party Notices）

Tessera 是个人自用、免费的非商业开源项目。本文件列出仓库里来自第三方的数据和素材，以及它们的许可证。

## 1. Subnook 服务预设与品牌图标

- 上游：[capllen/Subnook](https://github.com/capllen/Subnook)，commit `7c8da20`（2026-11-22）。
- 许可证：PolyForm Noncommercial License 1.0.0（全文见本节末尾，或 <https://polyformproject.org/licenses/noncommercial/1.0.0>）。
- 复用决定：2026-12-09 由仓库所有者确认。Tessera 不用于任何商业目的，属于该许可证允许的个人使用和非商业用途。

复用的内容和范围：

| Tessera 里的位置                     | 来自上游                                                           | 处理方式                                                                                                                         |
| ------------------------------------ | ------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------- |
| `tools/presets/upstream_subnook.psv` | `Subnook/tools/presets.psv`（264 个服务预设）                      | 原样拷贝，未修改                                                                                                                 |
| `app/public/presets/<key>.webp`      | `Subnook/app/src/main/res/drawable-nodpi/preset_<key>.*`（248 个） | 等比缩放为 96×96 WebP；`chatgptpro`、`openaiapi`、`claudemax`、`copilotproplus` 复用同品牌的上游图标                             |
| `internal/presets/catalog.json`      | 由上面的预设表生成                                                 | 与 Tessera 增量表 `tools/presets/extra.psv`、`tools/presets/overrides.json` 合并后转成 JSON；`origin = "subnook"` 的条目来自上游 |

上游要求随附的声明：

```text
Required Notice: Copyright (c) 2026 capllen (https://github.com/capllen/Subnook)
```

品牌图标与品牌名称的商标和版权归各品牌方所有，这里只用于在个人台账里标识对应服务，不表示任何关联或认可。

## 2. Simple Icons

- 来源：[Simple Icons](https://simpleicons.org/) `16.40.0`，许可证 CC0 1.0。
- 用途：`tools/presets/icons.py` 为部分 Tessera 增量预设（列表见该脚本的 `EXTRA_ICONS`）下载单色 SVG，绘制成品牌色底的 96×96 WebP。
- 图形所代表的品牌标识仍归各品牌方所有。

## 3. Material Icons

- 来源：[Material Design Icons](https://github.com/google/material-design-icons)（npm 包 `@material-design-icons/svg` `0.14.15`），许可证 Apache License 2.0。
- 用途：`tools/presets/icons.py` 为没有品牌图形的通用预设（房租、宽带等）和网站图标太小的品牌下载设计图标，绘制成品牌色底的 96×96 WebP。
- 许可证全文：<https://www.apache.org/licenses/LICENSE-2.0>

## 4. 品牌官网图标

- 来源：各服务官网的网站图标，经 Google 网站图标服务（`https://www.google.com/s2/favicons`）取得，转码为 96×96 WebP。列表见 `tools/presets/icons.py` 的 `EXTRA_ICONS` 中 `favicon` 条目。
- 这些图标的商标和版权归各品牌方所有，只用于在个人台账里标识对应服务，不表示任何关联或认可。

## 附：PolyForm Noncommercial License 1.0.0 全文

以下为 Subnook 仓库 `LICENSE` 文件原文（原样收录，放在代码块里以免被格式化改动）。

```text
Required Notice: Copyright (c) 2026 capllen (https://github.com/capllen/Subnook)

# PolyForm Noncommercial License 1.0.0

<https://polyformproject.org/licenses/noncommercial/1.0.0>

## Acceptance

In order to get any license under these terms, you must agree to them as both strict obligations and conditions to all your licenses.

## Copyright License

The licensor grants you a copyright license for the software to do everything you might do with the software that would otherwise infringe the licensor's copyright in it for any permitted purpose.  However, you may only distribute the software according to [Distribution License](#distribution-license) and make changes or new works based on the software according to [Changes and New Works License](#changes-and-new-works-license).

## Distribution License

The licensor grants you an additional copyright license to distribute copies of the software.  Your license to distribute covers distributing the software with changes and new works permitted by [Changes and New Works License](#changes-and-new-works-license).

## Notices

You must ensure that anyone who gets a copy of any part of the software from you also gets a copy of these terms or the URL for them above, as well as copies of any plain-text lines beginning with `Required Notice:` that the licensor provided with the software.  For example:

> Required Notice: Copyright Yoyodyne, Inc. (http://example.com)

## Changes and New Works License

The licensor grants you an additional copyright license to make changes and new works based on the software for any permitted purpose.

## Patent License

The licensor grants you a patent license for the software that covers patent claims the licensor can license, or becomes able to license, that you would infringe by using the software.

## Noncommercial Purposes

Any noncommercial purpose is a permitted purpose.

## Personal Uses

Personal use for research, experiment, and testing for the benefit of public knowledge, personal study, private entertainment, hobby projects, amateur pursuits, or religious observance, without any anticipated commercial application, is use for a permitted purpose.

## Noncommercial Organizations

Use by any charitable organization, educational institution, public research organization, public safety or health organization, environmental protection organization, or government institution is use for a permitted purpose regardless of the source of funding or obligations resulting from the funding.

## Fair Use

You may have "fair use" rights for the software under the law. These terms do not limit them.

## No Other Rights

These terms do not allow you to sublicense or transfer any of your licenses to anyone else, or prevent the licensor from granting licenses to anyone else.  These terms do not imply any other licenses.

## Patent Defense

If you make any written claim that the software infringes or contributes to infringement of any patent, your patent license for the software granted under these terms ends immediately. If your company makes such a claim, your patent license ends immediately for work on behalf of your company.

## Violations

The first time you are notified in writing that you have violated any of these terms, or done anything with the software not covered by your licenses, your licenses can nonetheless continue if you come into full compliance with these terms, and take practical steps to correct past violations, within 32 days of receiving notice.  Otherwise, all your licenses end immediately.

## No Liability

***As far as the law allows, the software comes as is, without any warranty or condition, and the licensor will not be liable to you for any damages arising out of these terms or the use or nature of the software, under any kind of legal claim.***

## Definitions

The **licensor** is the individual or entity offering these terms, and the **software** is the software the licensor makes available under these terms.

**You** refers to the individual or entity agreeing to these terms.

**Your company** is any legal entity, sole proprietorship, or other kind of organization that you work for, plus all organizations that have control over, are under the control of, or are under common control with that organization.  **Control** means ownership of substantially all the assets of an entity, or the power to direct its management and policies by vote, contract, or otherwise.  Control can be direct or indirect.

**Your licenses** are all the licenses granted to you for the software under these terms.

**Use** means anything you do with the software requiring one of your licenses.
```
