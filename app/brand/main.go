// Command brand 把 brand/ 里手写的 SVG 图标栅格化成 MyGo 打包用的 PNG：
//
//	brand/icon.svg            → resources/icon.png（1024 × 1024：Windows 程序图标、安装包、Android 旧版启动图标）
//	brand/icon-foreground.svg → brand/icon-foreground.png（1024 × 1024：Android 8.0 及以上的自适应图标前景层）
//
// 用本机的 Chrome 或 Edge 无头模式渲染，在 app/ 下运行：
//
//	go run ./brand
package main

import (
	"fmt"
	"log"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
)

// size 是输出 PNG 的边长；MyGo 要求正方形，推荐 1024 × 1024。
const size = 1024

var outputs = []struct{ svg, png string }{
	{filepath.Join("brand", "icon.svg"), filepath.Join("resources", "icon.png")},
	{filepath.Join("brand", "icon-foreground.svg"), filepath.Join("brand", "icon-foreground.png")},
}

func main() {
	browser := findBrowser()
	if browser == "" {
		log.Fatal("找不到 Chrome 或 Edge，无法栅格化 SVG")
	}
	tmp, err := os.MkdirTemp("", "tessera-brand-*")
	if err != nil {
		log.Fatal(err)
	}
	defer os.RemoveAll(tmp)
	for _, o := range outputs {
		if err := render(browser, tmp, o.svg, o.png); err != nil {
			log.Fatalf("%s：%v", o.svg, err)
		}
		log.Println("已生成", o.png)
	}
}

func findBrowser() string {
	for _, p := range []string{
		`C:\Program Files\Google\Chrome\Application\chrome.exe`,
		`C:\Program Files (x86)\Google\Chrome\Application\chrome.exe`,
		`C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe`,
		`C:\Program Files\Microsoft\Edge\Application\msedge.exe`,
	} {
		if _, err := os.Stat(p); err == nil {
			return p
		}
	}
	for _, name := range []string{"chrome", "chromium", "msedge", "google-chrome"} {
		if p, err := exec.LookPath(name); err == nil {
			return p
		}
	}
	return ""
}

// render 把 SVG 放进一个透明背景、尺寸正好的页面，用无头浏览器截图成 PNG。
func render(browser, tmp, svgPath, pngPath string) error {
	svg, err := os.ReadFile(svgPath)
	if err != nil {
		return err
	}
	page := fmt.Sprintf("<!doctype html><html><head><style>*{margin:0;padding:0}html,body{width:%[1]dpx;height:%[1]dpx;overflow:hidden;background:transparent}svg{display:block;width:%[1]dpx;height:%[1]dpx}</style></head><body>%[2]s</body></html>", size, svg)
	htmlPath := filepath.Join(tmp, filepath.Base(svgPath)+".html")
	if err := os.WriteFile(htmlPath, []byte(page), 0o644); err != nil {
		return err
	}
	absPNG, err := filepath.Abs(pngPath)
	if err != nil {
		return err
	}
	p := filepath.ToSlash(htmlPath)
	if runtime.GOOS == "windows" {
		p = "/" + p
	}
	cmd := exec.Command(browser,
		"--headless=new",
		"--disable-gpu",
		"--no-sandbox",
		"--force-device-scale-factor=1",
		"--default-background-color=00000000",
		"--hide-scrollbars",
		fmt.Sprintf("--window-size=%d,%d", size, size),
		"--screenshot="+absPNG,
		(&url.URL{Scheme: "file", Path: p}).String(),
	)
	if out, err := cmd.CombinedOutput(); err != nil {
		return fmt.Errorf("%w：%s", err, out)
	}
	return nil
}
