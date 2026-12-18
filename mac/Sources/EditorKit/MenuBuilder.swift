// メニューバーと、右クリックのメニュー。
// 画面の側が渡すひな形（label・accelerator・role・type・submenu・id）から、Mac のメニューを組む。
// ひな形の形は、Claude のアプリから入れたときに desktop.Menu へ渡すものと同じ（押されたときの関数だけ、番号 id に替わっている）。

import AppKit

/// 項目が押されたことを受ける相手
private final class MenuCatcher: NSObject, NSMenuItemValidation {
    var onPick: ((Int) -> Void)?

    @objc func pick(_ sender: NSMenuItem) {
        onPick?(sender.tag)
    }

    func validateMenuItem(_ item: NSMenuItem) -> Bool {
        // ひな形で enabled: false にした項目は、押せない
        item.representedObject as? Bool ?? true
    }
}

public final class MenuBuilder {
    /// 画面の側が付けた番号（id）の項目が、メニューバーで押されたとき
    public var onPick: ((Int) -> Void)?
    private let appName: String
    private let catcher = MenuCatcher()

    public init(appName: String) {
        self.appName = appName
        catcher.onPick = { [weak self] id in self?.onPick?(id) }
    }

    // MARK: - メニューバー

    /// メニューバーを組む。アプリのメニュー（role: appMenu）は、ひな形のどこにあっても先頭に置き、無ければ足す
    public func mainMenu(_ template: [[String: Any]]) -> NSMenu {
        let bar = NSMenu()
        let own = template.first { ($0["role"] as? String) == "appMenu" }
        let first = NSMenuItem()
        first.submenu = appMenu(extra: own?["submenu"] as? [[String: Any]] ?? [])
        first.title = appName
        bar.addItem(first)
        for entry in template where (entry["role"] as? String) != "appMenu" {
            let top = NSMenuItem()
            switch entry["role"] as? String {
            case "editMenu":
                top.submenu = editMenu()
            case "windowMenu":
                top.submenu = windowMenu()
            default:
                let menu = NSMenu(title: entry["label"] as? String ?? "")
                fill(menu, entry["submenu"] as? [[String: Any]] ?? [], catcher)
                top.submenu = menu
            }
            top.title = top.submenu?.title ?? ""
            bar.addItem(top)
        }
        return bar
    }

    /// 画面がメニューを渡してくるまでの、仮のメニューバー（終了と、コピー・貼り付けが使える）
    public func defaultMenu() -> NSMenu {
        mainMenu([["role": "editMenu"], ["role": "windowMenu"]])
    }

    /// ウインドウのメニュー（「しまう」を含むもの）。Mac が、開いているウィンドウの名前をここに足す
    public func windowsMenu(in bar: NSMenu) -> NSMenu? {
        bar.items.compactMap(\.submenu).first { menu in
            menu.items.contains { $0.action == #selector(NSWindow.performMiniaturize(_:)) }
        }
    }

    private func appMenu(extra: [[String: Any]]) -> NSMenu {
        let menu = NSMenu(title: appName)
        menu.addItem(standard("\(appName) について", #selector(NSApplication.orderFrontStandardAboutPanel(_:))))
        if !extra.isEmpty {
            menu.addItem(.separator())
            fill(menu, extra, catcher)
        }
        menu.addItem(.separator())
        menu.addItem(standard("\(appName) を隠す", #selector(NSApplication.hide(_:)), "h"))
        menu.addItem(standard("ほかを隠す", #selector(NSApplication.hideOtherApplications(_:)), "h", [.command, .option]))
        menu.addItem(standard("すべてを表示", #selector(NSApplication.unhideAllApplications(_:))))
        menu.addItem(.separator())
        menu.addItem(standard("\(appName) を終了", #selector(NSApplication.terminate(_:)), "q"))
        return menu
    }

    private func editMenu() -> NSMenu {
        let menu = NSMenu(title: "編集")
        for role in ["undo", "redo", "", "cut", "copy", "paste", "selectall"] {
            menu.addItem(roleItem(role) ?? .separator())
        }
        return menu
    }

    private func windowMenu() -> NSMenu {
        let menu = NSMenu(title: "ウインドウ")
        for role in ["minimize", "zoom"] {
            if let item = roleItem(role) { menu.addItem(item) }
        }
        return menu
    }

    // MARK: - 右クリックのメニュー

    /// ポインタの所にメニューを出す。選ばれた項目の番号を返す（選ばれなければ nil）
    public func popup(_ template: [[String: Any]], done: @escaping (Int?) -> Void) {
        let once = MenuCatcher()
        var picked: Int?
        once.onPick = { picked = $0 }
        let menu = NSMenu()
        fill(menu, template, once)
        menu.popUp(positioning: nil, at: NSEvent.mouseLocation, in: nil)
        // 項目が押された知らせが、メニューが閉じたあとに届いても拾えるように、ひと呼吸おいて返す
        DispatchQueue.main.async {
            _ = once
            done(picked)
        }
    }

    // MARK: - 項目

    private func fill(_ menu: NSMenu, _ items: [[String: Any]], _ target: MenuCatcher) {
        for item in items {
            if let made = make(item, target) { menu.addItem(made) }
        }
    }

    private func make(_ item: [String: Any], _ target: MenuCatcher) -> NSMenuItem? {
        if (item["type"] as? String) == "separator" { return .separator() }
        if let role = item["role"] as? String { return roleItem(role) }
        let made = NSMenuItem(title: item["label"] as? String ?? "", action: nil, keyEquivalent: "")
        if let sub = item["submenu"] as? [[String: Any]] {
            let menu = NSMenu(title: made.title)
            fill(menu, sub, target)
            made.submenu = menu
            return made
        }
        if let id = item["id"] as? Int {
            made.tag = id
            made.target = target
            made.action = #selector(MenuCatcher.pick(_:))
        }
        if let enabled = item["enabled"] as? Bool { made.representedObject = enabled }
        if (item["checked"] as? Bool) == true { made.state = .on }
        if let text = item["accelerator"] as? String, let key = Self.key(text) {
            made.keyEquivalent = key.key
            made.keyEquivalentModifierMask = key.mask
        }
        return made
    }

    /// 決まった役目の項目。動きは Mac が受け持つ（いま字を打っている所や、いちばん手前のウィンドウに届く）
    private func roleItem(_ role: String) -> NSMenuItem? {
        switch role.lowercased() {
        case "undo": return standard("取り消す", Selector(("undo:")), "z")
        case "redo": return standard("やり直す", Selector(("redo:")), "z", [.command, .shift])
        case "cut": return standard("カット", #selector(NSText.cut(_:)), "x")
        case "copy": return standard("コピー", #selector(NSText.copy(_:)), "c")
        case "paste": return standard("ペースト", #selector(NSText.paste(_:)), "v")
        case "selectall": return standard("すべてを選択", #selector(NSText.selectAll(_:)), "a")
        case "minimize": return standard("しまう", #selector(NSWindow.performMiniaturize(_:)), "m")
        case "zoom": return standard("拡大／縮小", #selector(NSWindow.performZoom(_:)))
        case "togglefullscreen": return standard("フルスクリーンにする", #selector(NSWindow.toggleFullScreen(_:)), "f", [.command, .control])
        default: return nil
        }
    }

    private func standard(_ title: String, _ action: Selector, _ key: String = "", _ mask: NSEvent.ModifierFlags = [.command]) -> NSMenuItem {
        let item = NSMenuItem(title: title, action: action, keyEquivalent: key)
        if !key.isEmpty { item.keyEquivalentModifierMask = mask }
        return item
    }

    // MARK: - キー

    private static let namedKeys: [String: String] = [
        "return": "\r", "enter": "\r", "tab": "\t", "escape": "\u{1b}", "esc": "\u{1b}", "space": " ",
        "backspace": "\u{08}", "delete": "\u{7f}",
        "up": String(UnicodeScalar(NSUpArrowFunctionKey)!), "down": String(UnicodeScalar(NSDownArrowFunctionKey)!),
        "left": String(UnicodeScalar(NSLeftArrowFunctionKey)!), "right": String(UnicodeScalar(NSRightArrowFunctionKey)!),
    ]

    /// "Command+Shift+D" の形の割り当てを、メニューの項目のキーにする。読めなければ nil
    public static func key(_ accelerator: String) -> (key: String, mask: NSEvent.ModifierFlags)? {
        var parts = accelerator.split(separator: "+", omittingEmptySubsequences: false).map(String.init)
        guard let last = parts.popLast(), !last.isEmpty else { return nil }
        var mask: NSEvent.ModifierFlags = []
        for part in parts {
            switch part.lowercased() {
            case "command", "cmd", "commandorcontrol", "cmdorctrl": mask.insert(.command)
            case "control", "ctrl": mask.insert(.control)
            case "alt", "option": mask.insert(.option)
            case "shift": mask.insert(.shift)
            default: return nil
            }
        }
        let name = last.lowercased()
        if let named = namedKeys[name] { return (named, mask) }
        if name.count >= 2, name.hasPrefix("f"), let n = Int(name.dropFirst()), (1...12).contains(n), let scalar = UnicodeScalar(NSF1FunctionKey + n - 1) {
            return (String(scalar), mask)
        }
        guard last.count == 1 else { return nil }
        return (name, mask)
    }
}
