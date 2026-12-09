package server

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"time"

	"github.com/Zker67/tessera/internal/core"
)

// 自动汇率（SV7）：从 open.er-api.com 格式的接口拉取以 USD 为基准的汇率，写入 exchange_rates。
// 网络请求在核心锁外进行，拿到数据后再持锁写库；拉取失败只记录原因，不动已有汇率。

// ratesTimeout 是一次拉取的超时时间。
const ratesTimeout = 10 * time.Second

// ratesCheckPeriod 是检查是否该拉取的间隔：真正的拉取间隔由 TESSERA_RATES_INTERVAL_HOURS 决定。
const ratesCheckPeriod = 30 * time.Minute

// erAPIResponse 是 open.er-api.com /v6/latest/USD 的响应（只取用到的字段）。
type erAPIResponse struct {
	Result             string                 `json:"result"`
	BaseCode           string                 `json:"base_code"`
	TimeLastUpdateUnix int64                  `json:"time_last_update_unix"`
	Rates              map[string]json.Number `json:"rates"`
	ErrorType          string                 `json:"error-type"`
}

// fetchRates 拉取并解析汇率；汇率日期取上游的 time_last_update_unix（按 UTC 取日期），不用拉取时间冒充。
func fetchRates(ctx context.Context, client *http.Client, url string) (core.FetchedRates, error) {
	ctx, cancel := context.WithTimeout(ctx, ratesTimeout)
	defer cancel()
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, url, nil)
	if err != nil {
		return core.FetchedRates{}, fmt.Errorf("汇率接口地址无效：%s", url)
	}
	req.Header.Set("Accept", "application/json")
	res, err := client.Do(req)
	if err != nil {
		if errors.Is(err, context.DeadlineExceeded) {
			return core.FetchedRates{}, errors.New("汇率接口超时")
		}
		return core.FetchedRates{}, errors.New("无法连接汇率接口")
	}
	defer res.Body.Close()
	if res.StatusCode < 200 || res.StatusCode > 299 {
		return core.FetchedRates{}, fmt.Errorf("汇率接口返回 HTTP %d", res.StatusCode)
	}
	body, err := io.ReadAll(io.LimitReader(res.Body, 1<<20))
	if err != nil {
		return core.FetchedRates{}, errors.New("读取汇率接口响应失败")
	}
	var data erAPIResponse
	dec := json.NewDecoder(bytes.NewReader(body))
	dec.UseNumber()
	if err := dec.Decode(&data); err != nil {
		return core.FetchedRates{}, errors.New("汇率接口返回的不是有效 JSON")
	}
	if data.Result != "success" {
		reason := data.ErrorType
		if reason == "" {
			reason = data.Result
		}
		return core.FetchedRates{}, fmt.Errorf("汇率接口返回失败：%s", reason)
	}
	if data.BaseCode != core.AutoRatesBase || data.TimeLastUpdateUnix <= 0 || len(data.Rates) == 0 {
		return core.FetchedRates{}, errors.New("汇率接口返回的数据不完整（基准币种、更新时间或汇率缺失）")
	}
	rates := make(map[string]string, len(data.Rates))
	for code, v := range data.Rates {
		rates[code] = v.String()
	}
	asOf := time.Unix(data.TimeLastUpdateUnix, 0).UTC().Format("2006-01-02")
	return core.FetchedRates{Base: data.BaseCode, AsOf: asOf, Source: core.AutoRatesSource, Rates: rates}, nil
}

// RefreshRates 立即拉取一次汇率并写库；失败时记录原因并返回错误。
func (s *Server) RefreshRates(ctx context.Context) (*core.RatesUpsertResult, error) {
	client := s.ratesClient
	if client == nil {
		client = http.DefaultClient
	}
	fetched, fetchErr := fetchRates(ctx, client, s.cfg.RatesURL)
	c := core.NewCtx(s.db, core.System, core.WithContext(ctx))
	var result *core.RatesUpsertResult
	err := s.locked(func() error {
		if fetchErr != nil {
			return core.RecordRatesSyncFailure(c, fetchErr.Error())
		}
		var err error
		result, err = core.UpsertFetchedRates(c, fetched)
		if err != nil {
			return core.RecordRatesSyncFailure(c, err.Error())
		}
		return nil
	})
	if err != nil {
		return nil, err
	}
	if fetchErr != nil {
		return nil, fetchErr
	}
	if result == nil {
		return nil, errors.New("汇率写入失败")
	}
	return result, nil
}

// syncRatesIfDue 到了拉取间隔才拉取（自动汇率关闭时什么都不做）。
func (s *Server) syncRatesIfDue(ctx context.Context) {
	if !s.cfg.RatesAutoSync {
		return
	}
	c := core.NewCtx(s.db, core.System, core.WithContext(ctx))
	var due bool
	if err := s.locked(func() error {
		var err error
		due, err = core.RatesSyncDue(c, s.cfg.RatesInterval)
		return err
	}); err != nil || !due {
		return
	}
	if res, err := s.RefreshRates(ctx); err != nil {
		if ctx.Err() == nil {
			s.logger.Printf("自动拉取汇率失败: %v", err)
		}
	} else {
		s.logger.Printf("已更新汇率：%d 个币种，汇率日期 %s", res.Updated, res.AsOf)
	}
}

// startRatesLoop 启动后检查一次，之后每 30 分钟检查是否到了拉取间隔。
func (s *Server) startRatesLoop(ctx context.Context, done chan<- struct{}) {
	go func() {
		defer close(done)
		if !s.cfg.RatesAutoSync {
			return
		}
		s.syncRatesIfDue(ctx)
		ticker := time.NewTicker(ratesCheckPeriod)
		defer ticker.Stop()
		for {
			select {
			case <-ctx.Done():
				return
			case <-ticker.C:
				s.syncRatesIfDue(ctx)
			}
		}
	}()
}
