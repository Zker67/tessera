import 'package:flutter/services.dart';
import 'package:forui/forui.dart';
import 'package:material_ui/material_ui.dart';

import '../l10n/labels.dart';
import '../theme/motion.dart';
import '../theme/tokens.dart';
import '../util/format.dart';

/// 表单控件（`.ui/components.md`「新建与编辑」）。
///
/// 约定：
/// - 所有控件都是"受控"的：值从外部传入，变化通过 `onChanged` 回调交回；
///   文本类控件内部持有 controller，只在外部值与当前文本不同时同步。
/// - 空字符串一律回调为 `null`（= 未知 / 未填写），不默认成 0、USD 或 CNY。
/// - [error] 是字段级错误文案，通常来自 `ApiException.fieldErrors[field]`。

Widget? _errorText(String? error) => error == null ? null : Text(error);

String? _nullIfEmpty(String v) {
  final s = v.trim();
  return s.isEmpty ? null : s;
}

/// 维护一个与外部值同步的 TextEditingController。
mixin _SyncedText<W extends StatefulWidget> on State<W> {
  late final TextEditingController controller;

  String? get externalValue;

  @override
  void initState() {
    super.initState();
    controller = TextEditingController(text: externalValue ?? '');
  }

  @override
  void didUpdateWidget(covariant W oldWidget) {
    super.didUpdateWidget(oldWidget);
    final next = externalValue ?? '';
    if (_nullIfEmpty(controller.text) != _nullIfEmpty(next)) {
      controller.value = TextEditingValue(
        text: next,
        selection: TextSelection.collapsed(offset: next.length),
      );
    }
  }

  @override
  void dispose() {
    controller.dispose();
    super.dispose();
  }
}

/// 单行 / 多行文本。[maxLines] > 1 时为多行。
class TextFieldX extends StatefulWidget {
  const TextFieldX({
    super.key,
    required this.label,
    required this.value,
    required this.onChanged,
    this.hint,
    this.description,
    this.error,
    this.maxLines = 1,
    this.minLines,
    this.keyboardType,
    this.inputFormatters,
    this.autofocus = false,
    this.enabled = true,
    this.textAlign = TextAlign.start,
  });

  /// 多行文本（备注、说明）。
  const TextFieldX.multiline({
    super.key,
    required this.label,
    required this.value,
    required this.onChanged,
    this.hint,
    this.description,
    this.error,
    this.maxLines = 6,
    this.minLines = 3,
    this.autofocus = false,
    this.enabled = true,
  }) : keyboardType = TextInputType.multiline,
       inputFormatters = null,
       textAlign = TextAlign.start;

  final String label;
  final String? value;
  final ValueChanged<String?> onChanged;
  final String? hint;
  final String? description;
  final String? error;
  final int maxLines;
  final int? minLines;
  final TextInputType? keyboardType;
  final List<TextInputFormatter>? inputFormatters;
  final bool autofocus;
  final bool enabled;
  final TextAlign textAlign;

  @override
  State<TextFieldX> createState() => _TextFieldXState();
}

class _TextFieldXState extends State<TextFieldX> with _SyncedText {
  @override
  String? get externalValue => widget.value;

  @override
  Widget build(BuildContext context) => FTextField(
    control: FTextFieldControl.managed(
      controller: controller,
      onChange: (v) => widget.onChanged(_nullIfEmpty(v.text)),
    ),
    label: Text(widget.label),
    hint: widget.hint,
    description: widget.description == null ? null : Text(widget.description!),
    error: _errorText(widget.error),
    maxLines: widget.maxLines,
    minLines: widget.minLines,
    keyboardType: widget.keyboardType,
    inputFormatters: widget.inputFormatters,
    autofocus: widget.autofocus,
    enabled: widget.enabled,
    textAlign: widget.textAlign,
  );
}

/// 整数输入（提醒提前天数、周期月数等）。空 = null。
class IntField extends StatelessWidget {
  const IntField({
    super.key,
    required this.label,
    required this.value,
    required this.onChanged,
    this.hint,
    this.error,
    this.min = 0,
  });

  final String label;
  final int? value;
  final ValueChanged<int?> onChanged;
  final String? hint;
  final String? error;
  final int min;

  @override
  Widget build(BuildContext context) {
    final v = value;
    final err = error ?? (v != null && v < min ? '不能小于 $min' : null);
    return TextFieldX(
      label: label,
      value: v?.toString(),
      hint: hint,
      error: err,
      keyboardType: TextInputType.number,
      inputFormatters: [FilteringTextInputFormatter.digitsOnly],
      onChanged: (s) => onChanged(s == null ? null : int.tryParse(s)),
    );
  }
}

/// 金额校验：字符串十进制，最多 6 位小数。空 = 未知，返回 null。
String? validateAmount(String? value, {bool allowNegative = false}) {
  if (value == null || value.isEmpty) return null;
  if (!isValidDecimal(value, allowNegative: allowNegative)) {
    return allowNegative ? '请输入数字，最多 6 位小数' : '请输入非负数字，最多 6 位小数';
  }
  return null;
}

/// 金额 + 币种。金额始终是字符串，不经过 double；币种可为空（= 未知）。
///
/// [onChanged] 回调 `(amount, currency)`，两者都可能为 null。
/// 只填金额不填币种是合法的（币种未知），只是不参与汇总换算。
class MoneyField extends StatefulWidget {
  const MoneyField({
    super.key,
    required this.label,
    required this.amount,
    required this.currency,
    required this.onChanged,
    this.hint,
    this.error,
    this.allowNegative = false,
  });

  final String label;
  final String? amount;
  final String? currency;
  final void Function(String? amount, String? currency) onChanged;
  final String? hint;
  final String? error;
  final bool allowNegative;

  @override
  State<MoneyField> createState() => _MoneyFieldState();
}

class _MoneyFieldState extends State<MoneyField> with _SyncedText {
  @override
  String? get externalValue => widget.amount;

  @override
  Widget build(BuildContext context) {
    final local = validateAmount(
      _nullIfEmpty(controller.text),
      allowNegative: widget.allowNegative,
    );
    return Row(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Expanded(
          child: FTextField(
            control: FTextFieldControl.managed(
              controller: controller,
              onChange: (v) {
                setState(() {});
                widget.onChanged(_nullIfEmpty(v.text), widget.currency);
              },
            ),
            label: Text(widget.label),
            hint: widget.hint ?? '未知',
            error: _errorText(widget.error ?? local),
            keyboardType: TextInputType.numberWithOptions(
              decimal: true,
              signed: widget.allowNegative,
            ),
            inputFormatters: [
              FilteringTextInputFormatter.allow(
                RegExp(widget.allowNegative ? r'[-0-9.]' : r'[0-9.]'),
              ),
            ],
          ),
        ),
        const SizedBox(width: 10),
        SizedBox(
          width: 132,
          child: CurrencyPicker(
            label: '币种',
            value: widget.currency,
            onChanged: (c) =>
                widget.onChanged(_nullIfEmpty(controller.text), c),
          ),
        ),
      ],
    );
  }
}

const _customCurrency = '__custom__';

/// 币种选择：常用 CNY / USD / EUR / JPY / HKD，或输入其他 ISO 4217 代码；可清空（= 未知）。
class CurrencyPicker extends StatefulWidget {
  const CurrencyPicker({
    super.key,
    required this.label,
    required this.value,
    required this.onChanged,
    this.error,
  });

  final String label;
  final String? value;
  final ValueChanged<String?> onChanged;
  final String? error;

  @override
  State<CurrencyPicker> createState() => _CurrencyPickerState();
}

class _CurrencyPickerState extends State<CurrencyPicker> {
  late bool _custom = _isCustom(widget.value);

  static bool _isCustom(String? v) =>
      v != null && v.isNotEmpty && !commonCurrencies.contains(v);

  @override
  void didUpdateWidget(covariant CurrencyPicker oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (_isCustom(widget.value)) _custom = true;
  }

  @override
  Widget build(BuildContext context) {
    if (_custom) {
      return TextFieldX(
        label: widget.label,
        value: widget.value,
        hint: 'ISO 代码',
        error:
            widget.error ??
            (widget.value != null &&
                    !RegExp(r'^[A-Z]{3}$').hasMatch(widget.value!)
                ? '三位大写字母'
                : null),
        inputFormatters: [
          FilteringTextInputFormatter.allow(RegExp('[A-Za-z]')),
          LengthLimitingTextInputFormatter(3),
          _UpperCase(),
        ],
        onChanged: (v) {
          if (v == null) setState(() => _custom = false);
          widget.onChanged(v);
        },
      );
    }
    return FSelect<String>(
      items: {for (final c in commonCurrencies) c: c, '其他…': _customCurrency},
      control: FSelectControl.lifted(
        value: widget.value,
        onChange: (v) {
          if (v == _customCurrency) {
            setState(() => _custom = true);
            widget.onChanged(null);
          } else {
            widget.onChanged(v);
          }
        },
      ),
      label: Text(widget.label),
      hint: '未知',
      clearable: true,
      forceErrorText: widget.error,
    );
  }
}

class _UpperCase extends TextInputFormatter {
  @override
  TextEditingValue formatEditUpdate(
    TextEditingValue oldValue,
    TextEditingValue newValue,
  ) => newValue.copyWith(text: newValue.text.toUpperCase());
}

/// 枚举选择。选项和显示文案来自 `lib/l10n/labels.dart` 的 [group]。
/// [exclude] 用来隐藏不适合当前场景的值；[clearable] 时可清空为 null。
class EnumSelect extends StatelessWidget {
  const EnumSelect({
    super.key,
    required this.group,
    required this.value,
    required this.onChanged,
    this.label,
    this.hint,
    this.error,
    this.clearable = false,
    this.exclude = const {},
  });

  final String group;
  final String? value;
  final ValueChanged<String?> onChanged;

  /// 默认用 `fieldLabel(group)`。
  final String? label;
  final String? hint;
  final String? error;
  final bool clearable;
  final Set<String> exclude;

  @override
  Widget build(BuildContext context) {
    final options = {
      for (final e in enumOptions(group).entries)
        if (!exclude.contains(e.key)) e.value: e.key,
    };
    return FSelect<String>(
      items: options,
      control: FSelectControl.lifted(value: value, onChange: onChanged),
      label: Text(label ?? fieldLabel(group)),
      hint: hint ?? '未填写',
      clearable: clearable,
      forceErrorText: error,
    );
  }
}

/// 计费周期：`billing_cycle` + 选"自定义周期"时的月数。
class CycleField extends StatelessWidget {
  const CycleField({
    super.key,
    required this.cycle,
    required this.months,
    required this.onChanged,
    this.error,
  });

  final String? cycle;
  final int? months;
  final void Function(String? cycle, int? months) onChanged;
  final String? error;

  @override
  Widget build(BuildContext context) {
    final m = Motion.of(context);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      mainAxisSize: MainAxisSize.min,
      children: [
        EnumSelect(
          group: 'billing_cycle',
          value: cycle,
          error: error,
          onChanged: (c) => onChanged(c, c == 'custom' ? months : null),
        ),
        AnimatedSize(
          duration: m.base,
          curve: Motion.standard,
          alignment: Alignment.topCenter,
          child: cycle == 'custom'
              ? Padding(
                  padding: const EdgeInsets.only(top: 12),
                  child: IntField(
                    label: fieldLabel('billing_cycle_months'),
                    value: months,
                    min: 1,
                    hint: '如 3 表示每季度',
                    onChanged: (v) => onChanged(cycle, v),
                  ),
                )
              : const SizedBox(width: double.infinity),
        ),
      ],
    );
  }
}

/// 日期选择（只到日）。值是 `YYYY-MM-DD` 字符串；空 = 未知。
/// 不用系统原生选择器：弹出 Forui 日历。
///
/// 服务端日期允许只到月或年（如 `2026-03`）；这种值会显示在说明里，选新日期后才覆盖。
class DateField extends StatelessWidget {
  const DateField({
    super.key,
    required this.label,
    required this.value,
    required this.onChanged,
    this.hint,
    this.error,
    this.clearable = true,
  });

  final String label;
  final String? value;
  final ValueChanged<String?> onChanged;
  final String? hint;
  final String? error;
  final bool clearable;

  @override
  Widget build(BuildContext context) {
    final v = value;
    final full = v != null && RegExp(r'^\d{4}-\d{2}-\d{2}').hasMatch(v);
    final date = full ? parseFlexDate(v) : null;
    return FDateField.calendar(
      selectionControl: FDateSelectionControl.liftedSingle(
        value: date,
        onChange: (d) {
          if (d == null) return onChanged(null);
          // 重选同一天时保留原值里的时间（如观测时间 15:00），不降成只有日期
          if (date != null && v!.length > 10 && isoDate(date) == isoDate(d)) {
            return;
          }
          onChanged(isoDate(d));
        },
        toggleable: false,
      ),
      format: (_, d, _) => isoDate(d),
      label: Text(label),
      hint: v != null && !full ? '当前：$v' : (hint ?? '未知'),
      clearable: clearable,
      forceErrorText: error,
    );
  }
}

/// 开关。
class SwitchField extends StatelessWidget {
  const SwitchField({
    super.key,
    required this.label,
    required this.value,
    required this.onChanged,
    this.description,
  });

  final String label;
  final bool value;
  final ValueChanged<bool> onChanged;
  final String? description;

  @override
  Widget build(BuildContext context) => FSwitch(
    value: value,
    onChange: onChanged,
    label: Text(label),
    description: description == null ? null : Text(description!),
  );
}

/// 标签多选：点选已有标签，或输入新标签名（保存时服务端自动创建）。值是标签名。
class TagPicker extends StatefulWidget {
  const TagPicker({
    super.key,
    required this.label,
    required this.options,
    required this.selected,
    required this.onChanged,
  });

  final String label;

  /// 已有标签名。
  final List<String> options;
  final List<String> selected;
  final ValueChanged<List<String>> onChanged;

  @override
  State<TagPicker> createState() => _TagPickerState();
}

class _TagPickerState extends State<TagPicker> {
  final _input = TextEditingController();

  @override
  void dispose() {
    _input.dispose();
    super.dispose();
  }

  void _toggle(String name) {
    final next = [...widget.selected];
    next.contains(name) ? next.remove(name) : next.add(name);
    widget.onChanged(next);
  }

  void _add() {
    final name = _input.text.trim();
    if (name.isEmpty) return;
    _input.clear();
    if (!widget.selected.contains(name)) {
      widget.onChanged([...widget.selected, name]);
    }
  }

  @override
  Widget build(BuildContext context) {
    final t = TesseraTokens.of(context);
    final all = {...widget.options, ...widget.selected}.toList()..sort();
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      mainAxisSize: MainAxisSize.min,
      children: [
        Text(
          widget.label,
          style: TextStyle(
            fontSize: 14,
            fontWeight: FontWeight.w500,
            color: t.ink,
          ),
        ),
        const SizedBox(height: 8),
        if (all.isNotEmpty)
          Wrap(
            spacing: 8,
            runSpacing: 8,
            children: [
              for (final name in all)
                TagChip(
                  label: name,
                  selected: widget.selected.contains(name),
                  onTap: () => _toggle(name),
                ),
            ],
          ),
        const SizedBox(height: 10),
        FTextField(
          control: FTextFieldControl.managed(controller: _input),
          hint: '新标签，回车添加',
          onSubmit: (_) => _add(),
          suffixBuilder: (context, style, variants) => Padding(
            padding: const EdgeInsets.only(right: 4),
            child: FButton.icon(
              onPress: _add,
              variant: FButtonVariant.ghost,
              child: const Icon(FLucideIcons.plus),
            ),
          ),
        ),
      ],
    );
  }
}

/// 可切换的标签胶囊。选中：`sel` 底 + 加粗 + 勾；未选：`sunk` 底。
class TagChip extends StatelessWidget {
  const TagChip({
    super.key,
    required this.label,
    required this.selected,
    this.onTap,
    this.icon,
  });

  final String label;
  final bool selected;
  final VoidCallback? onTap;
  final IconData? icon;

  @override
  Widget build(BuildContext context) {
    final t = TesseraTokens.of(context);
    final m = Motion.of(context);
    final leading = selected ? FLucideIcons.check : icon;
    return Semantics(
      button: onTap != null,
      selected: selected,
      child: PressScale(
        onTap: onTap,
        enabled: onTap != null,
        child: AnimatedContainer(
          duration: m.fast,
          curve: Motion.standard,
          padding: const EdgeInsets.symmetric(horizontal: 11, vertical: 6),
          decoration: BoxDecoration(
            color: selected ? t.sel : t.sunk,
            borderRadius: BorderRadius.circular(999),
            border: Border.all(color: selected ? t.ink3 : t.line),
          ),
          child: Row(
            mainAxisSize: MainAxisSize.min,
            children: [
              if (leading != null) ...[
                Icon(leading, size: 13, color: t.ink),
                const SizedBox(width: 5),
              ],
              Text(
                label,
                style: TextStyle(
                  fontSize: 13,
                  color: t.ink,
                  fontWeight: selected ? FontWeight.w600 : FontWeight.w400,
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

/// 表单分组的纵向间距（字段之间 14）。
class FieldColumn extends StatelessWidget {
  const FieldColumn({super.key, required this.children, this.gap = 14});

  final List<Widget> children;
  final double gap;

  @override
  Widget build(BuildContext context) => Column(
    crossAxisAlignment: CrossAxisAlignment.stretch,
    mainAxisSize: MainAxisSize.min,
    children: [
      for (var i = 0; i < children.length; i++) ...[
        if (i > 0) SizedBox(height: gap),
        children[i],
      ],
    ],
  );
}
