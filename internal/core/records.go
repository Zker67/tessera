package core

import (
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"reflect"
	"sort"
	"strings"
	"time"

	"github.com/Zker67/tessera/internal/jscompat"
)

// WriteResult 是写操作的统一结果。字段顺序与 Node 版各处返回的对象一致：result、entity_type、id、
// version、record，然后按需出现 changed_fields、affected、vendor_action_performed、is_latest、current、
// note、replayed。
type WriteResult struct {
	Result     string           `json:"result"` // created | updated | unchanged | archived | restored | deleted
	EntityType string           `json:"entity_type"`
	ID         string           `json:"id"`
	Version    *int64           `json:"version"` // 删除后为 null
	Record     *jscompat.Object `json:"record"`  // 删除后为 null
	// ChangedFields 只在更新时出现（未变化时为空数组）
	ChangedFields *[]string `json:"changed_fields,omitempty"`
	// Affected 只在删除时出现：一并删除或解除的关联
	Affected *[]Dependency `json:"affected,omitempty"`
	// 以下三项只出现在续费记录（vendor_action_performed）和余额观测（is_latest、current）的结果里
	VendorActionPerformed *bool            `json:"vendor_action_performed,omitempty"`
	IsLatest              *bool            `json:"is_latest,omitempty"`
	Current               *ObservationView `json:"current,omitempty"`
	Note                  *string          `json:"note,omitempty"`
	// Replayed 为 true 表示同一 request_id 的重试：返回第一次的结果，没有再次写入
	Replayed *bool `json:"replayed,omitempty"`
}

func int64Ptr(n int64) *int64 { return &n }
func boolPtr(b bool) *bool    { return &b }

// ---------- 幂等、操作历史 ----------

// IdempotencyRetentionDays 是幂等记录保留天数。
const IdempotencyRetentionDays = 7

// stableStringify 与 Node 版相同：对象键按 localeCompare 排序，去掉 undefined，
// 字符串和数字按 JSON.stringify 的写法。用于幂等摘要和比较字段值是否变化。
func stableStringify(v any) string {
	var b strings.Builder
	writeStable(&b, v)
	return b.String()
}

func writeStable(b *strings.Builder, v any) {
	if jscompat.IsUndefined(v) {
		// JSON.stringify(undefined) 为 undefined，数组 join 时写成空串
		return
	}
	switch x := v.(type) {
	case []any:
		b.WriteByte('[')
		for i, e := range x {
			if i > 0 {
				b.WriteByte(',')
			}
			writeStable(b, e)
		}
		b.WriteByte(']')
	case []string:
		b.WriteByte('[')
		for i, e := range x {
			if i > 0 {
				b.WriteByte(',')
			}
			b.WriteString(jscompat.QuoteString(e))
		}
		b.WriteByte(']')
	case *jscompat.Object:
		if x == nil {
			b.WriteString("null")
			return
		}
		keys := x.Keys()
		sort.SliceStable(keys, func(i, j int) bool { return jscompat.LocaleCompare(keys[i], keys[j]) < 0 })
		b.WriteByte('{')
		first := true
		for _, k := range keys {
			val := x.Value(k)
			if jscompat.IsUndefined(val) {
				continue
			}
			if !first {
				b.WriteByte(',')
			}
			first = false
			b.WriteString(jscompat.QuoteString(k))
			b.WriteByte(':')
			writeStable(b, val)
		}
		b.WriteByte('}')
	default:
		out, err := jscompat.Marshal(x)
		if err != nil {
			b.WriteString("null")
			return
		}
		b.Write(out)
	}
}

// requestHash 是幂等摘要：sha256(stableStringify({ op, payload }))。
func requestHash(op string, payload any) string {
	sum := sha256.Sum256([]byte(stableStringify(jscompat.Obj("op", op, "payload", jscompat.Normalize(payload)))))
	return hex.EncodeToString(sum[:])
}

// withIdempotency 实现 MCP-008：相同授权身份 + 相同 request_id，内容相同返回原结果（replayed），
// 内容不同返回 idempotency_conflict。requestID 为空时直接执行。
func withIdempotency(c *Ctx, requestID, op string, payload any, fn func() (*WriteResult, error)) (*WriteResult, error) {
	if requestID == "" {
		return fn()
	}
	if jscompat.UTF16Len(requestID) > 200 {
		return nil, validation("request_id", "最长 200 个字符")
	}
	key := c.Actor.ID + ":" + requestID
	hash := requestHash(op, payload)
	return inTxValue(c, func() (*WriteResult, error) {
		existing, err := queryFirst[idempotencyRow](c, tblIdempotencyKeys,
			`WHERE "idempotency_keys"."key" = ?`, key)
		if err != nil {
			return nil, err
		}
		if existing != nil {
			if existing.RequestHash != hash {
				return nil, NewDomainError(CodeIdempotencyConflict,
					"request_id "+requestID+" 已用于另一份不同内容的请求；如果是新操作，请换一个 request_id",
					jscompat.Obj("request_id", requestID), false)
			}
			var res WriteResult
			if err := json.Unmarshal(existing.Response.Raw, &res); err != nil {
				return nil, fmt.Errorf("读取幂等结果失败: %w", err)
			}
			res.Replayed = boolPtr(true)
			return &res, nil
		}
		res, err := fn()
		if err != nil {
			return nil, err
		}
		response, err := jscompat.Marshal(res)
		if err != nil {
			return nil, err
		}
		if _, err := c.exec(`INSERT INTO "idempotency_keys" ("key", "request_hash", "response", "created_at") VALUES (?, ?, ?, ?)`,
			key, hash, string(response), c.nowString()); err != nil {
			return nil, err
		}
		return res, nil
	})
}

// PurgeIdempotencyKeys 删除超过保留期的幂等记录，返回删除条数。
func PurgeIdempotencyKeys(c *Ctx) (int64, error) {
	cutoff := FormatInstant(c.Now().Add(-time.Duration(24*IdempotencyRetentionDays) * time.Hour))
	res, err := c.exec(`DELETE FROM "idempotency_keys" WHERE "idempotency_keys"."created_at" < ?`, cutoff)
	if err != nil {
		return 0, err
	}
	return res.RowsAffected()
}

// writeAudit 记录一次写入：操作者、入口、时间、对象和变更内容。
func writeAudit(c *Ctx, action, entityType, entityID string, changes any) error {
	return writeAuditBy(c, c.Actor, action, entityType, entityID, changes)
}

// writeAuditBy 以指定操作者记录一次写入（例如系统在用户的请求里顺带完成的自动记账）。
func writeAuditBy(c *Ctx, actor Actor, action, entityType, entityID string, changes any) error {
	text, err := jsonTextOf(changes)
	if err != nil {
		return err
	}
	_, err = c.exec(`INSERT INTO "audit_log" ("id", "at", "actor", "channel", "action", "entity_type", "entity_id", "changes") VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
		NewID("aud"), c.nowString(), actor.Label, actor.Channel, action, entityType, entityID, text)
	return err
}

// ListAuditLog 列出操作历史（按时间倒序）。query 可含 entity_type、entity_id、limit（1–500，默认 100）。
func ListAuditLog(c *Ctx, query any) ([]AuditEntry, error) {
	q := asObject(query)
	// 与 Node 版相同：limit 是数字时夹在 1–500 之间原样绑定（非整数时 SQLite 报错），否则为 100
	limit := float64(100)
	if f, ok := q.Value("limit").(float64); ok {
		limit = clampFloat(f, 1, 500)
	}
	var conds []string
	var args []any
	if s, ok := q.Value("entity_type").(string); ok {
		conds = append(conds, `"audit_log"."entity_type" = ?`)
		args = append(args, s)
	}
	if s, ok := q.Value("entity_id").(string); ok {
		conds = append(conds, `"audit_log"."entity_id" = ?`)
		args = append(args, s)
	}
	rest := ""
	if len(conds) > 0 {
		rest = "WHERE (" + strings.Join(conds, " AND ") + ") "
	}
	rest += `ORDER BY "audit_log"."at" DESC LIMIT ?`
	args = append(args, limit)
	rows, err := queryRows[AuditEntry](c, tblAuditLog, rest, args...)
	if rows == nil && err == nil {
		rows = []AuditEntry{}
	}
	return rows, err
}

func clampFloat(f, lo, hi float64) float64 {
	if f < lo {
		return lo
	}
	if f > hi {
		return hi
	}
	return f
}

// ---------- 序列化 ----------

func newOf(t *tableInfo) reflect.Value { return reflect.New(t.typ) }

// serialize 复制记录并补上虚拟字段（服务的 tags）。
func serialize(c *Ctx, def *EntityDef, rows []*jscompat.Object) ([]*jscompat.Object, error) {
	copies := make([]*jscompat.Object, len(rows))
	for i, r := range rows {
		copies[i] = r.Clone()
	}
	if def.virtual != nil {
		if err := def.virtual.load(c, copies); err != nil {
			return nil, err
		}
	}
	return copies, nil
}

func serializeOne(c *Ctx, def *EntityDef, row *jscompat.Object) (*jscompat.Object, error) {
	out, err := serialize(c, def, []*jscompat.Object{row})
	if err != nil {
		return nil, err
	}
	return out[0], nil
}

// GetRecord 读取一条记录（含 version 和虚拟字段）。
func GetRecord(c *Ctx, typ, id string) (*jscompat.Object, error) {
	def, err := Entity(typ)
	if err != nil {
		return nil, err
	}
	row, err := loadRow(c, def, id)
	if err != nil {
		return nil, err
	}
	return serializeOne(c, def, row)
}

// parseEntity 校验新建或更新的输入；未知字段的提示用中文列出字段名。
func parseEntity(def *EntityDef, schema *zObject, input any) (*jscompat.Object, error) {
	input = jscompat.Normalize(input)
	if _, ok := input.(*jscompat.Object); !ok {
		return nil, validation("(root)", "应为对象")
	}
	out, issues := schema.parse(input)
	if len(issues) > 0 {
		fields := make([]FieldIssue, len(issues))
		for i, is := range issues {
			msg := is.message
			if is.code == "unrecognized_keys" {
				msg = def.Label + "没有这些字段：" + strings.Join(is.keys, ", ")
			}
			fields[i] = FieldIssue{Field: fieldOf(is), Message: msg}
		}
		return nil, ValidationError(fields)
	}
	return out, nil
}

// splitVirtual 把校验结果分成表字段和虚拟字段。
func splitVirtual(def *EntityDef, data *jscompat.Object) (*jscompat.Object, *jscompat.Object) {
	columns, virtual := jscompat.NewObject(), jscompat.NewObject()
	for _, k := range data.Keys() {
		v := data.Value(k)
		if jscompat.IsUndefined(v) {
			continue
		}
		if def.isVirtual(k) {
			virtual.Set(k, v)
		} else {
			columns.Set(k, v)
		}
	}
	return columns, virtual
}

func afterWrite(c *Ctx, def *EntityDef) error {
	if def.AffectsReminders {
		_, err := SyncReminderJobs(c)
		return err
	}
	return nil
}

// ---------- 通用写操作 ----------

// CreateOptions 是新建选项。RequestID 非空时按幂等处理。
type CreateOptions struct {
	RequestID string
}

// CreateRecord 新建一条记录，对应 createRecord。
func CreateRecord(c *Ctx, typ string, input any, opts CreateOptions) (*WriteResult, error) {
	def, err := Entity(typ)
	if err != nil {
		return nil, err
	}
	return withIdempotency(c, opts.RequestID, "create:"+typ, input, func() (*WriteResult, error) {
		return inTxValue(c, func() (*WriteResult, error) {
			data, err := parseEntity(def, def.create, input)
			if err != nil {
				return nil, err
			}
			if def.normalize != nil {
				def.normalize(c, data, nil)
			}
			columns, virtual := splitVirtual(def, data)
			if def.checkRefs != nil {
				if err := def.checkRefs(c, columns, nil); err != nil {
					return nil, err
				}
			}
			at := c.nowString()
			id := NewID(def.Prefix)
			row := columns.Clone()
			row.Set("id", id)
			row.Set("version", int64(1))
			row.Set("created_at", at)
			row.Set("updated_at", at)
			if err := insertRow(c, def.table, row); err != nil {
				return nil, err
			}
			if def.virtual != nil {
				if err := def.virtual.save(c, id, virtual); err != nil {
					return nil, err
				}
			}
			record, err := GetRecord(c, typ, id)
			if err != nil {
				return nil, err
			}
			if err := writeAudit(c, "create", typ, id, jscompat.Obj("after", record)); err != nil {
				return nil, err
			}
			// 自动记账可能推进了下次扣费日（版本加一），返回同步之后的记录
			if err := syncAfterWrite(c, typ, row); err != nil {
				return nil, err
			}
			if record, err = GetRecord(c, typ, id); err != nil {
				return nil, err
			}
			if err := afterWrite(c, def); err != nil {
				return nil, err
			}
			return &WriteResult{Result: "created", EntityType: typ, ID: id, Version: int64Ptr(rowVersion(record)), Record: record}, nil
		})
	})
}

// insertRow 插入一行；未提供的列使用表上的默认值（与 drizzle 写入默认值等价）。
func insertRow(c *Ctx, t *tableInfo, row *jscompat.Object) error {
	keys := row.Keys()
	names := make([]string, len(keys))
	marks := make([]string, len(keys))
	args := make([]any, len(keys))
	for i, k := range keys {
		col, ok := t.byName[k]
		if !ok {
			return fmt.Errorf("表 %s 没有列 %s", t.name, k)
		}
		v, err := bindValue(col, row.Value(k))
		if err != nil {
			return err
		}
		names[i], marks[i], args[i] = quoteIdent(k), "?", v
	}
	_, err := c.exec("INSERT INTO "+quoteIdent(t.name)+" ("+strings.Join(names, ", ")+") VALUES ("+strings.Join(marks, ", ")+")", args...)
	return err
}

// UpdateOptions 是更新选项。Version 是读取时拿到的版本（与当前版本不一致时拒绝写入，MCP-009）；
// 类型为 any，入口层原样传入请求里的值，由领域层校验（必须是正整数）。
type UpdateOptions struct {
	Version any
}

func requireVersion(v any) (float64, error) {
	f, ok := jscompat.Normalize(v).(float64)
	if !ok || !jscompat.IsInteger(f) || f < 1 {
		return 0, validation("version", "需要提供读取时的记录版本 version（正整数）")
	}
	return f, nil
}

func rowVersion(row *jscompat.Object) int64 {
	n, _ := toInt64(row.Value("version"))
	return n
}

// versionConflict 的提示与 Node 版相同；版本号按 JavaScript 数字的写法输出。
func versionConflict(c *Ctx, def *EntityDef, current *jscompat.Object, expected float64) error {
	ser, err := serializeOne(c, def, current)
	if err != nil {
		return err
	}
	cur := rowVersion(current)
	return NewDomainError(CodeVersionConflict,
		fmt.Sprintf("%s %s 已被其他操作修改（当前版本 %d，提交的版本 %s）。请重新读取后再修改",
			def.Label, stringOf(current.Value("id")), cur, jscompat.NumberToString(expected)),
		jscompat.Obj("current", ser, "current_version", cur), false)
}

func sameValue(a, b any) bool {
	if a == nil || jscompat.IsUndefined(a) {
		a = nil
	}
	if b == nil || jscompat.IsUndefined(b) {
		b = nil
	}
	return stableStringify(a) == stableStringify(b)
}

// UpdateRecord 部分更新：未提交的字段保持原值，显式 null 清空可空字段。对应 updateRecord。
func UpdateRecord(c *Ctx, typ, id string, patch any, opts UpdateOptions) (*WriteResult, error) {
	def, err := Entity(typ)
	if err != nil {
		return nil, err
	}
	expected, err := requireVersion(opts.Version)
	if err != nil {
		return nil, err
	}
	return inTxValue(c, func() (*WriteResult, error) {
		current, err := loadRow(c, def, id)
		if err != nil {
			return nil, err
		}
		if float64(rowVersion(current)) != expected {
			return nil, versionConflict(c, def, current, expected)
		}
		data, err := parseEntity(def, def.update, patch)
		if err != nil {
			return nil, err
		}
		if def.normalize != nil {
			def.normalize(c, data, current)
		}
		columns, virtual := splitVirtual(def, data)
		before, err := serializeOne(c, def, current)
		if err != nil {
			return nil, err
		}
		changed := []string{}
		for _, k := range columns.Keys() {
			if !sameValue(columns.Value(k), current.Value(k)) {
				changed = append(changed, k)
			}
		}
		for _, k := range virtual.Keys() {
			if !sameValue(sortedJS(virtual.Value(k)), before.Value(k)) {
				changed = append(changed, k)
			}
		}
		if len(changed) == 0 {
			empty := []string{}
			return &WriteResult{Result: "unchanged", EntityType: typ, ID: id, Version: int64Ptr(rowVersion(current)),
				Record: before, ChangedFields: &empty}, nil
		}
		merged := current.Clone()
		for _, k := range columns.Keys() {
			merged.Set(k, columns.Value(k))
		}
		if def.checkRefs != nil {
			if err := def.checkRefs(c, merged, current); err != nil {
				return nil, err
			}
		}
		version := rowVersion(current) + 1
		set := columns.Clone()
		set.Set("version", version)
		set.Set("updated_at", c.nowString())
		lock := int64(expected)
		n, err := updateRow(c, def.table, set, id, &lock)
		if err != nil {
			return nil, err
		}
		if n == 0 {
			reloaded, err := loadRow(c, def, id)
			if err != nil {
				return nil, err
			}
			return nil, versionConflict(c, def, reloaded, expected)
		}
		if def.virtual != nil {
			if err := def.virtual.save(c, id, virtual); err != nil {
				return nil, err
			}
		}
		record, err := GetRecord(c, typ, id)
		if err != nil {
			return nil, err
		}
		diff := jscompat.NewObject()
		for _, k := range changed {
			diff.Set(k, []any{nullish(before.Value(k)), nullish(record.Value(k))})
		}
		if err := writeAudit(c, "update", typ, id, diff); err != nil {
			return nil, err
		}
		// 自动记账可能推进了下次扣费日（版本加一），返回同步之后的记录
		if err := syncAfterWrite(c, typ, merged); err != nil {
			return nil, err
		}
		if record, err = GetRecord(c, typ, id); err != nil {
			return nil, err
		}
		version = rowVersion(record)
		if err := afterWrite(c, def); err != nil {
			return nil, err
		}
		return &WriteResult{Result: "updated", EntityType: typ, ID: id, Version: int64Ptr(version), Record: record, ChangedFields: &changed}, nil
	})
}

// nullish 把 undefined 转成 null（对应 ?? null）。
func nullish(v any) any {
	if jscompat.IsUndefined(v) {
		return nil
	}
	return v
}

// sortedJS 对字符串数组做 JavaScript 默认排序（按 UTF-16 代码单元）。
func sortedJS(v any) any {
	arr, ok := v.([]any)
	if !ok {
		return v
	}
	out := append([]any(nil), arr...)
	sort.SliceStable(out, func(i, j int) bool {
		return jscompat.CompareUTF16(fmt.Sprint(out[i]), fmt.Sprint(out[j])) < 0
	})
	return out
}

// updateRow 更新一行；expectedVersion 不为 nil 时加上 WHERE version = ?（乐观锁）。
func updateRow(c *Ctx, t *tableInfo, set *jscompat.Object, id string, expectedVersion *int64) (int64, error) {
	keys := set.Keys()
	parts := make([]string, len(keys))
	args := make([]any, 0, len(keys)+2)
	for i, k := range keys {
		col, ok := t.byName[k]
		if !ok {
			return 0, fmt.Errorf("表 %s 没有列 %s", t.name, k)
		}
		v, err := bindValue(col, set.Value(k))
		if err != nil {
			return 0, err
		}
		parts[i] = quoteIdent(k) + " = ?"
		args = append(args, v)
	}
	where := " WHERE " + quoteIdent(t.name) + "." + quoteIdent("id") + " = ?"
	args = append(args, id)
	if expectedVersion != nil {
		where = " WHERE (" + quoteIdent(t.name) + "." + quoteIdent("id") + " = ? AND " + quoteIdent(t.name) + "." + quoteIdent("version") + " = ?)"
		args = append(args, *expectedVersion)
	}
	res, err := c.exec("UPDATE "+quoteIdent(t.name)+" SET "+strings.Join(parts, ", ")+where, args...)
	if err != nil {
		return 0, err
	}
	return res.RowsAffected()
}

// DeleteOptions 是归档 / 恢复 / 删除选项。Mode 为空时，可归档的对象默认归档，其他默认删除；
// 与 Node 版相同，archive、restore 之外的取值都按删除处理。
type DeleteOptions struct {
	Version any
	Mode    string
}

// DeleteRecord 归档、恢复或硬删除，对应 deleteRecord。
func DeleteRecord(c *Ctx, typ, id string, opts DeleteOptions) (*WriteResult, error) {
	def, err := Entity(typ)
	if err != nil {
		return nil, err
	}
	expected, err := requireVersion(opts.Version)
	if err != nil {
		return nil, err
	}
	mode := opts.Mode
	if mode == "" {
		mode = "delete"
		if def.Archivable {
			mode = "archive"
		}
	}
	return inTxValue(c, func() (*WriteResult, error) {
		current, err := loadRow(c, def, id)
		if err != nil {
			return nil, err
		}
		if float64(rowVersion(current)) != expected {
			return nil, versionConflict(c, def, current, expected)
		}
		if mode == "archive" || mode == "restore" {
			return archiveRecord(c, def, current, mode)
		}
		blocking := []Dependency{}
		if def.blockingDependents != nil {
			if blocking, err = def.blockingDependents(c, id); err != nil {
				return nil, err
			}
		}
		if len(blocking) > 0 {
			hint := "请"
			if def.Archivable {
				hint = "可以改用归档（mode=archive），或"
			}
			return nil, NewDomainError(CodeDependencyConflict,
				fmt.Sprintf("%s %s 仍被其他记录引用，不能删除。%s先处理这些引用", def.Label, id, hint),
				jscompat.Obj("dependents", blocking), false)
		}
		affected := []Dependency{}
		if def.cascadeSummary != nil {
			all, err := def.cascadeSummary(c, id)
			if err != nil {
				return nil, err
			}
			for _, d := range all {
				if d.Count > 0 {
					affected = append(affected, d)
				}
			}
		}
		before, err := serializeOne(c, def, current)
		if err != nil {
			return nil, err
		}
		if _, err := c.exec("DELETE FROM "+quoteIdent(def.table.name)+" "+whereID(def.table), id); err != nil {
			return nil, err
		}
		if err := writeAudit(c, "delete", typ, id, jscompat.Obj("before", before, "affected", affected)); err != nil {
			return nil, err
		}
		if typ == "payments" {
			// 删掉的自动记账这一期不再补回；删掉手动记录后，这一期可能由自动记账补上
			if err := skipAutoPeriod(c, current); err != nil {
				return nil, err
			}
			if err := syncAfterWrite(c, typ, current); err != nil {
				return nil, err
			}
		}
		if err := afterWrite(c, def); err != nil {
			return nil, err
		}
		note := "已删除"
		if len(affected) > 0 {
			parts := make([]string, len(affected))
			for i, a := range affected {
				parts[i] = fmt.Sprintf("%s %d 条", a.EntityType, a.Count)
			}
			note = "已删除，并按规则处理了关联记录：" + strings.Join(parts, "，")
		}
		return &WriteResult{Result: "deleted", EntityType: typ, ID: id, Version: nil, Record: nil, Affected: &affected, Note: &note}, nil
	})
}

func archiveRecord(c *Ctx, def *EntityDef, current *jscompat.Object, mode string) (*WriteResult, error) {
	id := stringOf(current.Value("id"))
	if !def.Archivable {
		return nil, validation("mode", def.Label+"不支持归档，只能删除录错的记录（mode=delete）")
	}
	archived := mode == "archive"
	if jscompat.Truthy(current.Value("archived_at")) == archived {
		record, err := serializeOne(c, def, current)
		if err != nil {
			return nil, err
		}
		note := "记录没有归档"
		if archived {
			note = "记录已经是归档状态"
		}
		return &WriteResult{Result: "unchanged", EntityType: def.Type, ID: id, Version: int64Ptr(rowVersion(current)), Record: record, Note: &note}, nil
	}
	at := c.nowString()
	var archivedAt any
	if archived {
		archivedAt = at
	}
	set := jscompat.Obj("archived_at", archivedAt, "version", rowVersion(current)+1, "updated_at", at)
	if _, err := updateRow(c, def.table, set, id, nil); err != nil {
		return nil, err
	}
	if err := writeAudit(c, mode, def.Type, id, jscompat.Obj("archived_at", []any{nullish(current.Value("archived_at")), archivedAt})); err != nil {
		return nil, err
	}
	if !archived {
		// 恢复后接着自动记账（可能推进下次扣费日）
		if err := syncAfterWrite(c, def.Type, current); err != nil {
			return nil, err
		}
	}
	if err := afterWrite(c, def); err != nil {
		return nil, err
	}
	record, err := GetRecord(c, def.Type, id)
	if err != nil {
		return nil, err
	}
	result, note := "restored", "已恢复"
	if archived {
		result, note = "archived", "已归档：默认列表和提醒不再包含它，数据和历史都保留，可以恢复"
	}
	return &WriteResult{Result: result, EntityType: def.Type, ID: id, Version: int64Ptr(rowVersion(record)), Record: record, Note: &note}, nil
}

// ---------- 通用列表 ----------

// Page 是分页结果：{ items, total, has_more, next_cursor }。
type Page[T any] struct {
	Items      []T     `json:"items"`
	Total      int     `json:"total"`
	HasMore    bool    `json:"has_more"`
	NextCursor *string `json:"next_cursor"`
}

// MaxPageSize 是每页最多条数。
const MaxPageSize = 100

// clampLimit 校验 limit：未提供时取 fallback；必须是 ≥1 的整数，超过 100 按 100。
func clampLimit(limit any, fallback int) (int, error) {
	if limit == nil || jscompat.IsUndefined(limit) {
		return fallback, nil
	}
	f, ok := jscompat.Normalize(limit).(float64)
	if !ok || !jscompat.IsInteger(f) || f < 1 {
		return 0, validation("limit", fmt.Sprintf("应为 1–%d 的整数", MaxPageSize))
	}
	if f > MaxPageSize {
		return MaxPageSize, nil
	}
	return int(f), nil
}

// ListOptions 是通用列表选项。字段类型为 any 的，入口层原样传入请求里的值，由领域层校验。
type ListOptions struct {
	// Filters 是等值筛选（字段 → 值），只允许该类型声明的字段
	Filters         *jscompat.Object
	IncludeArchived any
	Cursor          any
	Limit           any
	// WithCounts 为真时，每条记录附带 usage_counts（只支持 UsageCountTypes 里的类型）
	WithCounts any
}

// ListRecords 按记录 ID（时间有序）做游标分页：数据不变时不漏项、不重复；
// 翻页期间新增的记录排在最后，会出现在后续页。对应 listRecords。
func ListRecords(c *Ctx, typ string, opts ListOptions) (*Page[*jscompat.Object], error) {
	def, err := Entity(typ)
	if err != nil {
		return nil, err
	}
	limit, err := clampLimit(opts.Limit, 50)
	if err != nil {
		return nil, err
	}
	withCounts := jscompat.Truthy(opts.WithCounts)
	if withCounts && usageCounters[def.Type] == nil {
		return nil, validation("with_counts", def.Label+"没有使用次数；支持："+strings.Join(UsageCountTypes, "、"))
	}
	t := def.table
	var conds []string
	var args []any
	for _, f := range opts.Filters.Keys() {
		if !def.hasFilter(f) {
			allowed := strings.Join(def.Filters, ", ")
			if allowed == "" {
				allowed = "无"
			}
			return nil, validation("filters."+f, def.Label+"可筛选字段："+allowed)
		}
		conds = append(conds, quoteIdent(t.name)+"."+quoteIdent(f)+" = ?")
		args = append(args, opts.Filters.Value(f))
	}
	if def.Archivable && !jscompat.Truthy(opts.IncludeArchived) {
		conds = append(conds, quoteIdent(t.name)+"."+quoteIdent("archived_at")+" IS NULL")
	}
	where := ""
	if len(conds) > 0 {
		where = "WHERE (" + strings.Join(conds, " AND ") + ")"
	}
	var total int
	if err := c.q().QueryRowContext(c.goctx, "SELECT count(*) FROM "+quoteIdent(t.name)+" "+where, args...).Scan(&total); err != nil {
		return nil, err
	}
	pageConds := append([]string(nil), conds...)
	pageArgs := append([]any(nil), args...)
	if jscompat.Truthy(opts.Cursor) {
		pageConds = append(pageConds, quoteIdent(t.name)+"."+quoteIdent("id")+" > ?")
		pageArgs = append(pageArgs, opts.Cursor)
	}
	rest := ""
	if len(pageConds) > 0 {
		rest = "WHERE (" + strings.Join(pageConds, " AND ") + ") "
	}
	rest += "ORDER BY " + quoteIdent(t.name) + "." + quoteIdent("id") + " ASC LIMIT ?"
	pageArgs = append(pageArgs, limit+1)
	rows, err := queryObjects(c, t, rest, pageArgs...)
	if err != nil {
		return nil, err
	}
	hasMore := len(rows) > limit
	if hasMore {
		rows = rows[:limit]
	}
	items, err := serialize(c, def, rows)
	if err != nil {
		return nil, err
	}
	if withCounts {
		if err := attachUsageCounts(c, def.Type, items); err != nil {
			return nil, err
		}
	}
	page := &Page[*jscompat.Object]{Items: items, Total: total, HasMore: hasMore}
	if hasMore {
		page.NextCursor = strPtr(stringOf(items[len(items)-1].Value("id")))
	}
	return page, nil
}

// asObject 把任意输入转换成对象（不是对象时返回空对象），用于宽松读取查询参数。
func asObject(v any) *jscompat.Object {
	if o, ok := jscompat.Normalize(v).(*jscompat.Object); ok {
		return o
	}
	return jscompat.NewObject()
}

func isNoRows(err error) bool { return errors.Is(err, sql.ErrNoRows) }

// ---------- 服务标签（虚拟字段） ----------

// serviceTagNames 查询服务的标签名，按 JavaScript 默认排序（UTF-16 码元顺序）。ids 为空时不查询。
func serviceTagNames(c *Ctx, ids []any) (map[string][]string, error) {
	byService := map[string][]string{}
	if len(ids) == 0 {
		return byService, nil
	}
	query := `SELECT "service_tags"."service_id", "tags"."name" FROM "service_tags" INNER JOIN "tags" ON "service_tags"."tag_id" = "tags"."id" WHERE "service_tags"."service_id" IN (` +
		placeholders(len(ids)) + `)`
	res, err := c.q().QueryContext(c.goctx, query, ids...)
	if err != nil {
		return nil, err
	}
	defer res.Close()
	for res.Next() {
		var sid, name string
		if err := res.Scan(&sid, &name); err != nil {
			return nil, err
		}
		byService[sid] = append(byService[sid], name)
	}
	if err := res.Err(); err != nil {
		return nil, err
	}
	for _, names := range byService {
		sort.SliceStable(names, func(i, j int) bool { return jscompat.CompareUTF16(names[i], names[j]) < 0 })
	}
	return byService, nil
}

func loadServiceTags(c *Ctx, rows []*jscompat.Object) error {
	if len(rows) == 0 {
		return nil
	}
	ids := make([]any, len(rows))
	for i, r := range rows {
		ids[i] = r.Value("id")
	}
	byService, err := serviceTagNames(c, ids)
	if err != nil {
		return err
	}
	for _, r := range rows {
		names := byService[stringOf(r.Value("id"))]
		list := make([]any, len(names))
		for i, n := range names {
			list[i] = n
		}
		r.Set("tags", list)
	}
	return nil
}

func saveServiceTags(c *Ctx, id string, data *jscompat.Object) error {
	raw, ok := data.Get("tags")
	if !ok {
		return nil
	}
	// 提交完整列表 = 替换；不存在的标签自动创建
	var names []string
	seen := map[string]bool{}
	for _, v := range raw.([]any) {
		n := jscompat.Trim(v.(string))
		if !seen[n] {
			seen[n] = true
			names = append(names, n)
		}
	}
	if _, err := c.exec(`DELETE FROM "service_tags" WHERE "service_tags"."service_id" = ?`, id); err != nil {
		return err
	}
	for _, name := range names {
		tag, err := queryFirst[Tag](c, tblTags, `WHERE "tags"."name" = ?`, name)
		if err != nil {
			return err
		}
		tagID := ""
		if tag != nil {
			tagID = tag.ID
		} else {
			at := c.nowString()
			tagID = NewID("tag")
			if _, err := c.exec(`INSERT INTO "tags" ("id", "version", "created_at", "updated_at", "name") VALUES (?, ?, ?, ?, ?)`,
				tagID, 1, at, at, name); err != nil {
				return err
			}
		}
		if _, err := c.exec(`INSERT INTO "service_tags" ("service_id", "tag_id") VALUES (?, ?)`, id, tagID); err != nil {
			return err
		}
	}
	return nil
}

// sortStable 是稳定排序（与 JavaScript 的 Array#sort 一样稳定）。
func sortStable[T any](s []T, less func(a, b *T) bool) {
	sort.SliceStable(s, func(i, j int) bool { return less(&s[i], &s[j]) })
}

func placeholders(n int) string {
	if n <= 0 {
		return ""
	}
	return strings.Repeat("?, ", n-1) + "?"
}
