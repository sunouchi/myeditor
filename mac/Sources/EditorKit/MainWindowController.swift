// ウィンドウ。中身は、画面（app/）を 1 枚だけ。タイトルバーは隠して、タブの帯をいちばん上まで出す。

import AppKit
import WebKit

public final class MainWindowController: NSWindowController, EditorHost, WKNavigationDelegate, NSWindowDelegate {
    private let core: EditorCore
    private let webView: WKWebView
    private let menus = MenuBuilder(appName: "myeditor")

    /// remember は、ウィンドウの位置と大きさを覚えておくか（確かめるときは覚えない）
    public init(core: EditorCore, remember: Bool = true) {
        self.core = core
        webView = core.makeWebView()
        let window = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 1120, height: 720), styleMask: [.titled, .closable, .miniaturizable, .resizable, .fullSizeContentView], backing: .buffered, defer: false)
        window.title = "myeditor"
        window.titleVisibility = .hidden
        window.titlebarAppearsTransparent = true
        // 空の道具の帯を付けて、赤・黄・緑の丸を、タブの帯（高さ 38）の中ほどに下げる
        let toolbar = NSToolbar(identifier: "main")
        toolbar.showsBaselineSeparator = false
        window.toolbar = toolbar
        window.toolbarStyle = .unifiedCompact
        window.minSize = NSSize(width: 520, height: 360)
        window.isReleasedWhenClosed = false
        window.tabbingMode = .disallowed
        super.init(window: window)
        window.delegate = self
        core.host = self
        menus.onPick = { [weak core] id in core?.emit("menu", ["id": id]) }
        webView.navigationDelegate = self
        webView.autoresizingMask = [.width, .height]
        if let root = window.contentView {
            webView.frame = root.bounds
            root.addSubview(webView)
        }
        window.initialFirstResponder = webView
        window.center()
        if remember { window.setFrameAutosaveName("MyEditorMain") }
        installMenu(menus.defaultMenu())
        core.load()
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) {
        fatalError("使わない")
    }

    private func installMenu(_ bar: NSMenu) {
        NSApp.mainMenu = bar
        NSApp.windowsMenu = menus.windowsMenu(in: bar)
    }

    // MARK: - EditorHost

    public func setMenu(_ template: [[String: Any]]) {
        installMenu(menus.mainMenu(template))
    }

    public func popupMenu(_ template: [[String: Any]], done: @escaping (Int?) -> Void) {
        menus.popup(template, done: done)
    }

    public func chooseOpen(message: String, folder: Bool, done: @escaping (String?) -> Void) {
        guard let window else { return done(nil) }
        let panel = NSOpenPanel()
        panel.canChooseFiles = !folder
        panel.canChooseDirectories = folder
        panel.canCreateDirectories = folder
        panel.allowsMultipleSelection = false
        panel.message = message
        panel.prompt = folder ? "選ぶ" : "開く"
        panel.beginSheetModal(for: window) { response in
            done(response == .OK ? panel.url?.path : nil)
        }
    }

    public func chooseSave(message: String, name: String, dir: String?, done: @escaping (String?) -> Void) {
        guard let window else { return done(nil) }
        let panel = NSSavePanel()
        panel.canCreateDirectories = true
        panel.isExtensionHidden = false
        panel.message = message
        panel.nameFieldStringValue = name
        if let dir { panel.directoryURL = URL(fileURLWithPath: dir, isDirectory: true) }
        // 同じ名前のファイルがあるときは、この画面が「置き換えますか」と確かめる
        panel.beginSheetModal(for: window) { response in
            done(response == .OK ? panel.url?.path : nil)
        }
    }

    public func dragWindow() {
        // 押したままのマウスの動きに、ウィンドウをついて行かせる。
        // 画面からの知らせが届くころには、もうマウスを離していることがある。そのときは何もしない
        guard let window, NSEvent.pressedMouseButtons & 1 == 1 else { return }
        // いちばん新しい出来事が「押した」とは限らない（タブの上では、少し動かしてから知らせが来る）。
        // そのときは、いまのマウスの位置で「押した」出来事を作って渡す
        var event = NSApp.currentEvent
        if event?.type != .leftMouseDown || event?.window !== window {
            event = NSEvent.mouseEvent(
                with: .leftMouseDown,
                location: window.mouseLocationOutsideOfEventStream,
                modifierFlags: [],
                timestamp: ProcessInfo.processInfo.systemUptime,
                windowNumber: window.windowNumber,
                context: nil,
                eventNumber: 0,
                clickCount: 1,
                pressure: 1
            )
        }
        if let event { window.performDrag(with: event) }
    }

    public func zoomWindow() {
        // 「タイトルバーを 2 回押したとき」の持ち主の設定に従う
        let action = UserDefaults.standard.string(forKey: "AppleActionOnDoubleClick") ?? "Maximize"
        if action == "Minimize" {
            window?.performMiniaturize(nil)
        } else if action != "None" {
            window?.performZoom(nil)
        }
    }

    // MARK: - 確かめるための道具が使うもの

    public var contentWebView: WKWebView { webView }

    // MARK: - 画面の行き先

    public func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        // この画面は、アプリ自身のページだけを開く。ほかの行き先は、いつものブラウザに回す
        guard let url = action.request.url else { return decisionHandler(.cancel) }
        if url.scheme == "myeditor", url.host == "app" { return decisionHandler(.allow) }
        if action.navigationType == .linkActivated, ["http", "https"].contains(url.scheme ?? "") { NSWorkspace.shared.open(url) }
        decisionHandler(.cancel)
    }

    public func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        // 画面を動かしている部分が落ちたら、開き直す（書いたものは、ファイルに残っている）
        core.load()
    }
}
