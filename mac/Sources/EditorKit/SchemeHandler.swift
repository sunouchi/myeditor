// 画面のファイル（myeditor://app/…）を、アプリの中から画面に渡す。

import Foundation
import WebKit

let mimeTypes: [String: String] = [
    "html": "text/html; charset=utf-8",
    "js": "text/javascript; charset=utf-8",
    "css": "text/css; charset=utf-8",
    "json": "application/json; charset=utf-8",
    "svg": "image/svg+xml",
    "png": "image/png",
]

final class EditorSchemeHandler: NSObject, WKURLSchemeHandler {
    private let appDir: URL
    private var live = Set<ObjectIdentifier>()

    init(appDir: URL) {
        self.appDir = appDir
    }

    func webView(_ webView: WKWebView, start task: WKURLSchemeTask) {
        let id = ObjectIdentifier(task)
        live.insert(id)
        let url = task.request.url
        let appDir = self.appDir
        DispatchQueue.global(qos: .userInitiated).async { [weak self] in
            let found = url.flatMap { Self.load($0, appDir: appDir) }
            DispatchQueue.main.async {
                guard let self, self.live.remove(id) != nil, let url else { return }
                var headers = ["Cache-Control": "no-store", "X-Content-Type-Options": "nosniff"]
                guard let found else {
                    if let r = HTTPURLResponse(url: url, statusCode: 404, httpVersion: "HTTP/1.1", headerFields: headers) { task.didReceive(r) }
                    task.didReceive(Data())
                    task.didFinish()
                    return
                }
                headers["Content-Type"] = found.type
                headers["Content-Length"] = String(found.data.count)
                if let r = HTTPURLResponse(url: url, statusCode: 200, httpVersion: "HTTP/1.1", headerFields: headers) { task.didReceive(r) }
                task.didReceive(found.data)
                task.didFinish()
            }
        }
    }

    func webView(_ webView: WKWebView, stop task: WKURLSchemeTask) {
        live.remove(ObjectIdentifier(task))
    }

    /// 渡してよいファイルか。画面を作っているファイル（index.html、style.css、src/、vendor/）だけを渡す
    static func allowed(_ path: String) -> Bool {
        let parts = path.split(separator: "/", omittingEmptySubsequences: false)
        if parts.contains(where: { $0.isEmpty || $0 == ".." || $0.hasPrefix(".") }) { return false }
        return path == "index.html" || path == "style.css" || path.hasPrefix("src/") || path.hasPrefix("vendor/")
    }

    static func load(_ url: URL, appDir: URL) -> (data: Data, type: String)? {
        guard url.host == "app" else { return nil }
        var path = url.path
        while path.hasPrefix("/") { path.removeFirst() }
        if path.isEmpty { path = "index.html" }
        guard allowed(path) else { return nil }
        let ext = (path as NSString).pathExtension.lowercased()
        guard let data = FileManager.default.contents(atPath: appDir.appendingPathComponent(path).path) else { return nil }
        return (data, mimeTypes[ext] ?? "application/octet-stream")
    }
}
