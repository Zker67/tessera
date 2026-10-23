import { useState, type FormEvent } from "react";
import { getRouteApi, useNavigate } from "@tanstack/react-router";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { TesseraMark } from "@/components/app-shell";
import { api, ApiError } from "@/lib/api";
import { keys, queryClient } from "@/lib/queries";

const route = getRouteApi("/login");

export function LoginPage() {
  const { redirect } = route.useSearch();
  const navigate = useNavigate();
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!password) {
      setError("请输入密码");
      return;
    }
    setPending(true);
    setError(null);
    try {
      await api.login(password);
      queryClient.setQueryData(keys.session, { authenticated: true });
      // 只接受站内相对路径，避免被构造成跳转到外部地址
      if (redirect && redirect.startsWith("/") && !redirect.startsWith("//")) {
        await navigate({ href: redirect });
      } else {
        await navigate({ to: "/" });
      }
    } catch (e) {
      // 后端区分"密码不正确"和"尝试次数过多"，两者都是 401，直接显示后端说明
      setError(e instanceof ApiError || e instanceof Error ? e.message : "登录失败");
    } finally {
      setPending(false);
    }
  }

  return (
    <main className="relative flex min-h-svh items-center justify-center overflow-hidden px-4">
      <MosaicBackdrop />
      <div className="relative w-full max-w-sm rounded-2xl border bg-card/95 p-8 shadow-sm backdrop-blur">
        <div className="mb-8 flex flex-col items-center gap-3 text-center">
          <TesseraMark className="size-10" />
          <div>
            <h1 className="text-xl font-semibold tracking-tight">Tessera</h1>
            <p className="mt-1 text-sm text-muted-foreground">订阅与权益台账</p>
          </div>
        </div>
        <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="password">访问密码</Label>
            <Input
              id="password"
              type="password"
              autoComplete="current-password"
              autoFocus
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              aria-invalid={!!error}
              aria-describedby={error ? "login-error" : undefined}
            />
          </div>
          {error && (
            <p id="login-error" role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
          <Button type="submit" size="lg" disabled={pending}>
            {pending ? "登录中…" : "进入"}
          </Button>
        </form>
      </div>
    </main>
  );
}

// 登录页背景：稀疏的马赛克方片
function MosaicBackdrop() {
  const tiles = ["--tile-terracotta", "--tile-ochre", "--tile-verdigris", "--tile-slate"];
  return (
    <div
      aria-hidden
      className="pointer-events-none absolute inset-0 grid grid-cols-8 gap-2 p-2 opacity-[0.12] sm:grid-cols-12"
    >
      {Array.from({ length: 96 }, (_, i) => {
        const pick = (i * 7 + Math.floor(i / 5)) % 9;
        return (
          <div
            key={i}
            className="aspect-square rounded-md"
            style={{ background: pick < 4 ? `var(${tiles[pick]})` : "transparent" }}
          />
        );
      })}
    </div>
  );
}
