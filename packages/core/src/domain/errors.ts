export type ErrorCode =
  | "validation_failed"
  | "not_found"
  | "version_conflict"
  | "idempotency_conflict"
  | "dependency_conflict"
  | "unauthorized"
  | "forbidden"
  | "internal";

export interface FieldIssue {
  field: string;
  message: string;
}

// 领域层统一错误：入口层（REST / MCP）只负责把它转换成各自的响应格式
export class DomainError extends Error {
  readonly code: ErrorCode;
  readonly retryable: boolean;
  readonly details: Record<string, unknown>;

  constructor(
    code: ErrorCode,
    message: string,
    details: Record<string, unknown> = {},
    retryable = false,
  ) {
    super(message);
    this.name = "DomainError";
    this.code = code;
    this.details = details;
    this.retryable = retryable;
  }
}

export function validationError(issues: FieldIssue[]): DomainError {
  const summary = issues.map((i) => `${i.field}: ${i.message}`).join("; ");
  return new DomainError("validation_failed", `输入无效：${summary}`, { issues });
}

export function notFound(entity: string, id: string): DomainError {
  return new DomainError("not_found", `${entity} ${id} 不存在或不可见`, { entity, id });
}

export const HTTP_STATUS: Record<ErrorCode, number> = {
  validation_failed: 400,
  unauthorized: 401,
  forbidden: 403,
  not_found: 404,
  version_conflict: 409,
  idempotency_conflict: 409,
  dependency_conflict: 409,
  internal: 500,
};
