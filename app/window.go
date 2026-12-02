package main

import (
	"log"
	"net/url"
	"strings"

	"github.com/egoist/mygo"
)

// guardPage 让窗口只显示应用自己的页面：外部链接交给系统浏览器打开；
// 右键菜单只保留输入框和选中文字的编辑项（中文），其余地方由页面自己的菜单负责。
// 做法与 CuePad 相同。
func guardPage(w *mygo.Window) {
	p := w.Page()
	p.OnWillNavigate(func(e *mygo.NavigateEvent) {
		if sameOrigin(e.URL, p.URL()) {
			return
		}
		e.PreventDefault()
		if e.UserInitiated {
			go openWebLink(e.URL)
		}
	})
	p.SetWindowOpenHandler(func(req mygo.WindowOpenRequest) *mygo.WindowOptions {
		if req.UserInitiated {
			go openWebLink(req.URL)
		}
		return nil
	})
	p.OnContextMenu(func(e *mygo.ContextMenuEvent) {
		if !e.Editable && e.SelectionText == "" && !mygo.IsDev() {
			e.PreventDefault()
			return
		}
		items := editItems(e.Menu)
		if mygo.IsDev() {
			if inspect := e.Menu.ItemByID(mygo.ContextMenuInspect); inspect != nil {
				items = append(items, mygo.Separator(), inspect)
			}
		}
		if len(items) == 0 {
			e.PreventDefault()
			return
		}
		e.Menu = mygo.NewMenu(items)
	})
}

// openWebLink 用系统浏览器打开 http(s) 链接，其他协议一律不打开。
func openWebLink(link string) {
	u, err := url.Parse(link)
	if err != nil || (u.Scheme != "http" && u.Scheme != "https") {
		return
	}
	if err := mygo.Shell.OpenExternal(link); err != nil {
		log.Println("打开链接:", err)
	}
}

func sameOrigin(a, b string) bool {
	ua, err1 := url.Parse(a)
	ub, err2 := url.Parse(b)
	return err1 == nil && err2 == nil && ua.Scheme == ub.Scheme && strings.EqualFold(ua.Host, ub.Host)
}

// editLabels 是右键菜单保留的编辑项及中文名，空项表示分隔线。
var editLabels = []struct{ id, label string }{
	{mygo.ContextMenuUndo, "撤销"},
	{mygo.ContextMenuRedo, "重做"},
	{"", ""},
	{mygo.ContextMenuCut, "剪切"},
	{mygo.ContextMenuCopy, "复制"},
	{mygo.ContextMenuPaste, "粘贴"},
	{"", ""},
	{mygo.ContextMenuSelectAll, "全选"},
}

// editItems 从系统菜单里挑出编辑项，改成中文名，按组加分隔线。
func editItems(m *mygo.Menu) []*mygo.MenuItem {
	var items []*mygo.MenuItem
	gap := false
	for _, l := range editLabels {
		if l.id == "" {
			gap = len(items) > 0
			continue
		}
		it := m.ItemByID(l.id)
		if it == nil || it.Hidden {
			continue
		}
		if gap {
			items = append(items, mygo.Separator())
			gap = false
		}
		it.Label = l.label
		items = append(items, it)
	}
	return items
}
