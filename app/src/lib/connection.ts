import { useMutation, useQuery } from "@tanstack/react-query";
import { isCallError } from "mygo-runtime";
import { Connection, type ConnectionState } from "@/mygo";
import { inMyGo, isAndroid } from "./platform";
import { keys, queryClient } from "./queries";

// 连接与登录：服务地址存在 Go 那边的 settings.json，设备令牌在系统凭据库，
// 页面只看到 ConnectionState（没有令牌）。

/** 在浏览器里直接打开开发服务器时的占位状态：没有 Go，不能登录。 */
const OUTSIDE_MYGO: ConnectionState = {
  serverUrl: "",
  signedIn: false,
  device: null,
  defaultDeviceName: "",
  platform: isAndroid ? "android" : "other",
};

export function fetchConnection(): Promise<ConnectionState> {
  return inMyGo ? Connection.state() : Promise.resolve(OUTSIDE_MYGO);
}

/** 当前连接状态；只在登录、退出、换地址或令牌失效时变化。 */
export function useConnection() {
  return useQuery({ queryKey: keys.connection, queryFn: fetchConnection, staleTime: Infinity });
}

/** 确保拿到连接状态（路由的 beforeLoad 用）。 */
export function ensureConnection(): Promise<ConnectionState> {
  return queryClient.ensureQueryData({
    queryKey: keys.connection,
    queryFn: fetchConnection,
    staleTime: Infinity,
  });
}

function store(state: ConnectionState) {
  queryClient.setQueryData(keys.connection, state);
}

/** 令牌失效（服务端返回 401）：Go 已删除令牌，这里同步页面状态，保留服务地址。 */
export function markSignedOut() {
  const prev = queryClient.getQueryData<ConnectionState>(keys.connection);
  if (prev) store({ ...prev, signedIn: false, device: null });
  // 业务数据属于上一次登录，清掉，避免回来时闪出旧内容
  queryClient.removeQueries({
    predicate: (q) => q.queryKey[0] !== "connection" && q.queryKey[0] !== "theme",
  });
}

/** Go 返回的错误（CallError）的说明；Go 已经写成给用户看的中文。 */
export function callErrorMessage(err: unknown): string {
  if (isCallError(err)) return err.message;
  return err instanceof Error ? err.message : String(err);
}

export function useSetServer() {
  return useMutation({
    mutationFn: (url: string) => Connection.setServer(url),
    onSuccess: store,
  });
}

export function useSignIn() {
  return useMutation({
    mutationFn: (v: { password: string; deviceName: string }) =>
      Connection.signIn(v.password, v.deviceName),
    onSuccess: store,
  });
}

export function useSignOut() {
  return useMutation({
    mutationFn: () => Connection.signOut(),
    onSuccess: (result) => {
      store(result.state);
      markSignedOut();
    },
  });
}
