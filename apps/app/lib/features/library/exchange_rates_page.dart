import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:forui/forui.dart';
import 'package:material_ui/material_ui.dart';

import '../../api/client.dart';
import '../../data/providers.dart';
import '../../l10n/labels.dart';
import '../../shell/layout.dart';
import '../../shell/page_frame.dart';
import '../../theme/tokens.dart';
import '../../util/format.dart';
import '../../widgets/async_view.dart';
import '../../widgets/feedback.dart';
import '../../widgets/fields.dart';
import 'library_widgets.dart';
import '../../util/patch.dart';

Future<bool> showRateEditor(
  BuildContext context,
  WidgetRef ref, {
  ExchangeRate? rate,
}) {
  final editing = rate != null;
  return showRecordForm(
    context: context,
    ref: ref,
    title: editing ? '编辑汇率' : '新建汇率',
    icon: FLucideIcons.coins,
    initial: {
      // 币种对不预设，由用户自己选
      'base_currency': rate?.baseCurrency,
      'quote_currency': rate?.quoteCurrency,
      'rate': rate?.rate,
      'as_of': rate?.asOf ?? isoDate(today()),
      'source': rate?.source ?? '手动记录',
    },
    success: editing ? '已保存' : '已新建汇率',
    fields: (context, d) {
      final rateText = d.get<String>('rate');
      return FieldColumn(
        children: [
          Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Expanded(
                child: CurrencyPicker(
                  label: fieldLabel('base_currency'),
                  value: d.get<String>('base_currency'),
                  error: d.error('base_currency'),
                  onChanged: (v) => d.set('base_currency', v),
                ),
              ),
              const SizedBox(width: 12),
              Expanded(
                child: CurrencyPicker(
                  label: fieldLabel('quote_currency'),
                  value: d.get<String>('quote_currency'),
                  error: d.error('quote_currency'),
                  onChanged: (v) => d.set('quote_currency', v),
                ),
              ),
            ],
          ),
          TextFieldX(
            label: fieldLabel('rate'),
            value: rateText,
            hint: '1 单位原币 = ? 目标币',
            keyboardType: const TextInputType.numberWithOptions(decimal: true),
            inputFormatters: [
              FilteringTextInputFormatter.allow(RegExp(r'[0-9.]')),
            ],
            error:
                d.error('rate') ??
                (rateText != null && !isValidDecimal(rateText)
                    ? '请输入数字，最多 6 位小数'
                    : null),
            onChanged: (v) => d.set('rate', v),
          ),
          DateField(
            label: fieldLabel('as_of'),
            value: d.get<String>('as_of'),
            clearable: false,
            error: d.error('as_of'),
            onChanged: (v) => d.set('as_of', v),
          ),
          TextFieldX(
            label: fieldLabel('source'),
            value: d.get<String>('source'),
            error: d.error('source'),
            onChanged: (v) => d.set('source', v),
          ),
        ],
      );
    },
    submit: (d) async {
      final api = ref.read(requireApiProvider);
      final data = <String, dynamic>{
        'base_currency': d.get<String>('base_currency') ?? '',
        'quote_currency': d.get<String>('quote_currency') ?? '',
        'rate': d.get<String>('rate') ?? '',
        'as_of': d.get<String>('as_of') ?? '',
        'source': d.get<String>('source') ?? '',
      };
      if (rate == null) {
        await api.createRecord(
          RecordType.exchangeRates,
          data,
          idempotencyKey: d.idempotencyKey,
        );
      } else {
        // 只提交改动过的字段，不对没动的空字段发显式 null
        final patch = changedFields(rate.raw, data);
        if (patch.isNotEmpty) {
          await api.updateRecord(
            RecordType.exchangeRates,
            rate.id,
            version: rate.version,
            data: patch,
          );
        }
      }
    },
  );
}

Future<void> deleteRate(
  BuildContext context,
  WidgetRef ref,
  ExchangeRate r,
) async {
  final ok = await showConfirm(
    context,
    title: '删除汇率 ${r.baseCurrency} → ${r.quoteCurrency}（${r.asOf}）',
    confirmLabel: '删除',
    confirmIcon: FLucideIcons.trash2,
    destructive: true,
  );
  if (!ok || !context.mounted) return;
  await runDelete(
    context,
    ref,
    type: RecordType.exchangeRates,
    id: r.id,
    version: r.version,
    mode: DeleteMode.delete,
    success: '已删除',
  );
}

/// `/library/rates`：汇率（只用于展示换算）。
class ExchangeRatesPage extends ConsumerWidget {
  const ExchangeRatesPage({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) => PageFrame(
    actions: [
      if (!isDesktopLayout(context))
        FButton.icon(
          onPress: () => showRateEditor(context, ref),
          variant: FButtonVariant.ghost,
          child: const Icon(FLucideIcons.plus),
        ),
    ],
    child: const ExchangeRatesView(),
  );
}

class ExchangeRatesView extends ConsumerStatefulWidget {
  const ExchangeRatesView({super.key});

  @override
  ConsumerState<ExchangeRatesView> createState() => _ExchangeRatesViewState();
}

class _ExchangeRatesViewState extends ConsumerState<ExchangeRatesView> {
  String _text = '';

  List<ExchangeRate> _rows(List<ExchangeRate> all) {
    final q = _text.trim().toUpperCase();
    final rows = [
      for (final r in all)
        if (q.isEmpty ||
            r.baseCurrency.contains(q) ||
            r.quoteCurrency.contains(q) ||
            r.source.toUpperCase().contains(q))
          r,
    ];
    rows.sort((a, b) => b.asOf.compareTo(a.asOf));
    return rows;
  }

  @override
  Widget build(BuildContext context) {
    final desktop = isDesktopLayout(context);
    final t = TesseraTokens.of(context);
    final rates = ref.watch(exchangeRatesProvider);
    final filtered = _text.trim().isNotEmpty;
    void clear() => setState(() => _text = '');

    final search = FilterSearch(
      value: _text,
      hint: '搜索币种、来源',
      onChanged: (v) => setState(() => _text = v),
    );

    String pair(ExchangeRate r) => '${r.baseCurrency} → ${r.quoteCurrency}';
    String rateText(ExchangeRate r) =>
        '1 ${r.baseCurrency} = ${r.rate} ${r.quoteCurrency}';

    return AsyncView<List<ExchangeRate>>(
      value: rates,
      onRetry: () => ref.invalidate(exchangeRatesProvider),
      data: (all) {
        final rows = _rows(all);
        if (desktop) {
          return Padding(
            padding: const EdgeInsets.fromLTRB(20, 16, 20, 20),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Row(
                  children: [
                    SizedBox(width: 280, child: search),
                    const Spacer(),
                    FButton(
                      onPress: () => showRateEditor(context, ref),
                      mainAxisSize: MainAxisSize.min,
                      prefix: const Icon(FLucideIcons.plus),
                      child: const Text('新建汇率'),
                    ),
                  ],
                ),
                const SizedBox(height: 14),
                Expanded(
                  child: LibTable<ExchangeRate>(
                    rows: rows,
                    filtered: filtered,
                    onClearFilter: clear,
                    emptyMessage: '还没有汇率',
                    emptyIcon: FLucideIcons.coins,
                    emptyActionLabel: '新建汇率',
                    onEmptyAction: () => showRateEditor(context, ref),
                    onTap: (r) => showRateEditor(context, ref, rate: r),
                    columns: [
                      LibColumn(
                        label: '币种',
                        icon: FLucideIcons.arrowLeftRight,
                        flex: 2,
                        cell: (r) => CellText(pair(r), bold: true),
                      ),
                      LibColumn(
                        label: fieldLabel('rate'),
                        icon: FLucideIcons.coins,
                        flex: 3,
                        cell: (r) => CellText(rateText(r)),
                      ),
                      LibColumn(
                        label: fieldLabel('as_of'),
                        icon: FLucideIcons.calendar,
                        flex: 2,
                        cell: (r) => CellText(formatFlexDate(r.asOf)),
                      ),
                      LibColumn(
                        label: fieldLabel('source'),
                        icon: FLucideIcons.fileText,
                        flex: 2,
                        cell: (r) => CellText(r.source, secondary: true),
                      ),
                    ],
                    trailing: (r) => RowActions(
                      actions: [
                        RowAction(
                          '编辑',
                          FLucideIcons.pencil,
                          () => showRateEditor(context, ref, rate: r),
                        ),
                        RowAction(
                          '删除',
                          FLucideIcons.trash2,
                          () => deleteRate(context, ref, r),
                        ),
                      ],
                    ),
                  ),
                ),
              ],
            ),
          );
        }
        return LibCardList<ExchangeRate>(
          rows: rows,
          header: Padding(
            padding: const EdgeInsets.only(bottom: 6),
            child: search,
          ),
          filtered: filtered,
          onClearFilter: clear,
          emptyMessage: '还没有汇率',
          emptyIcon: FLucideIcons.coins,
          emptyActionLabel: '新建汇率',
          onEmptyAction: () => showRateEditor(context, ref),
          card: (r) => LibCard(
            leading: const IconTile(FLucideIcons.arrowLeftRight),
            title: rateText(r),
            subtitle: '${formatFlexDate(r.asOf)}　${r.source}',
            onTap: () => showRateEditor(context, ref, rate: r),
            trailing: RowIconButton(
              icon: FLucideIcons.trash2,
              tooltip: '删除',
              onPress: () => deleteRate(context, ref, r),
            ),
          ),
        );
      },
      skeleton: () => desktop
          ? const SizedBox.shrink()
          : Column(
              children: [
                for (var i = 0; i < 3; i++)
                  Container(
                    height: 60,
                    margin: const EdgeInsets.fromLTRB(16, 8, 16, 0),
                    color: t.card,
                  ),
              ],
            ),
    );
  }
}
