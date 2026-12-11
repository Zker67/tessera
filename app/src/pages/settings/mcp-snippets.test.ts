import { expect, test } from "vite-plus/test";
import { claudeCommand, codexEnv, codexToml, mcpEndpoint } from "./mcp-snippets";

const TOKEN = "tsr_example";

test("MCP 地址：对外地址优先，去掉结尾的 /；都没有时为空", () => {
  expect(mcpEndpoint("https://tessera.example.com/", "http://192.0.2.10:3000")).toBe(
    "https://tessera.example.com/mcp",
  );
  expect(mcpEndpoint(null, "http://192.0.2.10:3000")).toBe("http://192.0.2.10:3000/mcp");
  expect(mcpEndpoint(undefined, undefined)).toBe("");
});

test("Claude Code 命令带地址和 Bearer 令牌", () => {
  expect(claudeCommand("https://tessera.example.com/mcp", TOKEN)).toBe(
    'claude mcp add --transport http --scope user tessera https://tessera.example.com/mcp --header "Authorization: Bearer tsr_example"',
  );
});

test("Codex 配置不含令牌明文，令牌走环境变量", () => {
  const toml = codexToml("https://tessera.example.com/mcp");
  expect(toml).toBe(
    '[mcp_servers.tessera]\nurl = "https://tessera.example.com/mcp"\nbearer_token_env_var = "TESSERA_MCP_TOKEN"',
  );
  expect(toml).not.toContain(TOKEN);
  expect(codexEnv(TOKEN, "windows")).toBe('setx TESSERA_MCP_TOKEN "tsr_example"');
  expect(codexEnv(TOKEN, "unix")).toBe('export TESSERA_MCP_TOKEN="tsr_example"');
});

test("TOML 字符串转义反斜杠和引号", () => {
  expect(codexToml('http://a/"b\\c')).toContain('url = "http://a/\\"b\\\\c"');
});
