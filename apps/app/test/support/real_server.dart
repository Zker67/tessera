// 集成测试用的真实服务端：用临时数据目录启动 apps/server（真实 SQLite + 真实 HTTP）。
// 只用虚构数据，不读取 apps/server/.env；端口每次随机，不影响开发用的 3000 端口。
import 'dart:convert';
import 'dart:io';

import 'package:flutter_test/flutter_test.dart';
import 'package:tessera_app/api/client.dart';

const realServerPassword = 'integration-pass-123';

Future<int> _freePort() async {
  final socket = await ServerSocket.bind(InternetAddress.loopbackIPv4, 0);
  final port = socket.port;
  await socket.close();
  return port;
}

class RealServer {
  RealServer({this.env = const {}});

  /// 额外的环境变量（如 `TESSERA_SCHEDULER_INTERVAL_MS`）。
  final Map<String, String> env;

  late Process _process;
  late Directory dataDir;
  late String baseUrl;
  final log = StringBuffer();

  /// 启动服务端并等待 `/api/health` 就绪。需要在 apps/app 目录下运行。
  Future<void> start() async {
    final sep = Platform.pathSeparator;
    final serverDir = Directory('${Directory.current.path}$sep..${sep}server');
    if (!File('${serverDir.path}${sep}src${sep}index.ts').existsSync()) {
      fail('找不到 apps/server，测试需要在 apps/app 目录下运行');
    }
    dataDir = await Directory.systemTemp.createTemp('tessera-app-it-');
    final port = await _freePort();
    baseUrl = 'http://127.0.0.1:$port';
    _process = await Process.start(
      'node',
      ['src/index.ts'],
      workingDirectory: serverDir.path,
      environment: {
        'TESSERA_PASSWORD': realServerPassword,
        'TESSERA_DATA_DIR': dataDir.path,
        'PORT': '$port',
        'HOST': '127.0.0.1',
        'NTFY_URL': '',
        'TESSERA_WEB_DIST': '',
        ...env,
      },
    );
    _process.stdout.transform(utf8.decoder).listen(log.write);
    _process.stderr.transform(utf8.decoder).listen(log.write);

    final client = HttpClient();
    final deadline = DateTime.now().add(const Duration(seconds: 40));
    while (true) {
      try {
        final req = await client.getUrl(Uri.parse('$baseUrl/api/health'));
        final res = await req.close();
        await res.drain<void>();
        if (res.statusCode == 200) break;
      } catch (_) {
        // 服务还没起来
      }
      if (DateTime.now().isAfter(deadline)) {
        fail('服务端 40 秒内没有就绪：\n$log');
      }
      await Future<void>.delayed(const Duration(milliseconds: 300));
    }
    client.close();
  }

  /// 换取 App 令牌，返回已登录的客户端。
  Future<TesseraApi> signIn({
    String deviceName = '集成测试设备',
    void Function()? onUnauthorized,
  }) async {
    final issued = await TesseraApi(baseUrl: baseUrl).issueAppToken(
      password: realServerPassword,
      deviceName: deviceName,
      platform: 'windows',
    );
    return TesseraApi(
      baseUrl: baseUrl,
      token: issued.token,
      onUnauthorized: onUnauthorized,
    );
  }

  Future<void> stop() async {
    _process.kill();
    if (Platform.isWindows) {
      // 连同可能的子进程一起结束
      await Process.run('taskkill', ['/F', '/T', '/PID', '${_process.pid}']);
    }
    await _process.exitCode.timeout(
      const Duration(seconds: 10),
      onTimeout: () => -1,
    );
    for (var i = 0; i < 10; i++) {
      try {
        if (dataDir.existsSync()) dataDir.deleteSync(recursive: true);
        break;
      } catch (_) {
        await Future<void>.delayed(const Duration(milliseconds: 300));
      }
    }
  }
}
