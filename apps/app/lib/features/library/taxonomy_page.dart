import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:forui/forui.dart';
import 'package:material_ui/material_ui.dart';

import '../../api/client.dart';
import '../../data/providers.dart';
import '../../l10n/labels.dart';
import '../../shell/layout.dart';
import '../../shell/page_frame.dart';
import '../../widgets/async_view.dart';
import '../../widgets/category_seal.dart';
import '../../widgets/feedback.dart';
import '../../widgets/fields.dart';
import 'library_widgets.dart';
import '../../util/patch.dart';

Future<bool> showCategoryEditor(
  BuildContext context,
  WidgetRef ref, {
  Category? category,
}) {
  final editing = category != null;
  return showRecordForm(
    context: context,
    ref: ref,
    title: editing ? '编辑分类' : '新建分类',
    icon: FLucideIcons.shapes,
    initial: {'name': category?.name, 'description': category?.description},
    success: editing ? '已保存' : '已新建分类',
    fields: (context, d) => FieldColumn(
      children: [
        TextFieldX(
          label: fieldLabel('name'),
          value: d.get<String>('name'),
          autofocus: !editing,
          error: d.error('name'),
          onChanged: (v) => d.set('name', v),
        ),
        TextFieldX.multiline(
          label: fieldLabel('description'),
          value: d.get<String>('description'),
          error: d.error('description'),
          onChanged: (v) => d.set('description', v),
        ),
      ],
    ),
    submit: (d) async {
      final api = ref.read(requireApiProvider);
      final data = <String, dynamic>{
        'name': d.get<String>('name') ?? '',
        'description': d.get<String>('description'),
      };
      if (category == null) {
        data.removeWhere((_, v) => v == null);
        await api.createRecord(
          RecordType.categories,
          data,
          idempotencyKey: d.idempotencyKey,
        );
      } else {
        // 只提交改动过的字段，不对没动的空字段发显式 null
        final patch = changedFields(category.raw, data);
        if (patch.isNotEmpty) {
          await api.updateRecord(
            RecordType.categories,
            category.id,
            version: category.version,
            data: patch,
          );
        }
      }
    },
  );
}

Future<bool> showTagEditor(BuildContext context, WidgetRef ref, {Tag? tag}) {
  final editing = tag != null;
  return showRecordForm(
    context: context,
    ref: ref,
    title: editing ? '重命名标签' : '新建标签',
    icon: FLucideIcons.tag,
    initial: {'name': tag?.name},
    success: editing ? '已保存' : '已新建标签',
    fields: (context, d) => TextFieldX(
      label: fieldLabel('name'),
      value: d.get<String>('name'),
      autofocus: true,
      error: d.error('name'),
      onChanged: (v) => d.set('name', v),
    ),
    submit: (d) async {
      final api = ref.read(requireApiProvider);
      final data = {'name': d.get<String>('name') ?? ''};
      if (tag == null) {
        await api.createRecord(
          RecordType.tags,
          data,
          idempotencyKey: d.idempotencyKey,
        );
      } else {
        // 只提交改动过的字段，不对没动的空字段发显式 null
        final patch = changedFields(tag.raw, data);
        if (patch.isNotEmpty) {
          await api.updateRecord(
            RecordType.tags,
            tag.id,
            version: tag.version,
            data: patch,
          );
        }
      }
    },
  );
}

Future<void> deleteCategory(
  BuildContext context,
  WidgetRef ref,
  Category c,
  int serviceCount,
) async {
  final ok = await showConfirm(
    context,
    title: '删除分类"${c.name}"',
    message: serviceCount > 0 ? '$serviceCount 个服务会变为未分类。' : null,
    confirmLabel: '删除',
    confirmIcon: FLucideIcons.trash2,
    destructive: true,
  );
  if (!ok || !context.mounted) return;
  await runDelete(
    context,
    ref,
    type: RecordType.categories,
    id: c.id,
    version: c.version,
    mode: DeleteMode.delete,
    success: '已删除',
  );
}

Future<void> deleteTag(
  BuildContext context,
  WidgetRef ref,
  Tag tag,
  int serviceCount,
) async {
  final ok = await showConfirm(
    context,
    title: '删除标签"${tag.name}"',
    message: serviceCount > 0 ? '$serviceCount 个服务会去掉这个标签。' : null,
    confirmLabel: '删除',
    confirmIcon: FLucideIcons.trash2,
    destructive: true,
  );
  if (!ok || !context.mounted) return;
  await runDelete(
    context,
    ref,
    type: RecordType.tags,
    id: tag.id,
    version: tag.version,
    mode: DeleteMode.delete,
    success: '已删除',
  );
}

/// `/library/taxonomy`：分类与标签。
class TaxonomyPage extends StatelessWidget {
  const TaxonomyPage({super.key});

  @override
  Widget build(BuildContext context) => const PageFrame(child: TaxonomyView());
}

class TaxonomyView extends ConsumerWidget {
  const TaxonomyView({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final desktop = isDesktopLayout(context);
    final categories = ref.watch(categoriesProvider);
    final tags = ref.watch(tagsProvider);
    final services = ref.watch(servicesProvider(true)).value ?? const [];
    final perCategory = <String, int>{};
    final perTag = <String, int>{};
    for (final s in services) {
      if (s.categoryId != null) {
        perCategory[s.categoryId!] = (perCategory[s.categoryId!] ?? 0) + 1;
      }
      for (final t in s.tags) {
        perTag[t] = (perTag[t] ?? 0) + 1;
      }
    }

    final categoryTable = AsyncView<List<Category>>(
      value: categories,
      onRetry: () => ref.invalidate(categoriesProvider),
      data: (list) => desktop
          ? LibTable<Category>(
              rows: list,
              emptyMessage: '还没有分类',
              emptyIcon: FLucideIcons.shapes,
              emptyActionLabel: '新建分类',
              onEmptyAction: () => showCategoryEditor(context, ref),
              onTap: (c) => showCategoryEditor(context, ref, category: c),
              columns: [
                LibColumn(
                  label: '分类',
                  icon: FLucideIcons.shapes,
                  flex: 3,
                  cell: (c) => Row(
                    children: [
                      CategorySeal(category: c.name),
                      const SizedBox(width: 10),
                      Flexible(child: CellText(c.name, bold: true)),
                    ],
                  ),
                ),
                LibColumn(
                  label: '服务',
                  icon: FLucideIcons.package,
                  width: 64,
                  cell: (c) => CellText('${perCategory[c.id] ?? 0}'),
                ),
              ],
              trailing: (c) => RowActions(
                actions: [
                  RowAction(
                    '编辑',
                    FLucideIcons.pencil,
                    () => showCategoryEditor(context, ref, category: c),
                  ),
                  RowAction(
                    '删除',
                    FLucideIcons.trash2,
                    () =>
                        deleteCategory(context, ref, c, perCategory[c.id] ?? 0),
                  ),
                ],
              ),
            )
          : _cards<Category>(
              list,
              empty: '还没有分类',
              icon: FLucideIcons.shapes,
              leading: (c) => CategorySeal(category: c.name, size: 18),
              title: (c) => c.name,
              subtitle: (c) => '${perCategory[c.id] ?? 0} 个服务',
              onTap: (c) => showCategoryEditor(context, ref, category: c),
              onDelete: (c) =>
                  deleteCategory(context, ref, c, perCategory[c.id] ?? 0),
            ),
    );

    final tagTable = AsyncView<List<Tag>>(
      value: tags,
      onRetry: () => ref.invalidate(tagsProvider),
      data: (list) => desktop
          ? LibTable<Tag>(
              rows: list,
              emptyMessage: '还没有标签',
              emptyIcon: FLucideIcons.tag,
              emptyActionLabel: '新建标签',
              onEmptyAction: () => showTagEditor(context, ref),
              onTap: (tag) => showTagEditor(context, ref, tag: tag),
              columns: [
                LibColumn(
                  label: '标签',
                  icon: FLucideIcons.tag,
                  flex: 3,
                  cell: (tag) => CellText(tag.name, bold: true),
                ),
                LibColumn(
                  label: '服务',
                  icon: FLucideIcons.package,
                  width: 64,
                  cell: (tag) => CellText('${perTag[tag.name] ?? 0}'),
                ),
              ],
              trailing: (tag) => RowActions(
                actions: [
                  RowAction(
                    '重命名',
                    FLucideIcons.pencil,
                    () => showTagEditor(context, ref, tag: tag),
                  ),
                  RowAction(
                    '删除',
                    FLucideIcons.trash2,
                    () => deleteTag(context, ref, tag, perTag[tag.name] ?? 0),
                  ),
                ],
              ),
            )
          : _cards<Tag>(
              list,
              empty: '还没有标签',
              icon: FLucideIcons.tag,
              leading: (_) => const IconTile(FLucideIcons.tag, size: 32),
              title: (tag) => tag.name,
              subtitle: (tag) => '${perTag[tag.name] ?? 0} 个服务',
              onTap: (tag) => showTagEditor(context, ref, tag: tag),
              onDelete: (tag) =>
                  deleteTag(context, ref, tag, perTag[tag.name] ?? 0),
            ),
    );

    Widget add(String tooltip, VoidCallback onPress) => desktop
        ? FButton(
            onPress: onPress,
            variant: FButtonVariant.outline,
            size: FButtonSizeVariant.sm,
            mainAxisSize: MainAxisSize.min,
            prefix: const Icon(FLucideIcons.plus),
            child: Text(tooltip),
          )
        : RowIconButton(
            icon: FLucideIcons.plus,
            tooltip: tooltip,
            onPress: onPress,
          );

    final categorySection = FillSection(
      title: '分类',
      icon: FLucideIcons.shapes,
      fill: desktop,
      trailing: add('新建分类', () => showCategoryEditor(context, ref)),
      child: categoryTable,
    );
    final tagSection = FillSection(
      title: '标签',
      icon: FLucideIcons.tags,
      fill: desktop,
      trailing: add('新建标签', () => showTagEditor(context, ref)),
      child: tagTable,
    );

    if (desktop) {
      return Padding(
        padding: const EdgeInsets.fromLTRB(20, 16, 20, 0),
        child: Row(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Expanded(child: categorySection),
            const SizedBox(width: 20),
            Expanded(child: tagSection),
          ],
        ),
      );
    }
    return SingleChildScrollView(
      padding: const EdgeInsets.fromLTRB(16, 4, 16, 32),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [categorySection, tagSection],
      ),
    );
  }

  Widget _cards<T>(
    List<T> list, {
    required String empty,
    required IconData icon,
    required Widget Function(T) leading,
    required String Function(T) title,
    required String Function(T) subtitle,
    required ValueChanged<T> onTap,
    required ValueChanged<T> onDelete,
  }) {
    if (list.isEmpty) {
      return LibCard(leading: IconTile(icon, size: 32), title: empty);
    }
    return Column(
      children: [
        for (final item in list)
          Padding(
            padding: const EdgeInsets.only(bottom: 8),
            child: LibCard(
              leading: leading(item),
              title: title(item),
              subtitle: subtitle(item),
              onTap: () => onTap(item),
              trailing: RowIconButton(
                icon: FLucideIcons.trash2,
                tooltip: '删除',
                onPress: () => onDelete(item),
              ),
            ),
          ),
      ],
    );
  }
}
