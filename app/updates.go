package main

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log"
	"net"
	"net/http"
	"os"
	"path"
	"path/filepath"
	"regexp"
	"runtime"
	"slices"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/egoist/mygo"
	"github.com/egoist/mygo/netproxy"
)

// 自动更新（Windows；照 vibe-atlas 的 updates.go）：从 GitHub Releases（Zker67/tessera）读签名过的
// 更新包，校验 mygo.config.ts 里公钥的签名后替换程序并重启。Android 不走这里：新版本用同一把密钥签名后
// 直接覆盖安装（mygo.Updater 在手机上不可用，Enabled 为 false）。
// 发布步骤见 docs/operations.md「发布新版本」。

// UpdateChanged 在检查、下载、安装的每一步广播给页面。
var UpdateChanged = mygo.NewEvent[UpdateState]("updateChanged")

// UpdatePhase 是更新进行到哪一步。
type UpdatePhase string

// 各个阶段。
const (
	UpdateIdle        UpdatePhase = "idle"        // 已是最新，或还没检查
	UpdateChecking    UpdatePhase = "checking"    // 正在问 GitHub 有没有新版本
	UpdateAvailable   UpdatePhase = "available"   // 有新版本
	UpdateDownloading UpdatePhase = "downloading" // 正在下载并安装
	UpdateRestarting  UpdatePhase = "restarting"  // 装好了，马上重启
	UpdateFailed      UpdatePhase = "failed"      // 安装失败
)

// UpdateState 是页面显示的更新状态。
type UpdateState struct {
	// Version 是正在运行的版本。
	Version string `json:"version"`
	// Enabled 表示这一份程序能自己更新：带签名打包、程序所在文件夹能写入。开发版本和手机上为 false。
	Enabled bool        `json:"enabled"`
	Phase   UpdatePhase `json:"phase"`
	// Available 是找到的新版本，没有时为 ""。
	Available string `json:"available"`
	// Progress 是下载进度，0 到 1。
	Progress float64 `json:"progress"`
	// Error 是安装失败的原因（failed 阶段）。
	Error string `json:"error"`
}

// UpdateCheck 是程序什么时候自己检查新版本。
type UpdateCheck string

// 三种检查方式。
const (
	UpdateCheckOff      UpdateCheck = "off"      // 不自动检查
	UpdateCheckLaunch   UpdateCheck = "launch"   // 启动时检查（默认）
	UpdateCheckInterval UpdateCheck = "interval" // 定时检查：启动时，之后每隔 UpdateInterval 小时
)

// 可选的检查间隔（小时）和默认值。
var updateIntervals = []int{1, 6, 24}

const defaultUpdateInterval = 24

// UpdateSchedule 是自动检查的设置。
type UpdateSchedule struct {
	Check UpdateCheck `json:"check"`
	// Hours 是定时检查的间隔：1、6 或 24。
	Hours int `json:"hours"`
}

// 启动后等一会儿再检查，不和启动抢资源；单次检查的超时。
const (
	updateCheckDelay   = 3 * time.Second
	updateCheckTimeout = 30 * time.Second
)

// 检查和下载失败时，间隔越来越长地重试：GitHub 前面的代理偶尔回 504，或出口地址的 API 额度被别人用完。
var updateRetryWaits = []time.Duration{time.Second, 2 * time.Second, 4 * time.Second, 8 * time.Second}

var errUpdatesDisabled = errors.New("这个版本不能自动更新：开发版本、手机版，或者程序所在的文件夹不能写入。可以到 GitHub 下载安装包")

// updateRepo 是放更新包的仓库，与 mygo.config.ts 的 updates.github 一致。
const updateRepo = "Zker67/tessera"

// ReleasesURL 是 GitHub 发布页：每个版本的安装包都在这里。
const ReleasesURL = "https://github.com/" + updateRepo + "/releases"

// useUpdateSource 设置更新从哪里读：默认是 GitHub 最新的 Release（githubFeed）；
// 环境变量 TESSERA_UPDATE_DIR 指向一个文件夹时从这个文件夹读（测试打包结果用，就是 mygo build 写出的
// 文件夹，里面有清单和更新包）。两种情况都用程序内置的公钥校验签名。
func useUpdateSource() {
	if dir := os.Getenv("TESSERA_UPDATE_DIR"); dir != "" {
		mygo.Updater.SetSource(dirSource(dir))
		return
	}
	mygo.Updater.SetSource(githubFeed{
		site: "https://github.com/" + updateRepo,
		api:  "https://api.github.com/repos/" + updateRepo,
	})
}

// githubFeed 按 MyGo 的方式读仓库 Release 里的更新，改了两处：取最新版本的清单时带一个没用过的查询参数
// （GitHub 先回一个跳转到具体版本的地址，路上的缓存会把这个跳转留一阵，新版本发布后一两分钟里还看到旧的）；
// github.com 拿不到的文件（例如代理转发下载时超时回 504）改走 GitHub API，取的是同一批文件。
// 已发布版本的文件不会变。
type githubFeed struct {
	site string // https://github.com/<repo>
	api  string // https://api.github.com/repos/<repo>
}

func (f githubFeed) Manifest(ctx context.Context, prereleases bool) (io.ReadCloser, error) {
	name := "update-" + runtime.GOOS + "-" + runtime.GOARCH + ".json"
	rc, err := updateGet(ctx, connections(siteWait), f.site+"/releases/latest/download/"+name+"?t="+fresh(), "")
	if err == nil {
		return rc, nil
	}
	rc, apiErr := f.fromAPI(ctx, "latest", name)
	if apiErr == nil {
		log.Println("更新清单改走 GitHub API 取得：", err)
		return rc, nil
	}
	return nil, errors.Join(err, apiErr)
}

func (f githubFeed) Open(ctx context.Context, url string) (io.ReadCloser, error) {
	rc, err := updateGet(ctx, connections(siteWait), url, "")
	if err == nil {
		return rc, nil
	}
	// https://github.com/<repo>/releases/download/<tag>/<name>
	tag, name, ok := strings.Cut(strings.TrimPrefix(url, f.site+"/releases/download/"), "/")
	if !ok || !strings.HasPrefix(url, f.site+"/releases/download/") || strings.Contains(name, "/") {
		return nil, err
	}
	rc, apiErr := f.fromAPI(ctx, "tags/"+tag, name)
	if apiErr == nil {
		log.Println("更新包改走 GitHub API 取得：", err)
		return rc, nil
	}
	return nil, errors.Join(err, apiErr)
}

// fromAPI 经 GitHub API 下载某个 Release（"latest" 或 "tags/<tag>"）里名为 name 的文件，用单独的连接：
// 代理可能让每条连接走不同的出口地址，额度用完的那个地址在这条连接上一直如此。
func (f githubFeed) fromAPI(ctx context.Context, release, name string) (io.ReadCloser, error) {
	rt := connections(0)
	rc, err := updateGet(ctx, rt, f.api+"/releases/"+release+"?t="+fresh(), "application/vnd.github+json")
	if err != nil {
		return nil, err
	}
	var r struct {
		Assets []struct {
			Name string `json:"name"`
			URL  string `json:"url"`
		} `json:"assets"`
	}
	err = json.NewDecoder(io.LimitReader(rc, 4<<20)).Decode(&r)
	rc.Close()
	if err != nil {
		return nil, fmt.Errorf("the release %s: %w", release, err)
	}
	for _, a := range r.Assets {
		if a.Name == name {
			return updateGet(ctx, rt, a.URL, "application/octet-stream")
		}
	}
	return nil, fmt.Errorf("the release %s has no %s", release, name)
}

// siteWait 是 github.com 最多等多久开始回应，超过就改问 API：转发下载超时的代理大约 12 秒后才回 504。
var siteWait = 6 * time.Second // 测试里改短

// fresh 返回一个缓存没见过的查询参数值。
func fresh() string {
	return strconv.FormatInt(time.Now().UnixNano(), 36)
}

// updateTransport 是更新请求用的传输：和 MyGo 自己的一样，走系统设置或 HTTPS_PROXY 的代理。测试里替换。
var updateTransport = func() http.RoundTripper { return netproxy.Transport() }

// connections 返回 updateTransport 的一份独立连接；wait 不为 0 时，回应在 wait 内没开始就放弃（正文可以更久）。
func connections(wait time.Duration) http.RoundTripper {
	rt := updateTransport()
	if t, ok := rt.(*http.Transport); ok {
		t = t.Clone()
		t.ResponseHeaderTimeout = wait
		rt = t
	}
	return rt
}

// updateGet 经 rt 用 HTTPS 取一个更新文件，accept 不为空时带上 Accept。
// 错误的写法和 MyGo 的一样（"GET <url>: 504 Gateway Time-out"），statusOf 据此读出状态码。
func updateGet(ctx context.Context, rt http.RoundTripper, rawURL, accept string) (io.ReadCloser, error) {
	if !strings.HasPrefix(rawURL, "https://") {
		return nil, fmt.Errorf("refusing to download %s: updates need HTTPS", rawURL)
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, rawURL, nil)
	if err != nil {
		return nil, err
	}
	// 只能是 ASCII：GitHub 放发布文件的地方拒绝其他 User-Agent。
	req.Header.Set("User-Agent", "mygo-updater")
	req.Header.Set("Cache-Control", "no-cache")
	if accept != "" {
		req.Header.Set("Accept", accept)
	}
	resp, err := (&http.Client{Transport: rt}).Do(req)
	if err != nil {
		return nil, err
	}
	if resp.StatusCode != http.StatusOK {
		resp.Body.Close()
		return nil, fmt.Errorf("GET %s: %s", rawURL, resp.Status)
	}
	return resp.Body, nil
}

// dirSource 从一个文件夹提供更新：当前平台的清单，以及清单里列的文件（按网址最后一段找）。
type dirSource string

func (d dirSource) Manifest(ctx context.Context, prereleases bool) (io.ReadCloser, error) {
	return os.Open(filepath.Join(string(d), "update-"+runtime.GOOS+"-"+runtime.GOARCH+".json"))
}

func (d dirSource) Open(ctx context.Context, url string) (io.ReadCloser, error) {
	name := path.Base(url)
	if name == "." || name == "/" || name == ".." {
		return nil, fmt.Errorf("not a file of the update: %s", url)
	}
	return os.Open(filepath.Join(string(d), name))
}

// Updates 是页面能调用的更新功能：看状态、检查、安装、改自动检查的设置。
type Updates struct {
	prefs *prefsFile

	mu     sync.Mutex // 保护下面的字段；调用 MyGo 时不持有
	state  UpdateState
	found  *mygo.Update
	checkM sync.Mutex // 同一时间只检查一次
	// wake 通知 watch：自动检查的设置变了。
	wake chan struct{}
}

// newUpdates 在程序启动时准备更新状态。
func newUpdates(prefs *prefsFile) *Updates {
	useUpdateSource()
	return &Updates{
		prefs: prefs,
		state: UpdateState{Version: mygo.App.Version(), Enabled: mygo.Updater.Enabled(), Phase: UpdateIdle},
		wake:  make(chan struct{}, 1),
	}
}

func (u *Updates) current() UpdateState {
	u.mu.Lock()
	defer u.mu.Unlock()
	return u.state
}

// set 修改更新状态并通知页面；返回是否有改动。
func (u *Updates) set(change func(*UpdateState) bool) bool {
	u.mu.Lock()
	changed := change(&u.state)
	s := u.state
	u.mu.Unlock()
	if changed {
		_ = UpdateChanged.Broadcast(s)
	}
	return changed
}

// busy 表示这个阶段检查时不去动它。
func (p UpdatePhase) busy() bool {
	return p == UpdateDownloading || p == UpdateRestarting
}

var errInstalling = errors.New("正在更新")

var errNoUpdate = errors.New("还没有找到新版本，先检查更新")

// schedule 是保存的自动检查设置；没保存过或不认识的值按默认（启动时检查、24 小时）。
func (u *Updates) schedule() UpdateSchedule {
	p := u.prefs.get()
	s := UpdateSchedule{Check: UpdateCheckLaunch, Hours: defaultUpdateInterval}
	switch p.UpdateCheck {
	case UpdateCheckOff, UpdateCheckInterval:
		s.Check = p.UpdateCheck
	}
	if slices.Contains(updateIntervals, p.UpdateInterval) {
		s.Hours = p.UpdateInterval
	}
	return s
}

// watch 按用户的选择自动检查：启动后不久检查一次，定时检查时之后每隔几小时一次，或者从不。
// 设置改了马上按新的来；改成定时检查时，距上次检查已满一个间隔就立刻检查。
func (u *Updates) watch() {
	if !u.current().Enabled {
		return
	}
	time.Sleep(updateCheckDelay)
	var last time.Time
	launched := false
	for {
		s := u.schedule()
		every := time.Duration(s.Hours) * time.Hour
		due := false
		switch s.Check {
		case UpdateCheckLaunch:
			due = !launched
		case UpdateCheckInterval:
			due = !launched || time.Since(last) >= every
		}
		launched = true
		if due {
			last = time.Now()
			if err := u.check(context.Background()); err != nil {
				log.Println("检查更新：", err)
			}
		}
		var next <-chan time.Time
		if s.Check == UpdateCheckInterval {
			next = time.After(time.Until(last.Add(every)))
		}
		select {
		case <-next:
		case <-u.wake:
		}
	}
}

// retry 反复执行 try，直到成功、遇到重试也没用的错误，或者已经试了 len(updateRetryWaits)+1 次。
func retry(ctx context.Context, try func() error) error {
	err := try()
	for _, wait := range updateRetryWaits {
		if err == nil || !transient(err) {
			return err
		}
		log.Println("重试：", err)
		select {
		case <-ctx.Done():
			return err
		case <-time.After(wait):
		}
		err = try()
	}
	return err
}

// httpStatus 从 MyGo 更新器的错误里找出失败请求的状态码（"GET <url>: 504 Gateway Time-out"）。
var httpStatus = regexp.MustCompile(`GET \S+: (\d{3}) `)

func statusOf(err error) int {
	if m := httpStatus.FindStringSubmatch(err.Error()); m != nil {
		n, _ := strconv.Atoi(m[1])
		return n
	}
	return 0
}

// transient 表示重试可能就好了：网络问题，或者服务器、代理忙。
func transient(err error) bool {
	var ne net.Error
	if errors.As(err, &ne) || errors.Is(err, io.ErrUnexpectedEOF) || errors.Is(err, context.DeadlineExceeded) {
		return true
	}
	n := statusOf(err)
	return n == 429 || n >= 500
}

// updateProblem 用一句话说明为什么没取到更新。
func updateProblem(err error) string {
	var ne net.Error
	switch n := statusOf(err); {
	case n == 404:
		return "GitHub 上找不到更新文件，稍后再试"
	case n == 403 || n == 429:
		return fmt.Sprintf("GitHub 限制了访问频率（%d），过一会儿再试", n)
	case n >= 500:
		return fmt.Sprintf("GitHub 暂时没有响应（%d），稍后再试；开着代理时，确认代理能访问 GitHub", n)
	case n != 0:
		return fmt.Sprintf("GitHub 拒绝了请求（%d），稍后再试", n)
	case errors.Is(err, context.DeadlineExceeded) || (errors.As(err, &ne) && ne.Timeout()):
		return "连接 GitHub 超时，检查网络后再试；开着代理时，确认代理能访问 GitHub"
	case errors.As(err, &ne):
		return "连不上 GitHub，检查网络后再试；开着代理时，确认代理能访问 GitHub"
	}
	return "更新文件不对（内容或签名没有通过校验），或者写不进程序所在的文件夹"
}

// check 问有没有新版本；正在下载时不打扰它。
func (u *Updates) check(ctx context.Context) error {
	if !u.current().Enabled {
		return errUpdatesDisabled
	}
	u.checkM.Lock()
	defer u.checkM.Unlock()

	var prev UpdatePhase
	if !u.set(func(s *UpdateState) bool {
		if s.Phase.busy() {
			return false
		}
		prev, s.Phase = s.Phase, UpdateChecking
		return true
	}) {
		return nil
	}
	var up *mygo.Update
	err := retry(ctx, func() error {
		ctx, cancel := context.WithTimeout(ctx, updateCheckTimeout)
		defer cancel()
		var err error
		up, err = mygo.Updater.Check(ctx)
		return err
	})
	u.set(func(s *UpdateState) bool {
		if s.Phase != UpdateChecking {
			return false
		}
		switch {
		case err != nil:
			s.Phase = prev
		case up == nil:
			s.Phase, s.Available, s.Error = UpdateIdle, "", ""
			u.found = nil
		default:
			s.Phase, s.Available, s.Progress, s.Error = UpdateAvailable, up.Version, 0, ""
			u.found = up
		}
		return true
	})
	return err
}

// install 下载找到的新版本替换当前程序，并把进度告诉页面。正在运行的程序不受影响，重启后就是新版本。
func (u *Updates) install(ctx context.Context) error {
	var up *mygo.Update
	busy := false
	u.set(func(s *UpdateState) bool {
		up, busy = u.found, s.Phase.busy() || s.Phase == UpdateChecking
		if up == nil || busy {
			return false
		}
		s.Phase, s.Progress, s.Error = UpdateDownloading, 0, ""
		return true
	})
	if up == nil {
		return errNoUpdate
	}
	if busy {
		return errInstalling
	}
	var last time.Time
	err := retry(ctx, func() error {
		return up.Install(ctx, func(downloaded, total int64) {
			if total <= 0 || (time.Since(last) < 100*time.Millisecond && downloaded < total) {
				return
			}
			last = time.Now()
			p := float64(downloaded) / float64(total)
			u.set(func(s *UpdateState) bool { s.Progress = p; return true })
		})
	})
	if err != nil {
		log.Println("安装更新：", err)
		u.set(func(s *UpdateState) bool {
			s.Phase, s.Error = UpdateFailed, "没有更新成功，原来的版本没有改动："+updateProblem(err)+"。"
			return true
		})
		return err
	}
	u.set(func(s *UpdateState) bool { s.Phase, s.Progress = UpdateRestarting, 1; return true })
	return nil
}

// State 返回当前的更新状态。
func (u *Updates) State() UpdateState {
	return u.current()
}

// Check 按用户的要求马上检查新版本。
func (u *Updates) Check(ctx context.Context) (UpdateState, error) {
	if err := u.check(ctx); err != nil {
		if errors.Is(err, errUpdatesDisabled) {
			return u.current(), err
		}
		return u.current(), errors.New("检查更新失败：" + updateProblem(err))
	}
	return u.current(), nil
}

// Install 下载找到的新版本，装好后自动重启。马上返回；进度经 updateChanged 事件告诉页面。
func (u *Updates) Install() error {
	u.mu.Lock()
	found := u.found != nil
	u.mu.Unlock()
	if !found {
		return errNoUpdate
	}
	go func() {
		if u.install(context.Background()) != nil {
			return
		}
		// 先让页面显示「马上重启」再退出。
		time.Sleep(400 * time.Millisecond)
		mygo.App.Relaunch()
	}()
	return nil
}

// Schedule 返回自动检查的设置。
func (u *Updates) Schedule() UpdateSchedule {
	return u.schedule()
}

// SetSchedule 修改自动检查：不检查、启动时检查，或启动时检查之后每隔 hours 小时（1、6、24）检查。
// hours 不论哪种方式都保存。
func (u *Updates) SetSchedule(check UpdateCheck, hours int) (UpdateSchedule, error) {
	switch check {
	case UpdateCheckOff, UpdateCheckLaunch, UpdateCheckInterval:
	default:
		return UpdateSchedule{}, fmt.Errorf("不认识的检查方式：%s", check)
	}
	if !slices.Contains(updateIntervals, hours) {
		return UpdateSchedule{}, errors.New("检查间隔只能是 1、6 或 24 小时")
	}
	if err := u.prefs.update(func(p *prefs) {
		p.UpdateCheck, p.UpdateInterval = check, hours
	}); err != nil {
		return UpdateSchedule{}, errors.New("保存设置失败：" + err.Error())
	}
	select {
	case u.wake <- struct{}{}:
	default:
	}
	return u.schedule(), nil
}

// OpenReleases 用浏览器打开 GitHub 发布页上最新的版本，手动下载安装包。
func (u *Updates) OpenReleases() error {
	return mygo.Shell.OpenExternal(ReleasesURL + "/latest")
}
