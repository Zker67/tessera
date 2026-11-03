import 'dart:convert';

import 'client.dart';

/// 设置、MCP 令牌、App 设备、操作历史、导出、备份、元数据。
extension SettingsApi on TesseraApi {
  Future<AppSettings> settings() async =>
      AppSettings.fromJson(await requestMap('GET', '/api/settings'));

  /// 修改设置。只提交要改的字段：`time_zone`、`display_currency`（null 表示不换算）、`balance_stale_days`。
  Future<AppSettings> updateSettings(Map<String, dynamic> patch) async =>
      AppSettings.fromJson(
        await requestMap('PATCH', '/api/settings', data: patch),
      );

  // ---------- MCP 令牌 ----------

  Future<List<AccessToken>> accessTokens() async => [
    for (final t in await requestList('GET', '/api/tokens'))
      AccessToken.fromJson(t),
  ];

  /// 创建 MCP 令牌；返回值里的明文 `token` 只出现这一次。
  Future<AccessToken> createAccessToken({
    required String name,
    required String scope,
  }) async => AccessToken.fromJson(
    await requestMap(
      'POST',
      '/api/tokens',
      data: {'name': name, 'scope': scope},
    ),
  );

  Future<AccessToken> revokeAccessToken(String id) async =>
      AccessToken.fromJson(await requestMap('POST', '/api/tokens/$id/revoke'));

  // ---------- App 设备 ----------

  Future<List<AppDevice>> appDevices() async => [
    for (final d in await requestList('GET', '/api/app-devices'))
      AppDevice.fromJson(d),
  ];

  Future<AppDevice> revokeAppDevice(String id) async => AppDevice.fromJson(
    await requestMap('POST', '/api/app-devices/$id/revoke'),
  );

  // ---------- 历史、导出、备份 ----------

  Future<List<AuditEntry>> auditLog({
    String? entityType,
    String? entityId,
    int limit = 100,
  }) async => [
    for (final a in await requestList(
      'GET',
      '/api/audit',
      query: {'entity_type': entityType, 'entity_id': entityId, 'limit': limit},
    ))
      AuditEntry.fromJson(a),
  ];

  /// 导出全部业务数据（不含令牌、会话和幂等记录）。返回格式化后的 JSON 文本，便于保存成文件。
  Future<String> exportJson() async {
    final data = await requestMap('GET', '/api/export');
    return const JsonEncoder.withIndent('  ').convert(data);
  }

  /// 在服务器数据目录生成在线备份。
  Future<BackupResult> backup() async =>
      BackupResult.fromJson(await requestMap('POST', '/api/backup'));

  // ---------- 元数据 ----------

  Future<Meta> meta() async =>
      Meta.fromJson(await requestMap('GET', '/api/meta'));

  Future<EntityMeta> entityMeta(String type) async =>
      EntityMeta.fromJson(await requestMap('GET', '/api/meta/$type'));
}
