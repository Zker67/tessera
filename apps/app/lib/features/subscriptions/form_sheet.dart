import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:forui/forui.dart';
import 'package:material_ui/material_ui.dart';

import '../../api/client.dart';
import '../../data/providers.dart';
import '../../widgets/adaptive_sheet.dart';
import '../../widgets/feedback.dart';

/// 一个弹出表单的状态：字段值、字段错误、是否保存中，以及本次编辑的幂等键。
///
/// 表单主体和底部"保存"按钮在弹出层里是两棵子树，靠它共享状态。
class FormCtl extends ChangeNotifier {
  FormCtl([Map<String, dynamic> initial = const {}]) : values = {...initial};

  final Map<String, dynamic> values;
  Map<String, String> errors = {};
  bool saving = false;

  /// 新建时的幂等键：同一个表单重试保存时复用，服务端不会重复新建。
  final String idempotencyKey = newIdempotencyKey();

  Object? operator [](String key) => values[key];

  String? str(String key) {
    final v = values[key];
    return v is String && v.isNotEmpty ? v : null;
  }

  double? number(String key) {
    final v = values[key];
    return v is num ? v.toDouble() : null;
  }

  int? integer(String key) {
    final v = values[key];
    return v is num ? v.toInt() : null;
  }

  bool flag(String key, [bool fallback = false]) {
    final v = values[key];
    return v is bool ? v : fallback;
  }

  String? error(String key) => errors[key];

  void set(String key, Object? value) {
    values[key] = value;
    errors.remove(key);
    notifyListeners();
  }

  void setAll(Map<String, Object?> patch) {
    values.addAll(patch);
    for (final k in patch.keys) {
      errors.remove(k);
    }
    notifyListeners();
  }

  void setErrors(Map<String, String> next) {
    errors = next;
    notifyListeners();
  }

  void setSaving(bool v) {
    saving = v;
    notifyListeners();
  }
}

/// 弹出一个表单（手机底部面板 / 桌面对话框），底部是"取消 + 保存"。
///
/// [save] 返回非 null 时关闭并把结果交回调用方；返回 null 表示失败已提示、留在表单里。
/// 校验错误（`validation_failed`）由这里捕获：字段在表单里时就地显示，否则用 toast 提示。
Future<T?> showFormSheet<T>({
  required BuildContext context,
  required String title,
  IconData? icon,
  required FormCtl ctl,
  required Widget Function(BuildContext context, FormCtl ctl) body,
  required Future<T?> Function(BuildContext context, WidgetRef ref) save,
  String saveLabel = '保存',
  IconData saveIcon = FLucideIcons.check,
  double desktopWidth = 520,
  Widget? leadingAction,
}) => showAdaptiveSheet<T>(
  context: context,
  title: title,
  icon: icon,
  desktopWidth: desktopWidth,
  builder: (context) => ListenableBuilder(
    listenable: ctl,
    builder: (context, _) => body(context, ctl),
  ),
  actions: (context) => [
    ?leadingAction,
    // 保存中禁用"取消"：请求已经发出，取消只会让用户误以为没有写入
    ListenableBuilder(
      listenable: ctl,
      builder: (context, _) => FButton(
        onPress: ctl.saving ? null : () => Navigator.of(context).maybePop(),
        variant: FButtonVariant.outline,
        mainAxisSize: MainAxisSize.min,
        prefix: const Icon(FLucideIcons.x),
        child: const Text('取消'),
      ),
    ),
    SaveButton<T>(ctl: ctl, label: saveLabel, icon: saveIcon, save: save),
  ],
);

/// 表单的保存按钮：保存中禁用；成功后关闭弹出层。
class SaveButton<T> extends ConsumerWidget {
  const SaveButton({
    super.key,
    required this.ctl,
    required this.save,
    this.label = '保存',
    this.icon = FLucideIcons.check,
    this.closeOnSuccess = true,
    this.onSaved,
  });

  final FormCtl ctl;
  final Future<T?> Function(BuildContext context, WidgetRef ref) save;
  final String label;
  final IconData icon;
  final bool closeOnSuccess;
  final void Function(T result)? onSaved;

  @override
  Widget build(BuildContext context, WidgetRef ref) => ListenableBuilder(
    listenable: ctl,
    builder: (context, _) => FButton(
      onPress: ctl.saving ? null : () => _run(context, ref),
      mainAxisSize: MainAxisSize.min,
      prefix: ctl.saving
          ? const SizedBox.square(
              dimension: 14,
              child: CircularProgressIndicator(strokeWidth: 2),
            )
          : Icon(icon),
      child: Text(label),
    ),
  );

  Future<void> _run(BuildContext context, WidgetRef ref) async {
    ctl.setErrors(const {});
    ctl.setSaving(true);
    try {
      final result = await save(context, ref);
      if (result == null || !context.mounted) return;
      onSaved?.call(result);
      if (closeOnSuccess) Navigator.of(context).pop(result);
    } on FormConflict {
      // 记录在别处被修改：关闭表单，让用户在刷新后的最新数据上重新编辑，不提交旧值
      if (context.mounted) {
        showSuccess(
          context,
          '数据已被修改，已刷新为最新内容，请重新编辑',
          icon: FLucideIcons.refreshCw,
        );
        Navigator.of(context).pop();
      }
    } on ApiException catch (e) {
      final fields = e.fieldErrors;
      final shown = {
        for (final f in fields.entries)
          if (ctl.values.containsKey(f.key) || f.key == 'service_id')
            f.key: f.value,
      };
      ctl.setErrors(shown);
      if (shown.length != fields.length && context.mounted) {
        showFailure(context, e);
      }
    } finally {
      if (context.mounted) ctl.setSaving(false);
    }
  }
}

/// 表单保存遇到版本冲突：数据已刷新，表单应关闭，由用户在最新数据上重新编辑。
class FormConflict implements Exception {
  const FormConflict();
}

/// 表单保存的统一写法：成功提示并刷新全部数据；校验错误抛回给 [SaveButton] 就地显示；
/// 版本冲突时刷新数据并抛出 [FormConflict]，由 [SaveButton] 关闭表单。
///
/// 冲突后不会"只换版本号再提交"：表单里的值和比较基准都是打开时的旧数据，
/// 那样会覆盖别人刚改过的同一字段。
Future<T?> guardedWrite<T>(
  BuildContext context,
  WidgetRef ref,
  FormCtl ctl,
  Future<T> Function() action, {
  String? success,
}) async {
  try {
    final result = await action();
    if (success != null && context.mounted) showSuccess(context, success);
    ref.refreshTessera();
    return result;
  } on ApiException catch (e) {
    if (e.isValidation) rethrow;
    if (e.isVersionConflict) {
      ref.refreshTessera();
      throw const FormConflict();
    }
    if (context.mounted) showFailure(context, e);
    return null;
  }
}
