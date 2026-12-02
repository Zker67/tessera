package core

import (
	"errors"
	"fmt"
	"strings"

	"github.com/Zker67/tessera/internal/jscompat"
)

// ErrorCode 是领域错误码，入口层按 HTTPStatus 转成 HTTP 状态或 MCP 错误。
type ErrorCode string

// 领域错误码，与 docs/api.md、docs/mcp.md 一致。
const (
	CodeValidationFailed    ErrorCode = "validation_failed"
	CodeNotFound            ErrorCode = "not_found"
	CodeVersionConflict     ErrorCode = "version_conflict"
	CodeIdempotencyConflict ErrorCode = "idempotency_conflict"
	CodeDependencyConflict  ErrorCode = "dependency_conflict"
	CodeUnauthorized        ErrorCode = "unauthorized"
	CodeForbidden           ErrorCode = "forbidden"
	CodeInternal            ErrorCode = "internal"
)

// HTTPStatus 是错误码对应的 HTTP 状态。
var HTTPStatus = map[ErrorCode]int{
	CodeValidationFailed:    400,
	CodeUnauthorized:        401,
	CodeForbidden:           403,
	CodeNotFound:            404,
	CodeVersionConflict:     409,
	CodeIdempotencyConflict: 409,
	CodeDependencyConflict:  409,
	CodeInternal:            500,
}

// FieldIssue 是字段级校验问题，对应 details.issues 里的一项。
type FieldIssue struct {
	Field   string `json:"field"`
	Message string `json:"message"`
}

// DomainError 是领域层统一错误：入口层（REST / MCP）只负责把它转换成各自的响应格式。
type DomainError struct {
	Code      ErrorCode
	Message   string
	Retryable bool
	// Details 是有序的 JSON 对象，例如 {issues}、{current, current_version}、{dependents}
	Details *jscompat.Object
}

func (e *DomainError) Error() string { return e.Message }

// NewDomainError 创建领域错误；details 为 nil 时输出空对象。
func NewDomainError(code ErrorCode, message string, details *jscompat.Object, retryable bool) *DomainError {
	if details == nil {
		details = jscompat.NewObject()
	}
	return &DomainError{Code: code, Message: message, Retryable: retryable, Details: details}
}

// ValidationError 汇总字段问题："输入无效：field: message; field: message"。
func ValidationError(issues []FieldIssue) *DomainError {
	parts := make([]string, len(issues))
	for i, is := range issues {
		parts[i] = is.Field + ": " + is.Message
	}
	return NewDomainError(CodeValidationFailed, "输入无效："+strings.Join(parts, "; "),
		jscompat.Obj("issues", issues), false)
}

// NotFound 是对象不存在的错误。
func NotFound(entity, id string) *DomainError {
	return NewDomainError(CodeNotFound, fmt.Sprintf("%s %s 不存在或不可见", entity, id),
		jscompat.Obj("entity", entity, "id", id), false)
}

// AsDomainError 取出错误链里的 DomainError。
func AsDomainError(err error) (*DomainError, bool) {
	var de *DomainError
	if errors.As(err, &de) {
		return de, true
	}
	return nil, false
}

// Issues 返回 details.issues（没有时为 nil）。
func (e *DomainError) Issues() []FieldIssue {
	v, ok := e.Details.Get("issues")
	if !ok {
		return nil
	}
	issues, _ := v.([]FieldIssue)
	return issues
}

// ErrorPayload 是错误响应里 error 字段的结构。
type ErrorPayload struct {
	Code      ErrorCode        `json:"code"`
	Message   string           `json:"message"`
	Retryable bool             `json:"retryable"`
	Details   *jscompat.Object `json:"details"`
}

// ErrorBody 是 REST 和 MCP 共用的错误响应：{ "error": { code, message, retryable, details } }。
type ErrorBody struct {
	Error ErrorPayload `json:"error"`
}

// ErrorBodyOf 把任意错误转换成 HTTP 状态和错误响应：领域错误按错误码，
// 其他错误一律是 500 internal（可重试），不暴露内部信息。对应 Node 版 http.ts 的 errorBody。
func ErrorBodyOf(err error) (int, ErrorBody) {
	if de, ok := AsDomainError(err); ok {
		return HTTPStatus[de.Code], ErrorBody{Error: ErrorPayload{
			Code: de.Code, Message: de.Message, Retryable: de.Retryable, Details: de.Details,
		}}
	}
	return 500, ErrorBody{Error: ErrorPayload{
		Code: CodeInternal, Message: "服务器内部错误，可以稍后重试", Retryable: true, Details: jscompat.NewObject(),
	}}
}
