import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:forui/forui.dart';
import 'package:material_ui/material_ui.dart';

import '../../api/client.dart';
import '../../data/providers.dart';
import '../../l10n/labels.dart';
import '../../widgets/fields.dart';
import 'library_widgets.dart';
import '../../util/patch.dart';

/// 新建 / 编辑服务。成功返回 true。
Future<bool> showServiceEditor(
  BuildContext context,
  WidgetRef ref, {
  Service? service,
}) async {
  final categories = await ref.read(categoriesProvider.future);
  final tags = await ref.read(tagsProvider.future);
  if (!context.mounted) return false;
  final editing = service != null;
  return showRecordForm(
    context: context,
    ref: ref,
    title: editing ? '编辑服务' : '新建服务',
    icon: FLucideIcons.package,
    initial: {
      'name': service?.name,
      'category_id': service?.categoryId,
      'tags': service?.tags ?? const <String>[],
      'description': service?.description,
      'website_url': service?.websiteUrl,
      'pricing_url': service?.pricingUrl,
      'notes': service?.notes,
    },
    success: editing ? '已保存' : '已新建服务',
    fields: (context, d) => FieldColumn(
      children: [
        TextFieldX(
          label: fieldLabel('name'),
          value: d.get<String>('name'),
          error: d.error('name'),
          autofocus: !editing,
          onChanged: (v) => d.set('name', v),
        ),
        RefSelect(
          label: fieldLabel('category_id'),
          options: {for (final c in categories) c.name: c.id},
          value: d.get<String>('category_id'),
          hint: '未分类',
          error: d.error('category_id'),
          onChanged: (v) => d.set('category_id', v),
        ),
        TagPicker(
          label: fieldLabel('tags'),
          options: [for (final t in tags) t.name],
          selected: [...?d.get<List<String>>('tags')],
          onChanged: (v) => d.set('tags', v),
        ),
        TextFieldX.multiline(
          label: fieldLabel('description'),
          value: d.get<String>('description'),
          error: d.error('description'),
          onChanged: (v) => d.set('description', v),
        ),
        TextFieldX(
          label: fieldLabel('website_url'),
          value: d.get<String>('website_url'),
          hint: 'https://',
          keyboardType: TextInputType.url,
          error: d.error('website_url'),
          onChanged: (v) => d.set('website_url', v),
        ),
        TextFieldX(
          label: fieldLabel('pricing_url'),
          value: d.get<String>('pricing_url'),
          hint: 'https://',
          keyboardType: TextInputType.url,
          error: d.error('pricing_url'),
          onChanged: (v) => d.set('pricing_url', v),
        ),
        TextFieldX.multiline(
          label: fieldLabel('notes'),
          value: d.get<String>('notes'),
          error: d.error('notes'),
          onChanged: (v) => d.set('notes', v),
        ),
      ],
    ),
    submit: (d) async {
      final api = ref.read(requireApiProvider);
      final data = <String, dynamic>{
        'name': d.get<String>('name') ?? '',
        'category_id': d.get<String>('category_id'),
        'tags': d.get<List<String>>('tags') ?? const <String>[],
        'description': d.get<String>('description'),
        'website_url': d.get<String>('website_url'),
        'pricing_url': d.get<String>('pricing_url'),
        'notes': d.get<String>('notes'),
      };
      if (service == null) {
        // 新建时不提交空字段
        data.removeWhere((_, v) => v == null);
        await api.createRecord(
          RecordType.services,
          data,
          idempotencyKey: d.idempotencyKey,
        );
      } else {
        // 只提交改动过的字段，不对没动的空字段发显式 null
        final patch = changedFields(service.raw, data);
        if (patch.isNotEmpty) {
          await api.updateRecord(
            RecordType.services,
            service.id,
            version: service.version,
            data: patch,
          );
        }
      }
    },
  );
}

/// 归档 / 恢复 / 删除服务。
Future<bool> archiveService(BuildContext context, WidgetRef ref, Service s) =>
    runDelete(
      context,
      ref,
      type: RecordType.services,
      id: s.id,
      version: s.version,
      mode: s.archived ? DeleteMode.restore : DeleteMode.archive,
      success: s.archived ? '已恢复' : '已归档',
    );

Future<bool> deleteService(
  BuildContext context,
  WidgetRef ref,
  Service s,
) async {
  final ok = await showConfirmDelete(context, '删除服务"${s.name}"');
  if (!ok || !context.mounted) return false;
  return runDelete(
    context,
    ref,
    type: RecordType.services,
    id: s.id,
    version: s.version,
    mode: DeleteMode.delete,
    success: '已删除',
  );
}
