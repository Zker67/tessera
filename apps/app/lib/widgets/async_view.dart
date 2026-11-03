import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';
import 'package:skeletonizer/skeletonizer.dart';

import '../theme/motion.dart';
import '../theme/tokens.dart';
import 'states.dart';

/// 异步数据的统一呈现（`.ui/components.md`「加载」）：
/// - 首次加载：用 [skeleton] 生成骨架屏（灰色占位，按真实布局），不用转圈；
/// - 刷新中：保留旧内容，不闪烁；
/// - 失败且没有旧内容：错误说明 + 重试。
///
/// [skeleton] 返回一份用假数据渲染的真实布局，Skeletonizer 会把它画成占位块。
class AsyncView<T> extends StatelessWidget {
  const AsyncView({
    super.key,
    required this.value,
    required this.data,
    this.skeleton,
    this.onRetry,
  });

  final AsyncValue<T> value;
  final Widget Function(T data) data;
  final Widget Function()? skeleton;
  final VoidCallback? onRetry;

  @override
  Widget build(BuildContext context) {
    final m = Motion.of(context);
    final Widget child;
    if (value.hasValue) {
      child = KeyedSubtree(
        key: const ValueKey('data'),
        child: data(value.requireValue),
      );
    } else if (value.hasError) {
      child = KeyedSubtree(
        key: const ValueKey('error'),
        child: ErrorState(error: value.error!, onRetry: onRetry ?? () {}),
      );
    } else {
      child = KeyedSubtree(
        key: const ValueKey('loading'),
        child: skeleton == null
            ? const SizedBox.shrink()
            : TesseraSkeleton(child: skeleton!()),
      );
    }
    return AnimatedSwitcher(
      duration: m.base,
      switchInCurve: Motion.standard,
      switchOutCurve: Motion.standard,
      layoutBuilder: (current, previous) => Stack(
        alignment: Alignment.topCenter,
        children: [...previous, ?current],
      ),
      child: child,
    );
  }
}

/// Tessera 配色的骨架屏：底色取 `sunk`，脉冲在 `sunk` 与 `line` 之间。
class TesseraSkeleton extends StatelessWidget {
  const TesseraSkeleton({super.key, required this.child, this.enabled = true});

  final Widget child;
  final bool enabled;

  @override
  Widget build(BuildContext context) {
    final t = TesseraTokens.of(context);
    final reduced = Motion.of(context).reduced;
    return Skeletonizer(
      enabled: enabled,
      ignorePointers: true,
      effect: reduced
          ? SolidColorEffect(color: t.sunk)
          : PulseEffect(from: t.sunk, to: t.line),
      child: child,
    );
  }
}
