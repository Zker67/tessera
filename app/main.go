// Tessera 客户端：MyGo 窗口 + React 页面，覆盖 Windows 桌面和 Android。
//
// Go 只做连接与登录、带令牌转发请求（services.go）和自动更新（updates.go），页面负责全部界面和导航。
package main

import (
	"log"
	"os"
	"runtime"

	"github.com/egoist/mygo"

	"github.com/Zker67/tessera/app/internal/remote"
)

// titleBarHeight 是桌面窗口顶栏的高度：页面在窗口按钮下方自绘这一栏
// （src/components/shell/desktop-shell.tsx），窗口按钮占满它的高度。
const titleBarHeight = 48

// background 是页面绘制前的窗口底色，与 src/index.css 的 --bg 一致。
const background = "light-dark(#EEEAE4, #1E2729)"

func main() {
	if !mygo.App.RequestSingleInstanceLock() {
		return
	}
	prefs := loadPrefs()
	client := remote.New("Tessera/" + mygo.App.Version() + " (" + runtime.GOOS + ")")
	s := newSession(prefs, mygo.Secrets, client)

	mygo.Bind(&Connection{s: s})
	mygo.Bind(&API{s: s})
	mygo.Bind(&Appearance{s: s})
	mygo.Bind(&System{s: s})
	updates := newUpdates(prefs)
	mygo.Bind(updates)

	// 窗口一出现就是保存的外观（Run 时生效）。
	applyTheme(prefs.get().theme())
	mygo.App.WhenReady(func() {
		phone := runtime.GOOS == "android"
		win := mygo.NewWindow(mygo.WindowOptions{
			Title:     "Tessera",
			URL:       "/",
			Width:     1280,
			Height:    800,
			MinWidth:  360,
			MinHeight: 600,
			// 下次打开时回到上次的位置和大小。
			StateKey: "main",
			// 桌面先隐藏，页面就绪后再显示，避免白屏；手机上窗口就是整个屏幕。
			Hidden:          !phone,
			TitleBarStyle:   mygo.TitleBarHidden,
			TitleBarHeight:  titleBarHeight,
			BackgroundColor: background,
		})
		guardPage(win)
		// 按设置自动检查新版本（只在能自己更新的 Windows 正式版里进行，见 updates.go）。
		go updates.watch()
		if !phone {
			win.OnReadyToShow(win.Show)
		}
		// 再次启动时把已经打开的窗口带到前面。
		mygo.App.OnSecondInstance(func([]string, string) {
			win.Show()
			if win.IsMinimized() {
				win.Restore()
			}
			win.Focus()
		})
	})
	if err := mygo.App.Run(); err != nil {
		log.Fatal(err)
	}
}

// loadPrefs 读取用户数据目录里的设置。
//
// mygo generate 只把程序运行到 App.Run、写出 TypeScript 绑定就返回；生成用的临时程序
// 名字不是 Tessera，App.Path 会在 AppData 下多建一个空目录，所以这时只用内存里的空设置。
func loadPrefs() *prefsFile {
	if os.Getenv("MYGO_GENERATE") != "" {
		return memoryPrefs()
	}
	dir, err := mygo.App.Path(mygo.PathUserData)
	if err != nil {
		log.Fatal("找不到用户数据目录: ", err)
	}
	return openPrefs(dir)
}
