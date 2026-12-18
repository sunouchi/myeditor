// 確かめるための道具。アプリと同じウィンドウ（同じ橋、同じファイルの読み書き、同じメニューバー）を、
// 画面の外に組み立てて動かし、絵（PNG）に描き出す。
//   EditorSnapshot --app <app のフォルダ> --home <試し用のフォルダ> --out <絵.png>
//                  [--width 1120] [--height 720] [--dark | --light] [--open <開かせるファイル>]
//                  [--js <画面で動かす文>] [--wait <ミリ秒>] [--timeout <秒>]
//   EditorSnapshot --html <HTML のファイル> --out <絵.png> [--width 1024] [--height 1024] [--clear]
//       HTML を 1 枚の絵にする（アイコンを作るときに使う）
//
// --home には、試し用のフォルダを渡すこと。この道具は、画面の操作どおりに、その中へ書き込む（~ が、そのフォルダになる）。
// 持ち主のホームは渡さない。コピーは、この道具だけのクリップボードに書く（持ち主のクリップボードは変えない）。
//
// --js の文は、画面の中で動く。返した値は [結果] に、画面の中の失敗は [画面] に出る。
// 文の中からは、shell(…) で殻の側を動かせる（await で待つ）。
//   await shell({ menu: "ファイル>新しいタブ" })       メニューバーの項目を押す
//   await shell({ menus: true })                       メニューバーの中身を、文字で返す
//   await shell({ pick: { open: "/場所" } })           次に出る「開く」「保存」の画面の答えを決めておく（open・folder・save）
//   await shell({ open: "/場所" })                     Finder からファイルを渡されたことにする
//   await shell({ key: "t", code: 17, mods: ["cmd"] }) キーを押したことにする（code は、キーの場所の番号）
//   await shell({ quit: true })                        アプリを終える前の「書きかけを残す」を動かす
//   await shell({ clipboard: true })                   この道具のクリップボードの中身（text と html）を返す

import AppKit
import EditorKit
import WebKit

var options: [String: String] = [:]
var flags = Set<String>()
var argv = Array(CommandLine.arguments.dropFirst())
while !argv.isEmpty {
    let a = argv.removeFirst()
    guard a.hasPrefix("--") else { continue }
    if let next = argv.first, !next.hasPrefix("--") {
        options[a] = argv.removeFirst()
    } else {
        flags.insert(a)
    }
}

func die(_ text: String) -> Never {
    FileHandle.standardError.write(Data((text + "\n").utf8))
    exit(1)
}

func note(_ text: String) {
    FileHandle.standardError.write(Data((text + "\n").utf8))
}

let outPath: String = options["--out"] ?? ""
if outPath.isEmpty { die("--out が要る") }
let isHTML = options["--html"] != nil
let width = Double(options["--width"] ?? "") ?? (isHTML ? 1024 : 1120)
let height = Double(options["--height"] ?? "") ?? (isHTML ? 1024 : 720)
let wait = (Double(options["--wait"] ?? "") ?? 600) / 1000
let limit = Double(options["--timeout"] ?? "") ?? 30

func writePNG(_ rep: NSBitmapImageRep) {
    guard let png = rep.representation(using: .png, properties: [:]) else { die("絵にできなかった") }
    do {
        try png.write(to: URL(fileURLWithPath: outPath))
    } catch {
        die("書けなかった: \(error.localizedDescription)")
    }
    print("[絵] \(outPath) \(rep.pixelsWide)x\(rep.pixelsHigh)")
}

/// HTML を 1 枚の絵にする
final class PageRunner: NSObject, WKNavigationDelegate {
    var window: NSWindow!
    var webView: WKWebView!

    func start(_ html: String) {
        let config = WKWebViewConfiguration()
        config.websiteDataStore = .nonPersistent()
        webView = WKWebView(frame: NSRect(x: 0, y: 0, width: width, height: height), configuration: config)
        if flags.contains("--clear") { webView.setValue(false, forKey: "drawsBackground") }
        webView.navigationDelegate = self
        let url = URL(fileURLWithPath: html)
        webView.loadFileURL(url, allowingReadAccessTo: url.deletingLastPathComponent())
        window = NSWindow(contentRect: NSRect(x: -30000, y: -30000, width: width, height: height), styleMask: [.borderless], backing: .buffered, defer: false)
        window.isReleasedWhenClosed = false
        window.contentView = webView
        window.orderBack(nil)
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        DispatchQueue.main.asyncAfter(deadline: .now() + wait) {
            let config = WKSnapshotConfiguration()
            config.rect = NSRect(x: 0, y: 0, width: width, height: height)
            webView.takeSnapshot(with: config) { image, error in
                guard let image, let tiff = image.tiffRepresentation, let rep = NSBitmapImageRep(data: tiff) else {
                    die("絵にできなかった: \(error?.localizedDescription ?? "")")
                }
                writePNG(rep)
                exit(0)
            }
        }
    }

    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
        die("読み込めなかった: \(error.localizedDescription)")
    }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        die("読み込めなかった: \(error.localizedDescription)")
    }
}

/// 本物のウィンドウを、画面の外で動かす
final class ShellRunner: NSObject, WKScriptMessageHandlerWithReply {
    var core: EditorCore!
    var controller: MainWindowController!
    let board = NSPasteboard(name: NSPasteboard.Name("myeditor.snapshot.\(ProcessInfo.processInfo.processIdentifier)"))
    var picks: [String: String] = [:]
    var tries = 0

    func start() {
        guard let appDir = options["--app"] else { die("--app が要る") }
        guard let home = options["--home"] else { die("--home が要る（試し用のフォルダ）") }
        if URL(fileURLWithPath: home).standardizedFileURL == FileManager.default.homeDirectoryForCurrentUser.standardizedFileURL {
            die("--home に、持ち主のホームは渡さない")
        }
        AppDelegate.keepTypedText()
        NSWindow.allowsAutomaticWindowTabbing = false
        core = EditorCore(appDir: URL(fileURLWithPath: appDir), files: Files(home: URL(fileURLWithPath: home, isDirectory: true)))
        core.ephemeral = true
        core.pasteboard = board
        core.logHandler = { note("[画面] " + $0) }
        core.chooserOverride = { [weak self] kind in
            // 答えを決めていない画面は、「やめた」にする
            self?.picks.removeValue(forKey: kind)
        }
        core.configure = { [weak self] config in
            guard let self else { return }
            config.userContentController.addScriptMessageHandler(self, contentWorld: .page, name: "myeditorTest")
            let js = "globalThis.shell = (m) => webkit.messageHandlers.myeditorTest.postMessage(m)"
            config.userContentController.addUserScript(WKUserScript(source: js, injectionTime: .atDocumentStart, forMainFrameOnly: true))
        }
        controller = MainWindowController(core: core, remember: false)
        guard let window = controller.window else { die("ウィンドウを作れなかった") }
        if flags.contains("--dark") { window.appearance = NSAppearance(named: .darkAqua) }
        if flags.contains("--light") { window.appearance = NSAppearance(named: .aqua) }
        window.setFrame(NSRect(x: -30000, y: -30000, width: width, height: height), display: true)
        window.orderBack(nil)
        window.makeFirstResponder(controller.contentWebView)
        if let path = options["--open"] { core.open([path]) }
        DispatchQueue.main.asyncAfter(deadline: .now() + limit) { die("時間切れ") }
        waitReady()
    }

    /// 画面の用意ができるのを待つ
    func waitReady() {
        tries += 1
        if core.isReady || tries > 100 {
            if !core.isReady { note("[道具] 画面の用意が、時間内に終わらなかった") }
            return afterReady()
        }
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.1) { self.waitReady() }
    }

    func afterReady() {
        let shoot = { DispatchQueue.main.asyncAfter(deadline: .now() + wait) { self.snapshot() } }
        guard let js = options["--js"] else { return shoot() }
        controller.contentWebView.callAsyncJavaScript(js, arguments: [:], in: nil, in: .page) { result in
            switch result {
            case .success(let value):
                let text = String(describing: value)
                if text != "nil", text != "<null>" { print("[結果] \(text)") }
            case .failure(let error):
                let info = (error as NSError).userInfo
                let detail = [info["WKJavaScriptExceptionMessage"], info["WKJavaScriptExceptionLineNumber"]].compactMap { $0 }.map { "\($0)" }.joined(separator: " 行 ")
                note("[道具] 文を動かせなかった: \(detail.isEmpty ? error.localizedDescription : detail)")
            }
            shoot()
        }
    }

    // MARK: - 文の中からの頼みごと

    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage, replyHandler: @escaping (Any?, String?) -> Void) {
        guard let body = message.body as? [String: Any] else { return replyHandler(nil, "形が正しくない") }
        if let path = body["menu"] as? String {
            return replyHandler(press(path), nil)
        }
        if body["menus"] != nil {
            var lines: [String] = []
            if let bar = NSApp.mainMenu { dump(bar, "", &lines) }
            return replyHandler(lines.joined(separator: "\n"), nil)
        }
        if let pick = body["pick"] as? [String: String] {
            for (kind, path) in pick { picks[kind] = path }
            return replyHandler(true, nil)
        }
        if let path = body["open"] as? String {
            core.open([path])
            return replyHandler(true, nil)
        }
        if let key = body["key"] as? String {
            return replyHandler(sendKey(key, code: body["code"] as? Int ?? 0, mods: body["mods"] as? [String] ?? []), nil)
        }
        if body["quit"] != nil {
            return core.flush { replyHandler(true, nil) }
        }
        if body["clipboard"] != nil {
            return replyHandler(["text": board.string(forType: .string) ?? "", "html": board.string(forType: .html) ?? ""], nil)
        }
        replyHandler(nil, "知らない頼みごと")
    }

    /// メニューバーの項目を、名前の道筋（"ファイル>新しいタブ"）で探して押す
    func press(_ path: String) -> String {
        var menu = NSApp.mainMenu
        var found: NSMenuItem?
        for name in path.split(separator: ">").map(String.init) {
            found = menu?.items.first { item in
                item.title == name || (item.submenu?.title == name)
            }
            menu = found?.submenu
        }
        guard let item = found, let action = item.action else { return "見つからない: \(path)" }
        if let target = item.target as? NSMenuItemValidation, !target.validateMenuItem(item) { return "押せない: \(path)" }
        // 相手の決まっていない項目（取り消す、コピーなど）は、本物と同じに、字を打っている所から順に渡す
        let sent = item.target == nil
            ? (controller.window?.firstResponder?.tryToPerform(action, with: item) ?? false)
            : NSApp.sendAction(action, to: item.target, from: item)
        return sent ? "押した: \(path)" : "届かなかった: \(path)"
    }

    func dump(_ menu: NSMenu, _ indent: String, _ lines: inout [String]) {
        for item in menu.items where !item.isSeparatorItem {
            var key = ""
            if !item.keyEquivalent.isEmpty {
                let m = item.keyEquivalentModifierMask
                let name: String
                switch item.keyEquivalent {
                case "\t": name = "⇥"
                case "\r": name = "↩"
                default: name = item.keyEquivalent.uppercased()
                }
                key = "  " + (m.contains(.control) ? "⌃" : "") + (m.contains(.option) ? "⌥" : "") + (m.contains(.shift) ? "⇧" : "") + (m.contains(.command) ? "⌘" : "") + name
            }
            let title = item.title.isEmpty ? (item.submenu?.title ?? "") : item.title
            lines.append(indent + title + key)
            if let sub = item.submenu { dump(sub, indent + "  ", &lines) }
        }
    }

    /// キーを押したことにする。本物と同じ順（先に画面、画面が受けなければメニュー）で届くように、ウィンドウの入口に渡す
    func sendKey(_ key: String, code: Int, mods: [String]) -> String {
        guard let window = controller.window else { return "ウィンドウが無い" }
        var mask: NSEvent.ModifierFlags = []
        for m in mods {
            switch m {
            case "cmd": mask.insert(.command)
            case "shift": mask.insert(.shift)
            case "ctrl": mask.insert(.control)
            case "alt": mask.insert(.option)
            default: break
            }
        }
        let typed = mask.contains(.shift) ? key.uppercased() : key
        guard let event = NSEvent.keyEvent(with: .keyDown, location: .zero, modifierFlags: mask, timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: window.windowNumber, context: nil, characters: typed, charactersIgnoringModifiers: key, isARepeat: false, keyCode: UInt16(code)) else { return "キーを作れなかった" }
        window.makeFirstResponder(controller.contentWebView)
        if window.performKeyEquivalent(with: event) { return "ウィンドウが受けた" }
        if NSApp.mainMenu?.performKeyEquivalent(with: event) == true { return "メニューが受けた" }
        return "どこも受けなかった"
    }

    // MARK: - 絵

    /// ウィンドウの全体を絵にする。殻（赤・黄・緑の丸）の絵に、画面の絵を重ねる
    func snapshot() {
        guard let window = controller.window, let frame = window.contentView?.superview, let rep = frame.bitmapImageRepForCachingDisplay(in: frame.bounds) else { die("絵にできなかった") }
        frame.cacheDisplay(in: frame.bounds, to: rep)
        let shell = NSImage(size: frame.bounds.size)
        shell.addRepresentation(rep)
        let size = frame.bounds.size
        let view = controller.contentWebView
        view.takeSnapshot(with: nil) { image, _ in
            let scale: CGFloat = 2
            guard let out = NSBitmapImageRep(bitmapDataPlanes: nil, pixelsWide: Int(size.width * scale), pixelsHigh: Int(size.height * scale), bitsPerSample: 8, samplesPerPixel: 4, hasAlpha: true, isPlanar: false, colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0) else { die("絵にできなかった") }
            out.size = size
            NSGraphicsContext.saveGraphicsState()
            NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep: out)
            shell.draw(in: NSRect(origin: .zero, size: size))
            if let image { image.draw(in: view.convert(view.bounds, to: nil)) }
            // 赤・黄・緑の丸は、画面の絵の上に来るので、殻から切り出して重ね直す
            if let close = window.standardWindowButton(.closeButton), let zoom = window.standardWindowButton(.zoomButton) {
                let a = close.convert(close.bounds, to: nil)
                let b = zoom.convert(zoom.bounds, to: nil)
                let lights = a.union(b).insetBy(dx: -2, dy: -2)
                shell.draw(in: lights, from: lights, operation: .sourceOver, fraction: 1)
                print("[丸] 左 \(Int(a.minX)) 右 \(Int(b.maxX)) 上から \(Int(size.height - a.maxY))〜\(Int(size.height - a.minY))")
            }
            NSGraphicsContext.restoreGraphicsState()
            writePNG(out)
            self.core.shutdown()
            exit(0)
        }
    }
}

let app = NSApplication.shared
app.setActivationPolicy(.accessory)
let pageRunner = PageRunner()
let shellRunner = ShellRunner()
if let html = options["--html"] {
    pageRunner.start(html)
    DispatchQueue.main.asyncAfter(deadline: .now() + limit) { die("時間切れ") }
} else {
    shellRunner.start()
}
app.run()
