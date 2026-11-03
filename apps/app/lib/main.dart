import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';

import 'api/errors.dart';
import 'app.dart';

/// 读取失败的自动重试：只重试服务端标记为可重试的错误（网络、超时、5xx），
/// 校验、冲突、未登录等错误立即显示，不反复请求。最多 3 次，间隔 0.5s / 1s / 2s。
Duration? _retry(int retryCount, Object error) {
  if (retryCount >= 3) return null;
  if (error is! ApiException || !error.retryable) return null;
  return Duration(milliseconds: 500 * (1 << retryCount));
}

void main() {
  runApp(const ProviderScope(retry: _retry, child: TesseraApp()));
}
