import { useId, useState } from "react";
import { Check, Copy, KeyRound, Plus, TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Modal } from "@/components/ui/modal";
import { Segmented } from "@/components/ui/segmented";
import { api, ApiError } from "@/lib/api";
import { errorMessage, invalidateData } from "@/lib/queries";
import { claudeCommand, codexEnv, codexToml } from "./mcp-snippets";

// 新建 MCP 令牌：名称 + 权限（只读 / 读写）。创建后明文只显示这一次，同时给出 Claude Code / Codex 的
// 接入配置（SV17，见 mcp-snippets.ts），复制后点「我已保存」关闭。

interface DialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCopy: (text: string) => Promise<boolean>;
  /** MCP 地址；为空时不给接入配置 */
  endpoint: string;
}

export function TokenCreateDialog(props: DialogProps) {
  const [session, setSession] = useState(0);
  const [wasOpen, setWasOpen] = useState(props.open);
  if (props.open !== wasOpen) {
    setWasOpen(props.open);
    if (props.open) setSession((s) => s + 1);
  }
  return <Inner key={session} {...props} />;
}

function Inner({ open, onOpenChange, onCopy, endpoint }: DialogProps) {
  const formId = useId();
  const [name, setName] = useState("");
  const [scope, setScope] = useState<"read" | "write">("read");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [token, setToken] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  async function create() {
    const n = name.trim();
    if (!n) {
      setError("必填");
      document.getElementById(`${formId}-name`)?.focus();
      return;
    }
    if (n.length > 80) {
      setError("最多 80 个字");
      return;
    }
    setPending(true);
    try {
      const res = await api.createToken(n, scope);
      await invalidateData();
      setToken(res.token);
    } catch (e) {
      setError(
        e instanceof ApiError && e.issues.length
          ? e.issues.map((i) => i.message).join("；")
          : errorMessage(e),
      );
    } finally {
      setPending(false);
    }
  }

  return (
    <Modal
      open={open}
      onOpenChange={(next) => !pending && onOpenChange(next)}
      title={token ? "令牌已创建" : "新建 MCP 令牌"}
      icon={KeyRound}
      size={token && endpoint ? "md" : "sm"}
      footer={
        token ? (
          <Button
            variant="primary"
            icon={Check}
            onClick={() => onOpenChange(false)}
            className="max-desk:flex-1"
          >
            我已保存
          </Button>
        ) : (
          <>
            <Button variant="secondary" disabled={pending} onClick={() => onOpenChange(false)}>
              取消
            </Button>
            <Button
              type="submit"
              form={formId}
              variant="primary"
              icon={Plus}
              pending={pending}
              className="max-desk:flex-1"
            >
              创建
            </Button>
          </>
        )
      }
    >
      {token ? (
        <div className="grid gap-3">
          <p className="flex items-start gap-2 rounded-[12px] bg-yellow/25 px-3.5 py-3 text-[14px]">
            <TriangleAlert aria-hidden className="mt-0.5 size-4 shrink-0" />
            明文只显示这一次，关闭后无法再查看。
          </p>
          <Field label="令牌">
            {(control) => (
              <Input
                {...control}
                readOnly
                value={token}
                spellCheck={false}
                className="font-mono text-[13px]"
                onFocus={(e) => e.currentTarget.select()}
                end={
                  <Button
                    size="sm"
                    variant="ghost"
                    icon={copied ? Check : Copy}
                    className="-mr-2"
                    onClick={() => void onCopy(token).then(setCopied)}
                  >
                    {copied ? "已复制" : "复制"}
                  </Button>
                }
              />
            )}
          </Field>
          {endpoint && <SetupSnippets endpoint={endpoint} token={token} onCopy={onCopy} />}
        </div>
      ) : (
        <form
          id={formId}
          noValidate
          className="grid gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            void create();
          }}
        >
          <Field id={`${formId}-name`} label="名称" required error={error}>
            {(control) => (
              <Input
                {...control}
                value={name}
                maxLength={80}
                placeholder="例如 Claude Code"
                invalid={control["aria-invalid"]}
                onChange={(e) => {
                  setName(e.target.value);
                  setError(null);
                }}
              />
            )}
          </Field>
          <Field label="权限" hint="只读只能查询；读写还可以新增和修改记录">
            {() => (
              <Segmented
                aria-label="权限"
                value={scope}
                onValueChange={setScope}
                options={[
                  { value: "read", label: "只读" },
                  { value: "write", label: "读写" },
                ]}
              />
            )}
          </Field>
        </form>
      )}
    </Modal>
  );
}

/** 接入配置：Claude Code 一条命令；Codex 一段 config.toml 加一个环境变量（令牌不写进配置文件）。 */
function SetupSnippets({
  endpoint,
  token,
  onCopy,
}: {
  endpoint: string;
  token: string;
  onCopy: (text: string) => Promise<boolean>;
}) {
  const [agent, setAgent] = useState<"claude" | "codex">("claude");
  return (
    <div className="grid gap-3">
      <Segmented
        aria-label="接入哪个 Agent"
        value={agent}
        onValueChange={setAgent}
        options={[
          { value: "claude", label: "Claude Code" },
          { value: "codex", label: "Codex" },
        ]}
      />
      {agent === "claude" ? (
        <Snippet label="在终端运行" text={claudeCommand(endpoint, token)} onCopy={onCopy} />
      ) : (
        <>
          <Snippet label="写进 ~/.codex/config.toml" text={codexToml(endpoint)} onCopy={onCopy} />
          <Snippet
            label="设置环境变量（Windows，之后新开的终端生效）"
            text={codexEnv(token, "windows")}
            onCopy={onCopy}
          />
          <Snippet
            label="或 macOS / Linux（写进 ~/.zshrc 或 ~/.bashrc）"
            text={codexEnv(token, "unix")}
            onCopy={onCopy}
          />
        </>
      )}
    </div>
  );
}

function Snippet({
  label,
  text,
  onCopy,
}: {
  label: string;
  text: string;
  onCopy: (text: string) => Promise<boolean>;
}) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="grid gap-1.5">
      <div className="flex items-center justify-between gap-2 text-[13px] text-ink-2">
        {label}
        <Button
          size="sm"
          variant="ghost"
          icon={copied ? Check : Copy}
          className="-mr-2"
          onClick={() => void onCopy(text).then(setCopied)}
        >
          {copied ? "已复制" : "复制"}
        </Button>
      </div>
      <pre className="rounded-[10px] bg-sunk px-3 py-2.5 font-mono text-[12.5px] break-all whitespace-pre-wrap select-text">
        {text}
      </pre>
    </div>
  );
}
