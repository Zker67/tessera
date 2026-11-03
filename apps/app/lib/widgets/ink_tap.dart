import 'package:material_ui/material_ui.dart';

/// 可点击区域：就近包一层透明 Material 再放 InkWell。
///
/// App 外壳是 Forui，不提供 Material 祖先；InkWell 直接放在卡片里会报
/// "No Material widget found"，水波纹也会被卡片背景挡住。凡是不在自带
/// Material 的容器里的点击区域，都用它代替 InkWell。
class InkTap extends StatelessWidget {
  const InkTap({
    super.key,
    required this.onTap,
    required this.child,
    this.borderRadius,
    this.customBorder,
  });

  final VoidCallback? onTap;
  final Widget child;
  final BorderRadius? borderRadius;
  final ShapeBorder? customBorder;

  @override
  Widget build(BuildContext context) => Material(
    type: MaterialType.transparency,
    child: InkWell(
      onTap: onTap,
      borderRadius: borderRadius,
      customBorder: customBorder,
      child: child,
    ),
  );
}
