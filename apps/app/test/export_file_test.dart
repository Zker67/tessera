import 'dart:io';

import 'package:flutter_test/flutter_test.dart';
import 'package:tessera_app/features/settings/settings_widgets.dart';

void main() {
  test('建议文件名带日期时间，扩展名为 .json', () {
    expect(
      exportFileName(DateTime(2026, 11, 3, 9, 5, 7)),
      'tessera-export-20261103-090507.json',
    );
  });

  test('另存为时用户没写扩展名会补上 .json，写了就不重复', () async {
    final dir = await Directory.systemTemp.createTemp('tessera-export-');
    addTearDown(() => dir.delete(recursive: true));
    final sep = Platform.pathSeparator;

    final a = await writeExport('{"a":1}', '${dir.path}${sep}mine');
    expect(a.path, '${dir.path}${sep}mine.json');
    expect(await a.readAsString(), '{"a":1}');

    final b = await writeExport('{}', '${dir.path}${sep}backup.JSON');
    expect(b.path, '${dir.path}${sep}backup.JSON');
  });
}
