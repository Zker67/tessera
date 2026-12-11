// MCP 接入配置片段（SV17）：新建令牌后直接给出可复制的 Claude Code 命令和 Codex 配置，不用自己按 docs/mcp.md 拼。
// 写法核对于 2026-12-11 的官方文档：Claude Code `claude mcp add --transport http … --header`，
// Codex `[mcp_servers.<名称>]` 的 `url` + `bearer_token_env_var`。

/** 在 Agent 里注册的服务名。 */
export const MCP_SERVER_NAME = "tessera";

/** Codex 读取令牌的环境变量名。 */
export const CODEX_TOKEN_ENV = "TESSERA_MCP_TOKEN";

/** MCP 地址：优先用服务端配置的对外地址（TESSERA_PUBLIC_URL），否则用这台设备连接的地址。 */
export function mcpEndpoint(
  publicUrl: string | null | undefined,
  serverUrl: string | undefined,
): string {
  const base = (publicUrl || serverUrl || "").replace(/\/+$/, "");
  return base ? `${base}/mcp` : "";
}

/** Claude Code：一条命令，--scope user 让所有项目都能用。 */
export function claudeCommand(endpoint: string, token: string): string {
  return `claude mcp add --transport http --scope user ${MCP_SERVER_NAME} ${endpoint} --header "Authorization: Bearer ${token}"`;
}

function tomlString(s: string): string {
  return `"${s.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
}

/** Codex：写进 ~/.codex/config.toml 的一段；令牌不写进文件，从环境变量读。 */
export function codexToml(endpoint: string): string {
  return [
    `[mcp_servers.${MCP_SERVER_NAME}]`,
    `url = ${tomlString(endpoint)}`,
    `bearer_token_env_var = ${tomlString(CODEX_TOKEN_ENV)}`,
  ].join("\n");
}

/** Codex 的环境变量：Windows 用 setx（之后新开的终端生效），macOS / Linux 用 export。 */
export function codexEnv(token: string, platform: "windows" | "unix"): string {
  return platform === "windows"
    ? `setx ${CODEX_TOKEN_ENV} "${token}"`
    : `export ${CODEX_TOKEN_ENV}="${token}"`;
}
