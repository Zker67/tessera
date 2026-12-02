import { useState, type FormEvent } from "react";
import { useNavigate } from "@tanstack/react-router";
import { ArrowRight, KeyRound, LogIn, MonitorSmartphone, PencilLine, Server } from "lucide-react";
import { Logo } from "@/components/shell/brand";
import { ThemeButton } from "@/components/shell/theme-button";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { callErrorMessage, useConnection, useSetServer, useSignIn } from "@/lib/connection";
import { hasTitleBar, inMyGo } from "@/lib/platform";

// 首次使用（.ui/layouts.md「首次使用」）：
//   1. 服务地址：Go 检查 /api/health 是不是 Tessera 服务，通过后保存；
//   2. 访问密码 + 设备名：Go 换取本机设备令牌，存进系统凭据库（页面拿不到令牌）。
// 令牌失效（401）或退出登录后也回到这里，服务地址保留，直接从第 2 步开始。

export function SetupPage() {
  const connection = useConnection();
  const state = connection.data;
  const [step, setStep] = useState<"server" | "password">(state?.serverUrl ? "password" : "server");

  return (
    <div className="flex min-h-dvh flex-col bg-bg">
      {hasTitleBar && (
        <header className="titlebar flex shrink-0 items-center gap-2.5 pl-4">
          <span className="flex-1 text-[13px] font-semibold text-ink-2">Tessera</span>
          <ThemeButton className="mr-1" />
        </header>
      )}
      <main className="flex flex-1 items-start justify-center px-4 pt-[12vh] pb-10 desk:items-center desk:pt-0">
        <div className="w-full max-w-[400px]">
          <div className="mb-6 flex items-center gap-3">
            <Logo className="size-10 rounded-[11px]" />
            <div>
              <h1 className="text-[20px] font-semibold">
                {step === "server" ? "服务地址" : "登录"}
              </h1>
              <p className="num text-[14px] text-ink-3">{step === "server" ? "1 / 2" : "2 / 2"}</p>
            </div>
          </div>
          {!inMyGo ? (
            <p className="rounded-[12px] bg-card p-4 text-[15px] text-ink-2">
              请在 Tessera 应用里打开。
            </p>
          ) : step === "server" || !state?.serverUrl ? (
            <ServerStep initial={state?.serverUrl ?? ""} onDone={() => setStep("password")} />
          ) : (
            <PasswordStep
              serverUrl={state.serverUrl}
              defaultName={state.device?.name ?? state.defaultDeviceName}
              onChangeServer={() => setStep("server")}
            />
          )}
        </div>
      </main>
    </div>
  );
}

function ServerStep({ initial, onDone }: { initial: string; onDone: () => void }) {
  const [url, setUrl] = useState(initial);
  const setServer = useSetServer();

  function submit(e: FormEvent) {
    e.preventDefault();
    if (!url.trim()) return;
    setServer.mutate(url, { onSuccess: onDone });
  }

  return (
    <form onSubmit={submit} className="grid gap-5">
      <Field
        label="服务地址"
        icon={Server}
        error={setServer.error ? callErrorMessage(setServer.error) : null}
      >
        {(control) => (
          <Input
            {...control}
            value={url}
            onChange={(e) => {
              setUrl(e.target.value);
              if (setServer.error) setServer.reset();
            }}
            placeholder="https://tessera.example.net"
            inputMode="url"
            autoComplete="url"
            autoCapitalize="off"
            autoCorrect="off"
            spellCheck={false}
            autoFocus
          />
        )}
      </Field>
      <Button
        type="submit"
        variant="primary"
        size="lg"
        block
        icon={ArrowRight}
        pending={setServer.isPending}
        disabled={!url.trim()}
      >
        下一步
      </Button>
    </form>
  );
}

function PasswordStep({
  serverUrl,
  defaultName,
  onChangeServer,
}: {
  serverUrl: string;
  defaultName: string;
  onChangeServer: () => void;
}) {
  const [password, setPassword] = useState("");
  const [deviceName, setDeviceName] = useState(defaultName);
  const signIn = useSignIn();
  const navigate = useNavigate();

  function submit(e: FormEvent) {
    e.preventDefault();
    if (!password) return;
    signIn.mutate(
      { password, deviceName },
      { onSuccess: () => void navigate({ to: "/", replace: true }) },
    );
  }

  return (
    <form onSubmit={submit} className="grid gap-5">
      <div className="flex items-center gap-2.5 rounded-[12px] bg-card py-2 pr-2 pl-3.5">
        <Server aria-hidden className="size-[18px] shrink-0 text-ink-2" />
        <span className="min-w-0 flex-1 truncate text-[15px] desk:text-[14px]">
          {serverUrl.replace(/^https?:\/\//, "")}
        </span>
        <Button variant="ghost" size="sm" icon={PencilLine} onClick={onChangeServer}>
          更换
        </Button>
      </div>
      <Field
        label="访问密码"
        icon={KeyRound}
        error={signIn.error ? callErrorMessage(signIn.error) : null}
      >
        {(control) => (
          <Input
            {...control}
            type="password"
            value={password}
            onChange={(e) => {
              setPassword(e.target.value);
              if (signIn.error) signIn.reset();
            }}
            autoComplete="current-password"
            autoFocus
          />
        )}
      </Field>
      <Field label="设备名" icon={MonitorSmartphone}>
        {(control) => (
          <Input
            {...control}
            value={deviceName}
            onChange={(e) => setDeviceName(e.target.value)}
            maxLength={80}
            autoComplete="off"
          />
        )}
      </Field>
      <Button
        type="submit"
        variant="primary"
        size="lg"
        block
        icon={LogIn}
        pending={signIn.isPending}
        disabled={!password}
      >
        登录
      </Button>
    </form>
  );
}
