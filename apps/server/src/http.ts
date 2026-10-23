import type { ErrorRequestHandler, NextFunction, Request, RequestHandler, Response } from "express";
import { DomainError, HTTP_STATUS } from "@tessera/core";

export interface ErrorBody {
  error: {
    code: string;
    message: string;
    retryable: boolean;
    details: Record<string, unknown>;
  };
}

export function errorBody(err: unknown): { status: number; body: ErrorBody } {
  if (err instanceof DomainError) {
    return {
      status: HTTP_STATUS[err.code],
      body: {
        error: {
          code: err.code,
          message: err.message,
          retryable: err.retryable,
          details: err.details,
        },
      },
    };
  }
  if (
    err &&
    typeof err === "object" &&
    "type" in err &&
    (err as { type: string }).type === "entity.parse.failed"
  ) {
    return {
      status: 400,
      body: {
        error: {
          code: "validation_failed",
          message: "请求体不是有效的 JSON",
          retryable: false,
          details: {},
        },
      },
    };
  }
  console.error(err);
  return {
    status: 500,
    body: {
      error: {
        code: "internal",
        message: "服务器内部错误，可以稍后重试",
        retryable: true,
        details: {},
      },
    },
  };
}

export const errorHandler: ErrorRequestHandler = (err, _req, res, _next) => {
  const { status, body } = errorBody(err);
  res.status(status).json(body);
};

// 同步处理函数的包装：领域层抛出的错误交给统一错误处理
export function handle(fn: (req: Request, res: Response) => unknown): RequestHandler {
  return (req: Request, res: Response, next: NextFunction) => {
    try {
      const result = fn(req, res);
      if (result instanceof Promise) result.catch(next);
    } catch (err) {
      next(err);
    }
  };
}

// 查询字符串转换：布尔与数字按字段声明转换，其余保持字符串
export function parseQuery(
  query: Request["query"],
  types: Record<string, "string" | "boolean" | "number"> = {},
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, raw] of Object.entries(query)) {
    if (typeof raw !== "string" || raw === "") continue;
    const type = types[key] ?? "string";
    if (type === "boolean") out[key] = raw === "true" ? true : raw === "false" ? false : raw;
    else if (type === "number") out[key] = Number.isNaN(Number(raw)) ? raw : Number(raw);
    else out[key] = raw;
  }
  return out;
}

export function readCookie(req: Request, name: string): string | undefined {
  const header = req.headers.cookie;
  if (!header) return undefined;
  for (const part of header.split(";")) {
    const [k, ...v] = part.trim().split("=");
    if (k === name) return decodeURIComponent(v.join("="));
  }
  return undefined;
}
