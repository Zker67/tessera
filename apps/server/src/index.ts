import { createCtx, ensureDefaultReminderRules, openDatabase, SYSTEM } from "@tessera/core";
import { createApp } from "./app.ts";
import { loadConfig } from "./config.ts";
import { startScheduler } from "./scheduler.ts";

const config = loadConfig();
const handle = openDatabase(config.databaseFile);
ensureDefaultReminderRules(createCtx(handle, SYSTEM));
const scheduler = startScheduler(handle, config);

const server = createApp({ handle, config }).listen(config.port, config.host, () => {
  console.log(`tessera server listening on http://${config.host}:${config.port}`);
  console.log(`database: ${config.databaseFile}`);
  if (!config.webDist)
    console.log("未设置 TESSERA_WEB_DIST：只提供 API 和 /mcp，界面请用 apps/web 开发服务器");
});

function shutdown() {
  scheduler.stop();
  server.close(() => {
    handle.close();
    process.exit(0);
  });
}
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
