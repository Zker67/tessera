// 资料与设置线内部共用的部件：桌面表格、手机列表卡片、页签、记录表单面板、删除流程、打开链接。
// 只在 lib/features/library、settings、search 内使用；汇总阶段再决定是否上提到 lib/widgets。

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:forui/forui.dart';
import 'package:material_ui/material_ui.dart';
import 'package:url_launcher/url_launcher.dart';

import '../../api/client.dart';
import '../../data/providers.dart';
import '../../l10n/labels.dart';
import '../../theme/motion.dart';
import '../../theme/tokens.dart';
import '../../widgets/adaptive_sheet.dart';
import '../../widgets/feedback.dart';

// ---------- 桌面表格（U6：表头吸顶、空表保留表头、筛选为空时中心放"清除筛选"） ----------

class LibColumn<T> {
  const LibColumn({
    required this.label,
    required this.icon,
    required this.cell,
    this.flex = 1,
    this.width,
  });

  final String label;
  final IconData icon;
  final Widget Function(T row) cell;
  final int flex;

  /// 固定宽度；为空时按 [flex] 分配。
  final double? width;
}

class LibTable<T> extends StatelessWidget {
  const LibTable({
    super.key,
    required this.columns,
    required this.rows,
    this.onTap,
    this.trailing,
    this.filtered = false,
    this.onClearFilter,
    this.emptyMessage = '还没有记录',
    this.emptyIcon = FLucideIcons.inbox,
    this.emptyActionLabel,
    this.onEmptyAction,
    this.muted,
  });

  final List<LibColumn<T>> columns;
  final List<T> rows;
  final ValueChanged<T>? onTap;

  /// 每行最右侧的操作（编辑、删除等）。
  final Widget Function(T row)? trailing;

  /// 当前是否有筛选条件；有筛选且结果为空时显示"清除筛选"。
  final bool filtered;
  final VoidCallback? onClearFilter;
  final String emptyMessage;
  final IconData emptyIcon;
  final String? emptyActionLabel;
  final VoidCallback? onEmptyAction;

  /// 弱化显示的行（已归档、已吊销）。
  final bool Function(T row)? muted;

  Widget _cells(BuildContext context, List<Widget> children) => Row(
    children: [
      for (var i = 0; i < columns.length; i++)
        columns[i].width != null
            ? SizedBox(width: columns[i].width, child: children[i])
            : Expanded(flex: columns[i].flex, child: children[i]),
    ],
  );

  static const double _trailingWidth = 112;

  @override
  Widget build(BuildContext context) {
    final t = TesseraTokens.of(context);
    final header = Container(
      height: 40,
      padding: const EdgeInsets.symmetric(horizontal: 16),
      decoration: BoxDecoration(
        color: t.sunk,
        border: Border(bottom: BorderSide(color: t.line)),
      ),
      child: Row(
        children: [
          Expanded(
            child: _cells(context, [
              for (final c in columns)
                Row(
                  children: [
                    Icon(c.icon, size: 13, color: t.ink3),
                    const SizedBox(width: 6),
                    Flexible(
                      child: Text(
                        c.label,
                        overflow: TextOverflow.ellipsis,
                        style: TextStyle(
                          fontSize: 12.5,
                          fontWeight: FontWeight.w600,
                          color: t.ink2,
                        ),
                      ),
                    ),
                  ],
                ),
            ]),
          ),
          if (trailing != null) const SizedBox(width: _trailingWidth),
        ],
      ),
    );

    final Widget body;
    if (rows.isEmpty) {
      body = Center(
        child: filtered
            ? _CenterAction(
                icon: FLucideIcons.searchX,
                message: '没有符合条件的记录',
                actionLabel: '清除筛选',
                actionIcon: FLucideIcons.filterX,
                onAction: onClearFilter,
              )
            : _CenterAction(
                icon: emptyIcon,
                message: emptyMessage,
                actionLabel: emptyActionLabel,
                actionIcon: FLucideIcons.plus,
                onAction: onEmptyAction,
              ),
      );
    } else {
      body = ListView.separated(
        padding: EdgeInsets.zero,
        itemCount: rows.length,
        separatorBuilder: (_, _) => Divider(height: 1, color: t.line),
        itemBuilder: (context, i) {
          final row = rows[i];
          return _HoverRow(
            onTap: onTap == null ? null : () => onTap!(row),
            muted: muted?.call(row) ?? false,
            child: Row(
              children: [
                Expanded(
                  child: _cells(context, [
                    for (final c in columns) c.cell(row),
                  ]),
                ),
                if (trailing != null)
                  SizedBox(
                    width: _trailingWidth,
                    child: Align(
                      alignment: Alignment.centerRight,
                      child: trailing!(row),
                    ),
                  ),
              ],
            ),
          );
        },
      );
    }

    return DecoratedBox(
      decoration: BoxDecoration(
        color: t.card,
        borderRadius: BorderRadius.circular(TesseraTokens.radius),
        border: Border.all(color: t.line),
      ),
      child: ClipRRect(
        borderRadius: BorderRadius.circular(TesseraTokens.radius - 1),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            header,
            Expanded(child: body),
          ],
        ),
      ),
    );
  }
}

class _HoverRow extends StatefulWidget {
  const _HoverRow({required this.child, this.onTap, this.muted = false});

  final Widget child;
  final VoidCallback? onTap;
  final bool muted;

  @override
  State<_HoverRow> createState() => _HoverRowState();
}

class _HoverRowState extends State<_HoverRow> {
  bool _hover = false;

  @override
  Widget build(BuildContext context) {
    final t = TesseraTokens.of(context);
    final m = Motion.of(context);
    return MouseRegion(
      cursor: widget.onTap == null
          ? SystemMouseCursors.basic
          : SystemMouseCursors.click,
      onEnter: (_) => setState(() => _hover = true),
      onExit: (_) => setState(() => _hover = false),
      child: GestureDetector(
        behavior: HitTestBehavior.opaque,
        onTap: widget.onTap,
        child: AnimatedContainer(
          duration: m.fast,
          curve: Motion.standard,
          constraints: const BoxConstraints(minHeight: 48),
          padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 8),
          color: _hover && widget.onTap != null ? t.sel : t.card,
          child: AnimatedOpacity(
            duration: m.fast,
            opacity: widget.muted ? 0.55 : 1,
            child: widget.child,
          ),
        ),
      ),
    );
  }
}

class _CenterAction extends StatelessWidget {
  const _CenterAction({
    required this.icon,
    required this.message,
    this.actionLabel,
    this.actionIcon,
    this.onAction,
  });

  final IconData icon;
  final String message;
  final String? actionLabel;
  final IconData? actionIcon;
  final VoidCallback? onAction;

  @override
  Widget build(BuildContext context) {
    final t = TesseraTokens.of(context);
    return Padding(
      padding: const EdgeInsets.all(24),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          Icon(icon, size: 26, color: t.ink3),
          const SizedBox(height: 10),
          Text(message, style: TextStyle(fontSize: 14, color: t.ink2)),
          if (actionLabel != null && onAction != null) ...[
            const SizedBox(height: 14),
            FButton(
              onPress: onAction,
              variant: FButtonVariant.outline,
              mainAxisSize: MainAxisSize.min,
              prefix: actionIcon == null ? null : Icon(actionIcon),
              child: Text(actionLabel!),
            ),
          ],
        ],
      ),
    );
  }
}

/// 表格单元格里的文字：主文字或弱化文字，空值显示"未知"。
class CellText extends StatelessWidget {
  const CellText(
    this.text, {
    super.key,
    this.secondary = false,
    this.bold = false,
  });

  final String? text;
  final bool secondary;
  final bool bold;

  @override
  Widget build(BuildContext context) {
    final t = TesseraTokens.of(context);
    final empty = text == null || text!.isEmpty;
    return Padding(
      padding: const EdgeInsets.only(right: 12),
      child: Text(
        empty ? '未知' : text!,
        maxLines: 1,
        overflow: TextOverflow.ellipsis,
        style: TextStyle(
          fontSize: 14,
          fontWeight: bold ? FontWeight.w600 : FontWeight.w400,
          color: empty || secondary ? t.ink3 : t.ink,
        ),
      ),
    );
  }
}

// ---------- 手机列表卡片 ----------

/// 手机列表里的一行：图标 / 小方章 + 标题 + 副标题 + 右侧内容，按压回弹。
class LibCard extends StatelessWidget {
  const LibCard({
    super.key,
    required this.leading,
    required this.title,
    this.subtitle,
    this.trailing,
    this.onTap,
    this.muted = false,
  });

  final Widget leading;
  final String title;
  final String? subtitle;
  final Widget? trailing;
  final VoidCallback? onTap;
  final bool muted;

  @override
  Widget build(BuildContext context) {
    final t = TesseraTokens.of(context);
    return PressScale(
      onTap: onTap,
      enabled: onTap != null,
      child: Opacity(
        opacity: muted ? 0.55 : 1,
        child: Container(
          constraints: const BoxConstraints(minHeight: 60),
          padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
          decoration: BoxDecoration(
            color: t.card,
            borderRadius: BorderRadius.circular(TesseraTokens.radius),
            border: Border.all(color: t.line),
          ),
          child: Row(
            children: [
              leading,
              const SizedBox(width: 12),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    Text(
                      title,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: TextStyle(
                        fontSize: 15,
                        fontWeight: FontWeight.w600,
                        color: t.ink,
                      ),
                    ),
                    if (subtitle != null && subtitle!.isNotEmpty) ...[
                      const SizedBox(height: 2),
                      Text(
                        subtitle!,
                        maxLines: 2,
                        overflow: TextOverflow.ellipsis,
                        style: TextStyle(fontSize: 12.5, color: t.ink2),
                      ),
                    ],
                  ],
                ),
              ),
              if (trailing != null) ...[const SizedBox(width: 8), trailing!],
            ],
          ),
        ),
      ),
    );
  }
}

/// 圆角方块里的图标（列表行的前导）。
class IconTile extends StatelessWidget {
  const IconTile(this.icon, {super.key, this.size = 36});

  final IconData icon;
  final double size;

  @override
  Widget build(BuildContext context) {
    final t = TesseraTokens.of(context);
    return Container(
      width: size,
      height: size,
      alignment: Alignment.center,
      decoration: BoxDecoration(
        color: t.sunk,
        borderRadius: BorderRadius.circular(9),
      ),
      child: Icon(icon, size: size * 0.48, color: t.ink2),
    );
  }
}

/// 手机：纵向卡片列表；空时显示一行说明 + 一个动作，有筛选时显示"清除筛选"。
class LibCardList<T> extends StatelessWidget {
  const LibCardList({
    super.key,
    required this.rows,
    required this.card,
    this.filtered = false,
    this.onClearFilter,
    this.emptyMessage = '还没有记录',
    this.emptyIcon = FLucideIcons.inbox,
    this.emptyActionLabel,
    this.onEmptyAction,
    this.header,
  });

  final List<T> rows;
  final Widget Function(T row) card;
  final bool filtered;
  final VoidCallback? onClearFilter;
  final String emptyMessage;
  final IconData emptyIcon;
  final String? emptyActionLabel;
  final VoidCallback? onEmptyAction;

  /// 列表上方的筛选栏等。
  final Widget? header;

  @override
  Widget build(BuildContext context) {
    if (rows.isEmpty) {
      return Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          ?header,
          Expanded(
            child: Center(
              child: filtered
                  ? _CenterAction(
                      icon: FLucideIcons.searchX,
                      message: '没有符合条件的记录',
                      actionLabel: '清除筛选',
                      actionIcon: FLucideIcons.filterX,
                      onAction: onClearFilter,
                    )
                  : _CenterAction(
                      icon: emptyIcon,
                      message: emptyMessage,
                      actionLabel: emptyActionLabel,
                      actionIcon: FLucideIcons.plus,
                      onAction: onEmptyAction,
                    ),
            ),
          ),
        ],
      );
    }
    return ListView.separated(
      padding: const EdgeInsets.fromLTRB(16, 4, 16, 32),
      itemCount: rows.length + (header == null ? 0 : 1),
      separatorBuilder: (_, i) =>
          SizedBox(height: header != null && i == 0 ? 4 : 10),
      itemBuilder: (context, i) {
        if (header != null) {
          if (i == 0) return header!;
          return card(rows[i - 1]);
        }
        return card(rows[i]);
      },
    );
  }
}

// ---------- 页签与筛选 ----------

class SegmentItem<K> {
  const SegmentItem(this.value, this.label, this.icon);

  final K value;
  final String label;
  final IconData icon;
}

/// 一排页签（胶囊），选中项用 `sel` 底色和加粗文字，切换有 `fast` 过渡。
class SegmentTabs<K> extends StatelessWidget {
  const SegmentTabs({
    super.key,
    required this.items,
    required this.value,
    required this.onChanged,
  });

  final List<SegmentItem<K>> items;
  final K value;
  final ValueChanged<K> onChanged;

  @override
  Widget build(BuildContext context) {
    final t = TesseraTokens.of(context);
    final m = Motion.of(context);
    return Container(
      padding: const EdgeInsets.all(3),
      decoration: BoxDecoration(
        color: t.sunk,
        borderRadius: BorderRadius.circular(10),
        border: Border.all(color: t.line),
      ),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          for (final item in items)
            Semantics(
              button: true,
              selected: item.value == value,
              child: MouseRegion(
                cursor: SystemMouseCursors.click,
                child: GestureDetector(
                  onTap: () => onChanged(item.value),
                  child: AnimatedContainer(
                    duration: m.fast,
                    curve: Motion.standard,
                    padding: const EdgeInsets.symmetric(
                      horizontal: 12,
                      vertical: 7,
                    ),
                    decoration: BoxDecoration(
                      color: item.value == value ? t.card : t.sunk,
                      borderRadius: BorderRadius.circular(7),
                    ),
                    child: Row(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        Icon(
                          item.icon,
                          size: 14,
                          color: item.value == value ? t.ink : t.ink2,
                        ),
                        const SizedBox(width: 6),
                        Text(
                          item.label,
                          style: TextStyle(
                            fontSize: 13.5,
                            color: item.value == value ? t.ink : t.ink2,
                            fontWeight: item.value == value
                                ? FontWeight.w600
                                : FontWeight.w400,
                          ),
                        ),
                      ],
                    ),
                  ),
                ),
              ),
            ),
        ],
      ),
    );
  }
}

/// 搜索框（列表页顶部的本地筛选）。
class FilterSearch extends StatefulWidget {
  const FilterSearch({
    super.key,
    required this.value,
    required this.onChanged,
    this.hint = '搜索',
  });

  final String value;
  final ValueChanged<String> onChanged;
  final String hint;

  @override
  State<FilterSearch> createState() => _FilterSearchState();
}

class _FilterSearchState extends State<FilterSearch> {
  late final _controller = TextEditingController(text: widget.value);

  @override
  void didUpdateWidget(covariant FilterSearch oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (widget.value != _controller.text) _controller.text = widget.value;
  }

  @override
  void dispose() {
    _controller.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => FTextField(
    control: FTextFieldControl.managed(
      controller: _controller,
      // 外部清除筛选时 didUpdateWidget 会改写文本，这时不回调，避免构建中触发 setState
      onChange: (v) {
        if (v.text != widget.value) widget.onChanged(v.text);
      },
    ),
    hint: widget.hint,
    prefixBuilder: (context, style, variants) => const Padding(
      padding: EdgeInsetsDirectional.only(start: 10, end: 4),
      child: Icon(FLucideIcons.search, size: 16),
    ),
  );
}

// ---------- 记录表单面板 ----------

/// 表单草稿：字段值、字段错误、是否提交中。面板主体和底部按钮共用同一份。
class FormDraft extends ChangeNotifier {
  FormDraft(Map<String, dynamic> initial) : values = {...initial};

  final Map<String, dynamic> values;
  Map<String, String> errors = const {};
  bool busy = false;

  /// 新建时的幂等键：同一次打开面板内的重试用同一个键。
  final String idempotencyKey = newIdempotencyKey();

  T? get<T>(String field) => values[field] as T?;

  void set(String field, Object? value) {
    values[field] = value;
    if (errors.containsKey(field)) {
      errors = {...errors}..remove(field);
    }
    notifyListeners();
  }

  String? error(String field) => errors[field];

  bool _disposed = false;

  void _update({Map<String, String>? errors, bool? busy}) {
    // 面板被手势等方式关闭后请求仍可能返回：不再通知已释放的监听者
    if (_disposed) return;
    if (errors != null) this.errors = errors;
    if (busy != null) this.busy = busy;
    notifyListeners();
  }

  @override
  void dispose() {
    _disposed = true;
    super.dispose();
  }
}

/// 打开一个记录表单（手机底部面板 / 桌面对话框）。
///
/// [submit] 抛出的校验错误会就地标在字段上；版本冲突提示刷新；其他错误 toast。
/// 成功时显示 [success] 并返回 true。
Future<bool> showRecordForm({
  required BuildContext context,
  required WidgetRef ref,
  required String title,
  IconData? icon,
  Map<String, dynamic> initial = const {},
  required Widget Function(BuildContext context, FormDraft draft) fields,
  required Future<void> Function(FormDraft draft) submit,
  String submitLabel = '保存',
  IconData submitIcon = FLucideIcons.check,
  String? success = '已保存',
  double desktopWidth = 520,
}) async {
  final draft = FormDraft(initial);
  final ok = await showAdaptiveSheet<bool>(
    context: context,
    title: title,
    icon: icon,
    desktopWidth: desktopWidth,
    builder: (ctx) => ListenableBuilder(
      listenable: draft,
      builder: (ctx, _) => fields(ctx, draft),
    ),
    actions: (ctx) => [
      // 保存中禁用"取消"：请求已经发出，取消只会让用户误以为没有写入
      ListenableBuilder(
        listenable: draft,
        builder: (ctx, _) => FButton(
          onPress: draft.busy ? null : () => Navigator.of(ctx).pop(false),
          variant: FButtonVariant.outline,
          mainAxisSize: MainAxisSize.min,
          prefix: const Icon(FLucideIcons.x),
          child: const Text('取消'),
        ),
      ),
      ListenableBuilder(
        listenable: draft,
        builder: (ctx, _) => FButton(
          onPress: draft.busy
              ? null
              : () async {
                  draft._update(busy: true, errors: const {});
                  var done = false;
                  try {
                    await runWrite(
                      ctx,
                      () async {
                        await submit(draft);
                        done = true;
                        return true;
                      },
                      success: success,
                      rethrowValidation: true,
                      onConflictRefresh: () {
                        ref.refreshTessera();
                        if (ctx.mounted) Navigator.of(ctx).pop(false);
                      },
                    );
                  } on ApiException catch (e) {
                    final errors = e.fieldErrors;
                    if (errors.isEmpty && ctx.mounted) showFailure(ctx, e);
                    draft._update(errors: errors);
                  }
                  draft._update(busy: false);
                  if (done) {
                    ref.refreshTessera();
                    if (ctx.mounted) Navigator.of(ctx).pop(true);
                  }
                },
          mainAxisSize: MainAxisSize.min,
          prefix: Icon(submitIcon),
          child: Text(submitLabel),
        ),
      ),
    ],
  );
  draft.dispose();
  return ok ?? false;
}

// ---------- 删除、归档、恢复 ----------

/// 删除 / 归档 / 恢复一条记录。删除被引用时列出依赖；其他错误按 [runWrite] 处理。
Future<bool> runDelete(
  BuildContext context,
  WidgetRef ref, {
  required String type,
  required String id,
  required int version,
  DeleteMode? mode,
  required String success,
}) async {
  final api = ref.read(requireApiProvider);
  try {
    final result = await api.deleteRecord(
      type,
      id,
      version: version,
      mode: mode,
    );
    ref.refreshTessera();
    if (context.mounted) {
      final affected = [
        for (final a in result.affected)
          if ((a['count'] as num? ?? 0) > 0)
            '${label('entity_type', a['entity_type'] as String?)} ${a['count']} 条',
      ];
      showSuccess(
        context,
        affected.isEmpty ? success : '$success，一并删除：${affected.join('、')}',
      );
    }
    return true;
  } on ApiException catch (e) {
    if (!context.mounted) return false;
    if (e.code == 'dependency_conflict') {
      await showDependencies(context, e);
      return false;
    }
    await runWrite<void>(
      context,
      () => Future<void>.error(e),
      onConflictRefresh: ref.refreshTessera,
    );
    return false;
  }
}

/// 硬删除前的确认。删除只用于录错的记录，平时用归档。
Future<bool> showConfirmDelete(BuildContext context, String title) =>
    showConfirm(
      context,
      title: title,
      message: '只用于删除录错的记录，平时请用归档。删除后不能恢复。',
      confirmLabel: '删除',
      confirmIcon: FLucideIcons.trash2,
      destructive: true,
    );

/// "仍被引用"：列出依赖类型与数量。
Future<void> showDependencies(BuildContext context, ApiException e) =>
    showAdaptiveSheet<void>(
      context: context,
      title: '仍被引用，不能删除',
      icon: FLucideIcons.link2,
      builder: (ctx) {
        final t = TesseraTokens.of(ctx);
        return Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            for (final d in e.dependencies)
              Padding(
                padding: const EdgeInsets.symmetric(vertical: 6),
                child: Row(
                  children: [
                    Icon(FLucideIcons.cornerDownRight, size: 15, color: t.ink3),
                    const SizedBox(width: 10),
                    Expanded(
                      child: Text(
                        label('entity_type', d['entity_type'] as String?),
                        style: TextStyle(fontSize: 14, color: t.ink),
                      ),
                    ),
                    Text(
                      '${d['count'] ?? '?'} 条',
                      style: TextStyle(fontSize: 14, color: t.ink2),
                    ),
                  ],
                ),
              ),
          ],
        );
      },
      actions: (ctx) => [
        FButton(
          onPress: () => Navigator.of(ctx).pop(),
          mainAxisSize: MainAxisSize.min,
          prefix: const Icon(FLucideIcons.check),
          child: const Text('知道了'),
        ),
      ],
    );

// ---------- 分区 ----------

/// 和 `Section` 一样的标题行；[fill] 时子组件占满剩余高度（桌面表格在栏内滚动，U1）。
class FillSection extends StatelessWidget {
  const FillSection({
    super.key,
    required this.title,
    required this.icon,
    required this.child,
    this.trailing,
    this.fill = false,
  });

  final String title;
  final IconData icon;
  final Widget child;
  final Widget? trailing;
  final bool fill;

  @override
  Widget build(BuildContext context) {
    final t = TesseraTokens.of(context);
    final header = Padding(
      padding: const EdgeInsets.only(bottom: 10),
      child: SizedBox(
        height: 32,
        child: Row(
          children: [
            Icon(icon, size: 16, color: t.ink2),
            const SizedBox(width: 8),
            Expanded(
              child: Text(
                title,
                style: TextStyle(
                  fontSize: 14,
                  fontWeight: FontWeight.w600,
                  color: t.ink2,
                ),
              ),
            ),
            ?trailing,
          ],
        ),
      ),
    );
    return Padding(
      padding: const EdgeInsets.only(bottom: 20),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        mainAxisSize: fill ? MainAxisSize.max : MainAxisSize.min,
        children: [
          header,
          if (fill) Expanded(child: child) else child,
        ],
      ),
    );
  }
}

// ---------- 其他 ----------

/// 用系统浏览器打开链接。
Future<void> openExternal(BuildContext context, String? url) async {
  final uri = url == null ? null : Uri.tryParse(url);
  if (uri == null || !uri.hasScheme) return;
  final ok = await launchUrl(uri, mode: LaunchMode.externalApplication);
  if (!ok && context.mounted) {
    showFailure(
      context,
      const ApiException(code: 'unexpected', message: '无法打开链接'),
    );
  }
}

/// 行尾的小图标按钮（带 tooltip）。
class RowIconButton extends StatelessWidget {
  const RowIconButton({
    super.key,
    required this.icon,
    required this.tooltip,
    required this.onPress,
  });

  final IconData icon;
  final String tooltip;
  final VoidCallback? onPress;

  @override
  Widget build(BuildContext context) => Tooltip(
    message: tooltip,
    child: FButton.icon(
      onPress: onPress,
      variant: FButtonVariant.ghost,
      child: Icon(icon, size: 16),
    ),
  );
}

/// 行尾的"更多"菜单：编辑、归档 / 恢复、删除等。
class RowActions extends StatelessWidget {
  const RowActions({super.key, required this.actions});

  final List<RowAction> actions;

  @override
  Widget build(BuildContext context) => Row(
    mainAxisSize: MainAxisSize.min,
    mainAxisAlignment: MainAxisAlignment.end,
    children: [
      for (final a in actions)
        RowIconButton(icon: a.icon, tooltip: a.label, onPress: a.onPress),
    ],
  );
}

class RowAction {
  const RowAction(this.label, this.icon, this.onPress);

  final String label;
  final IconData icon;
  final VoidCallback onPress;
}

/// 选项为"名称 → id"的下拉（分类、服务等）。
class RefSelect extends StatelessWidget {
  const RefSelect({
    super.key,
    required this.label,
    required this.options,
    required this.value,
    required this.onChanged,
    this.hint = '未填写',
    this.error,
    this.clearable = true,
  });

  final String label;

  /// 显示名 → id。
  final Map<String, String> options;
  final String? value;
  final ValueChanged<String?> onChanged;
  final String hint;
  final String? error;
  final bool clearable;

  @override
  Widget build(BuildContext context) => FSelect<String>(
    items: options,
    control: FSelectControl.lifted(value: value, onChange: onChanged),
    label: Text(label),
    hint: hint,
    clearable: clearable,
    forceErrorText: error,
  );
}

/// 是否是可用的 http(s) 地址（用于决定是否显示"打开"按钮）。
bool isWebUrl(String? url) {
  final uri = url == null ? null : Uri.tryParse(url);
  return uri != null && (uri.scheme == 'http' || uri.scheme == 'https');
}
