// アプリの始まりと終わり。

import AppKit

public final class AppDelegate: NSObject, NSApplicationDelegate {
    private let home: URL?
    private let front: Bool
    private var core: EditorCore?
    private var controller: MainWindowController?
    /// ウィンドウができる前に、Finder から渡されたファイル
    private var early: [String] = []
    private var flushed = false

    /// home は、~ の代わりに使うフォルダ。試すときだけ渡す（持ち主の下書きと設定に触らないで動かせる）。
    /// front は、試しの起動でもウィンドウを前に出すかどうか
    public init(home: URL? = nil, front: Bool = false) {
        self.home = home
        self.front = front
    }

    /// 打った字を、Mac が書き換えないようにする（引用符やダッシュの置き換え、つづりの自動の直し、文字の置き換えを止める）。
    /// 画面を描く部品（WebKit）は、これらの設定が無いとき、Mac の全体の設定に従う。書いた字をそのまま残すエディターなので、止めておく
    public static func keepTypedText() {
        UserDefaults.standard.register(defaults: [
            "WebAutomaticQuoteSubstitutionEnabled": false,
            "WebAutomaticDashSubstitutionEnabled": false,
            "WebAutomaticSpellingCorrectionEnabled": false,
            "WebAutomaticTextReplacementEnabled": false,
            "WebContinuousSpellCheckingEnabled": false,
        ])
    }

    public func applicationWillFinishLaunching(_ notification: Notification) {
        Self.keepTypedText()
        // ウィンドウは 1 枚だけ。Mac のウィンドウのタブは使わない（タブは、画面の中にある）
        NSWindow.allowsAutomaticWindowTabbing = false
    }

    public func applicationDidFinishLaunching(_ notification: Notification) {
        let core = EditorCore.bundled(files: home.map { Files(home: $0) } ?? Files())
        core.ephemeral = home != nil
        self.core = core
        let controller = MainWindowController(core: core, remember: home == nil)
        self.controller = controller
        controller.showWindow(nil)
        // 試しの起動では、持ち主がいま使っているアプリから、前面を奪わない（頼まれたときは別）
        if home == nil || front { NSApp.activate(ignoringOtherApps: true) }
        core.open(early)
        early = []
    }

    /// Finder で「このアプリケーションで開く」を選んだとき、Dock のアイコンにファイルを落としたとき
    public func application(_ application: NSApplication, open urls: [URL]) {
        let paths = urls.filter(\.isFileURL).map(\.path)
        guard let core else {
            early += paths
            return
        }
        core.open(paths)
        controller?.window?.makeKeyAndOrderFront(nil)
    }

    public func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool {
        true
    }

    public func applicationShouldTerminate(_ sender: NSApplication) -> NSApplication.TerminateReply {
        guard let core, !flushed else { return .terminateNow }
        // 終える前に、書きかけをファイルに残す
        core.flush {
            self.flushed = true
            NSApp.reply(toApplicationShouldTerminate: true)
        }
        return .terminateLater
    }

    public func applicationSupportsSecureRestorableState(_ app: NSApplication) -> Bool {
        true
    }
}
