// 画面（app/）と Mac のあいだの橋。
// 画面は webkit.messageHandlers.myeditor に { method, params } を送り、ここが { ok, value } か { ok: false, error } を返す。
// 画面への知らせ（メニューが押された、Finder からファイルが渡された、アプリを終える）は、__myeditorNative(名前, 中身) で送る。
// 画面の側の相手は app/src/native.js。

import AppKit
import WebKit

/// ウィンドウの側に頼むこと
public protocol EditorHost: AnyObject {
    func setMenu(_ template: [[String: Any]])
    func popupMenu(_ template: [[String: Any]], done: @escaping (Int?) -> Void)
    func chooseOpen(message: String, folder: Bool, done: @escaping (String?) -> Void)
    func chooseSave(message: String, name: String, dir: String?, done: @escaping (String?) -> Void)
    func dragWindow()
    func zoomWindow()
}

/// 画面の中の右クリックのメニューから、ページを読み込み直す項目を外す（書いている途中で、押し間違えないように）
final class EditorWebView: WKWebView {
    override func willOpenMenu(_ menu: NSMenu, with event: NSEvent) {
        let hidden: Set<String> = ["WKMenuItemIdentifierReload", "WKMenuItemIdentifierGoBack", "WKMenuItemIdentifierGoForward"]
        for item in menu.items where hidden.contains(item.identifier?.rawValue ?? "") {
            menu.removeItem(item)
        }
        super.willOpenMenu(menu, with: event)
    }
}

public final class EditorCore: NSObject, WKScriptMessageHandlerWithReply, WKScriptMessageHandler {
    /// 画面のファイル（index.html など）が入っているフォルダ
    public let appDir: URL
    public let files: Files
    public weak var host: EditorHost?
    /// 確かめるときは true。ブラウザの中の記録（localStorage）を、終わったら捨てる
    public var ephemeral = false
    /// 画面の中で起きた失敗を受け取る（確かめるための道具が使う）
    public var logHandler: ((String) -> Void)?
    /// 開く・保存の画面を出す代わりに、決まった答えを返す（確かめるための道具が使う）。種類は open・folder・save
    public var chooserOverride: ((String) -> String?)?
    /// コピーの書き先。確かめるための道具は、持ち主のクリップボードを書き換えないように、別のものを渡す
    public var pasteboard: NSPasteboard = .general
    /// 画面を作る直前に、設定へ足すもの（確かめるための道具が使う）
    public var configure: ((WKWebViewConfiguration) -> Void)?
    public private(set) var webView: WKWebView?
    /// 画面の用意ができて、ファイルを受け取れるようになったか
    public private(set) var isReady = false

    private let io = DispatchQueue(label: "myeditor.files")
    private lazy var scheme = EditorSchemeHandler(appDir: appDir)
    /// 画面の用意ができる前に、Finder から渡されたファイル
    private var waiting: [String] = []

    public init(appDir: URL, files: Files = Files()) {
        self.appDir = appDir
        self.files = files
    }

    /// アプリの中に入っている画面を使う
    public static func bundled(files: Files = Files()) -> EditorCore {
        let dir = Bundle.main.resourceURL?.appendingPathComponent("app") ?? URL(fileURLWithPath: "app")
        return EditorCore(appDir: dir, files: files)
    }

    /// 入れたものがそろっているかを見る
    public func selfCheck() -> (ok: Bool, lines: [String]) {
        var ok = true
        var lines: [String] = []
        for name in ["index.html", "style.css", "src/main.js", "src/native.js", "vendor/codemirror.js"] {
            let found = FileManager.default.fileExists(atPath: appDir.appendingPathComponent(name).path)
            lines.append((found ? "ある: " : "無い: ") + name)
            if !found { ok = false }
        }
        return (ok, lines)
    }

    // MARK: - 画面

    public func makeWebView() -> WKWebView {
        let config = WKWebViewConfiguration()
        config.setURLSchemeHandler(scheme, forURLScheme: "myeditor")
        if ephemeral { config.websiteDataStore = .nonPersistent() }
        config.userContentController.addScriptMessageHandler(self, contentWorld: .page, name: "myeditor")
        if logHandler != nil {
            let js = """
            (() => {
              const post = (t) => { try { webkit.messageHandlers.myeditorLog.postMessage(String(t)) } catch {} }
              addEventListener('error', (e) => post('error: ' + e.message + ' @' + (e.filename || '') + ':' + (e.lineno || '')))
              addEventListener('unhandledrejection', (e) => post('rejection: ' + (e.reason && (e.reason.stack || e.reason.message) || e.reason)))
              const ce = console.error
              console.error = (...a) => { post('console.error: ' + a.map((x) => (x && x.stack) || x).join(' ')); ce.apply(console, a) }
            })()
            """
            config.userContentController.addUserScript(WKUserScript(source: js, injectionTime: .atDocumentStart, forMainFrameOnly: true))
            config.userContentController.add(self, name: "myeditorLog")
        }
        configure?(config)
        let view = EditorWebView(frame: .zero, configuration: config)
        // ページが色を塗るまでのあいだ、白い面を見せない（暗い見た目のときに、白く光らないように）
        view.setValue(false, forKey: "drawsBackground")
        if #available(macOS 13.3, *) { view.isInspectable = ProcessInfo.processInfo.environment["MYEDITOR_DEBUG"] == "1" }
        webView = view
        return view
    }

    public func load() {
        isReady = false
        if let url = URL(string: "myeditor://app/index.html") { webView?.load(URLRequest(url: url)) }
    }

    /// 画面に知らせる
    public func emit(_ name: String, _ data: [String: Any] = [:]) {
        webView?.callAsyncJavaScript("if (globalThis.__myeditorNative) globalThis.__myeditorNative(name, data)", arguments: ["name": name, "data": data], in: nil, in: .page, completionHandler: nil)
    }

    /// Finder などから渡されたファイルを、画面に開かせる。画面の用意がまだなら、できるまで待たせる
    public func open(_ paths: [String]) {
        guard !paths.isEmpty else { return }
        if isReady {
            emit("open", ["paths": paths])
        } else {
            waiting += paths
        }
    }

    /// アプリを終える前に、画面に書きかけを残させる。残し終えるか、時間切れになったら done を呼ぶ
    public func flush(timeout: TimeInterval = 3, _ done: @escaping () -> Void) {
        guard let view = webView else { return done() }
        var finished = false
        let finish = {
            if finished { return }
            finished = true
            done()
        }
        DispatchQueue.main.asyncAfter(deadline: .now() + timeout) { finish() }
        view.callAsyncJavaScript("if (globalThis.__myeditorNative) await globalThis.__myeditorNative('quit', {})", arguments: [:], in: nil, in: .page) { _ in finish() }
    }

    /// 画面とのつながりを外す（確かめるための道具が、終わるときに呼ぶ）
    public func shutdown() {
        webView?.configuration.userContentController.removeAllScriptMessageHandlers()
        webView = nil
    }

    public func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        if message.name == "myeditorLog", let text = message.body as? String { logHandler?(text) }
    }

    // MARK: - 橋

    public func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage, replyHandler: @escaping (Any?, String?) -> Void) {
        let fail: (String) -> Void = { text in replyHandler(["ok": false, "error": text], nil) }
        // アプリ自身の画面からの呼び出しだけを受ける
        guard message.frameInfo.isMainFrame, let from = message.frameInfo.request.url, from.scheme == "myeditor", from.host == "app" else {
            return fail("EPERM: この画面からは呼べない")
        }
        guard let body = message.body as? [String: Any], let method = body["method"] as? String else {
            return fail("EINVAL: 呼び出しの形が正しくない")
        }
        handle(method, body["params"] as? [String: Any] ?? [:], replyHandler)
    }

    private typealias Reply = (Any?, String?) -> Void

    /// ファイルの読み書きは、画面を止めないように、別の列で順に行う
    private func onIO(_ reply: @escaping Reply, _ work: @escaping () throws -> Any) {
        io.async {
            var out: [String: Any]
            do {
                out = ["ok": true, "value": try work()]
            } catch {
                out = ["ok": false, "error": Files.failure(error).message]
            }
            DispatchQueue.main.async { reply(out, nil) }
        }
    }

    private func done(_ reply: Reply, _ value: Any = NSNull()) {
        reply(["ok": true, "value": value], nil)
    }

    private func handle(_ method: String, _ p: [String: Any], _ reply: @escaping Reply) {
        let files = self.files
        let path = p["path"] as? String ?? ""
        switch method {
        case "fs.readFile":
            onIO(reply) { try files.readFile(path) }
        case "fs.writeFile":
            let text = p["text"] as? String ?? ""
            onIO(reply) { try files.writeFile(path, text); return NSNull() }
        case "fs.stat":
            onIO(reply) { try files.stat(path) }
        case "fs.exists":
            onIO(reply) { try files.exists(path) }
        case "fs.mkdir":
            let recursive = p["recursive"] as? Bool ?? false
            onIO(reply) { try files.mkdir(path, recursive: recursive); return NSNull() }
        case "fs.realpath":
            onIO(reply) { try files.realpath(path) }
        case "shell.trashItem":
            onIO(reply) { try files.trash(path); return NSNull() }
        case "shell.showItemInFolder":
            do {
                NSWorkspace.shared.activateFileViewerSelecting([try files.resolve(path)])
                done(reply)
            } catch {
                reply(["ok": false, "error": Files.failure(error).message], nil)
            }
        case "menu.set":
            host?.setMenu(p["template"] as? [[String: Any]] ?? [])
            done(reply)
        case "menu.popup":
            guard let host else { return done(reply) }
            host.popupMenu(p["template"] as? [[String: Any]] ?? []) { id in
                reply(["ok": true, "value": id.map { $0 as Any } ?? NSNull()], nil)
            }
        case "dialog.open":
            let folder = p["folder"] as? Bool ?? false
            let answer: (String?) -> Void = { chosen in reply(["ok": true, "value": chosen.map { $0 as Any } ?? NSNull()], nil) }
            if let chooserOverride { return answer(chooserOverride(folder ? "folder" : "open")) }
            guard let host else { return answer(nil) }
            host.chooseOpen(message: p["message"] as? String ?? "", folder: folder, done: answer)
        case "dialog.save":
            let answer: (String?) -> Void = { chosen in reply(["ok": true, "value": chosen.map { $0 as Any } ?? NSNull()], nil) }
            if let chooserOverride { return answer(chooserOverride("save")) }
            guard let host else { return answer(nil) }
            host.chooseSave(message: p["message"] as? String ?? "", name: p["name"] as? String ?? "", dir: p["dir"] as? String, done: answer)
        case "clipboard.write":
            let board = pasteboard
            board.clearContents()
            // 貼る側のアプリが、日本語を別の文字コードとして読み違えないように、文字コードの印を先頭に付ける（ブラウザがコピーのときに付けるものと同じ）
            if let html = p["html"] as? String { board.setString("<meta charset='utf-8'>" + html, forType: .html) }
            board.setString(p["text"] as? String ?? "", forType: .string)
            done(reply)
        case "window.drag":
            host?.dragWindow()
            done(reply)
        case "window.zoom":
            host?.zoomWindow()
            done(reply)
        case "ready":
            // 画面が、ファイルを受け取れるようになった。たまっていた分を渡す
            isReady = true
            let paths = waiting
            waiting = []
            done(reply, paths)
        default:
            reply(["ok": false, "error": "EINVAL: 知らない呼び出し: \(method)"], nil)
        }
    }
}
