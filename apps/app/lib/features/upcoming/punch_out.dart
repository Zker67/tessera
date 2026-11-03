import 'package:material_ui/material_ui.dart';

import '../../theme/motion.dart';
import '../../theme/tokens.dart';

/// "检票打孔"（`.ui/components.md` 动效三个主要时刻之一）：
/// 票根上出现一个圆孔（缩放 0 → 1，`fast`），随后整行收起（高度 → 0，`base`），然后才提交。
/// 提交失败时圆孔和这一行回弹，由 [onPunch] 负责提示原因。
class PunchOut extends StatefulWidget {
  const PunchOut({
    super.key,
    required this.ticket,
    required this.trailing,
    required this.onPunch,
    this.onPunched,
  });

  /// 被打孔的票根。圆孔落在右侧票根区域的上方。
  final Widget ticket;

  /// 票根下方靠右的操作（通常是"已处理"按钮），拿到触发打孔的回调和是否正在处理。
  final Widget Function(VoidCallback punch, bool busy) trailing;

  /// 动画结束后提交；返回是否成功。
  final Future<bool> Function() onPunch;

  /// 提交成功后调用（用于从列表中移除）。
  final VoidCallback? onPunched;

  @override
  State<PunchOut> createState() => PunchOutState();
}

class PunchOutState extends State<PunchOut> with TickerProviderStateMixin {
  late final AnimationController _hole = AnimationController(vsync: this);
  late final AnimationController _collapse = AnimationController(vsync: this);
  bool _busy = false;

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    final m = Motion.of(context);
    _hole.duration = m.fast;
    _hole.reverseDuration = m.fast;
    _collapse.duration = m.base;
    _collapse.reverseDuration = m.base;
  }

  @override
  void dispose() {
    _hole.dispose();
    _collapse.dispose();
    super.dispose();
  }

  /// 打孔并提交。
  Future<void> punch() async {
    if (_busy) return;
    setState(() => _busy = true);
    await _hole.forward();
    await _collapse.forward();
    final ok = await widget.onPunch();
    if (!mounted) return;
    if (ok) {
      widget.onPunched?.call();
    } else {
      await _collapse.reverse();
      await _hole.reverse();
    }
    if (mounted) setState(() => _busy = false);
  }

  @override
  Widget build(BuildContext context) {
    final t = TesseraTokens.of(context);
    final shrink = ReverseAnimation(
      CurvedAnimation(parent: _collapse, curve: Motion.standard),
    );
    return SizeTransition(
      sizeFactor: shrink,
      alignment: AlignmentDirectional.topStart,
      child: FadeTransition(
        opacity: shrink,
        child: Padding(
          padding: const EdgeInsets.only(bottom: 12),
          // 票根占满整行，操作放在下方靠右：窄屏上不挤压票面
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Stack(
                clipBehavior: Clip.none,
                children: [
                  widget.ticket,
                  Positioned(
                    right: TesseraTokens.stubWidth / 2 - 7,
                    top: 7,
                    child: IgnorePointer(
                      child: ScaleTransition(
                        scale: CurvedAnimation(
                          parent: _hole,
                          curve: Curves.easeOutBack,
                        ),
                        child: Container(
                          key: const ValueKey('punch-hole'),
                          width: 14,
                          height: 14,
                          decoration: BoxDecoration(
                            color: t.bg,
                            shape: BoxShape.circle,
                            border: Border.all(color: t.line, width: 1.5),
                          ),
                        ),
                      ),
                    ),
                  ),
                ],
              ),
              const SizedBox(height: 6),
              Align(
                alignment: Alignment.centerRight,
                child: widget.trailing(punch, _busy),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
