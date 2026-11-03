import 'package:forui/forui.dart';
import 'package:material_ui/material_ui.dart';

import '../api/errors.dart';
import '../theme/tokens.dart';
import 'adaptive_sheet.dart';

/// 成功提示（toast）。文案用动作的结果，如"已保存""已记录关闭续费，供应商侧需自行取消"。
void showSuccess(BuildContext context, String message, {IconData? icon}) {
  showFToast(
    context: context,
    icon: Icon(icon ?? FLucideIcons.check),
    title: Text(message),
  );
}

/// 失败提示：说明发生了什么；不道歉，不含糊。
void showFailure(BuildContext context, Object error) {
  final message = describeError(error);
  showFToast(
    context: context,
    icon: const Icon(FLucideIcons.circleAlert),
    title: Text(message),
  );
}

/// 把异常转成给用户看的一句话。
String describeError(Object error) {
  if (error is ApiException) {
    if (error.isVersionConflict) return '数据已被修改，请刷新后重试';
    if (error.isNetwork) return '无法连接服务器，请检查网络或服务器地址';
    if (error.isValidation && error.fieldErrors.isNotEmpty) {
      final e = error.fieldErrors.entries.first;
      return '${e.key}：${e.value}';
    }
    return error.message;
  }
  return '操作失败';
}

/// 执行一次写操作并统一处理结果：
/// - 成功：显示 [success] 提示，返回结果；
/// - 版本冲突：弹出"数据已被修改"，用户选择"刷新后重试"时调用 [onConflictRefresh]；
/// - 其他失败：显示失败提示。失败时返回 null。
///
/// 字段级的校验错误请调用方自己从 [ApiException.fieldErrors] 取出就地显示，
/// 这时传 `rethrowValidation: true`。
Future<T?> runWrite<T>(
  BuildContext context,
  Future<T> Function() action, {
  String? success,
  VoidCallback? onConflictRefresh,
  bool rethrowValidation = false,
}) async {
  try {
    final result = await action();
    if (success != null && context.mounted) showSuccess(context, success);
    return result;
  } on ApiException catch (e) {
    if (rethrowValidation && e.isValidation) rethrow;
    if (!context.mounted) return null;
    if (e.isVersionConflict) {
      final refresh = await showConfirm(
        context,
        title: '数据已被修改',
        message: '这条记录在别处被修改过。刷新后再改，避免覆盖别人的修改。',
        confirmLabel: '刷新后重试',
        confirmIcon: FLucideIcons.refreshCw,
      );
      if (refresh) onConflictRefresh?.call();
    } else {
      showFailure(context, e);
    }
    return null;
  }
}

/// 确认框。[destructive] 时确认按钮用红色。返回用户是否确认。
Future<bool> showConfirm(
  BuildContext context, {
  required String title,
  String? message,
  required String confirmLabel,
  IconData? confirmIcon,
  bool destructive = false,
}) async {
  final ok = await showAdaptiveSheet<bool>(
    context: context,
    title: title,
    builder: (context) {
      final t = TesseraTokens.of(context);
      return message == null
          ? const SizedBox.shrink()
          : Text(
              message,
              style: TextStyle(fontSize: 14, color: t.ink2, height: 1.5),
            );
    },
    actions: (context) => [
      FButton(
        onPress: () => Navigator.of(context).pop(false),
        variant: FButtonVariant.outline,
        mainAxisSize: MainAxisSize.min,
        prefix: const Icon(FLucideIcons.x),
        child: const Text('取消'),
      ),
      FButton(
        onPress: () => Navigator.of(context).pop(true),
        variant: destructive
            ? FButtonVariant.destructive
            : FButtonVariant.primary,
        mainAxisSize: MainAxisSize.min,
        prefix: Icon(confirmIcon ?? FLucideIcons.check),
        child: Text(confirmLabel),
      ),
    ],
  );
  return ok ?? false;
}
