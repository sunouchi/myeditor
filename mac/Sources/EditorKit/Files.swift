// Mac のファイルの読み書き。
// 画面の側（app/src/store.js）は、失敗の文の先頭の符号（"ENOENT: …" の ENOENT）で原因を見分ける。
// ここは、どの失敗もその形にして返す。

import Foundation

/// 画面に返す失敗。code は ENOENT などの符号
public struct FileFailure: Error, Equatable {
    public let code: String
    public let detail: String

    public init(code: String, detail: String) {
        self.code = code
        self.detail = detail
    }

    public var message: String { code + ": " + detail }
}

public struct Files {
    /// ~ を置き換える先。確かめるための道具は、ここに試し用のフォルダを渡す
    public let home: URL

    public init(home: URL = FileManager.default.homeDirectoryForCurrentUser) {
        self.home = home
    }

    /// 画面から来た場所を、Mac の上の場所にする。~ で始まる書き方と、/ で始まる書き方だけを受ける
    public func resolve(_ path: String) throws -> URL {
        if path == "~" { return home.standardizedFileURL }
        if path.hasPrefix("~/") { return home.appendingPathComponent(String(path.dropFirst(2))).standardizedFileURL }
        guard path.hasPrefix("/") else { throw FileFailure(code: "EINVAL", detail: "場所は / か ~ で始める") }
        return URL(fileURLWithPath: path).standardizedFileURL
    }

    /// 中身を文字で読む。UTF-8 として読めない所は、置き換えの字（U+FFFD）になる
    public func readFile(_ path: String) throws -> String {
        let url = try resolve(path)
        do {
            return String(decoding: try Data(contentsOf: url), as: UTF8.self)
        } catch {
            throw Self.failure(error)
        }
    }

    /// 中身を書く。ファイルが無ければ作る。リンクなら、リンクの先に書く（別のファイルに置き換えない）
    public func writeFile(_ path: String, _ text: String) throws {
        let url = try resolve(path)
        do {
            try Data(text.utf8).write(to: url)
        } catch {
            throw Self.failure(error)
        }
    }

    /// 最後に書き換わった時刻（1970 年からのミリ秒）と、大きさ・種類。リンクは、たどった先を見る
    public func stat(_ path: String) throws -> [String: Any] {
        let url = try resolve(path)
        var st = Darwin.stat()
        guard fstatat(AT_FDCWD, url.path, &st, 0) == 0 else { throw Self.failure(errno: errno) }
        let ms = Double(st.st_mtimespec.tv_sec) * 1000 + Double(st.st_mtimespec.tv_nsec) / 1_000_000
        let kind = st.st_mode & S_IFMT
        return ["mtimeMs": ms, "size": Double(st.st_size), "isFile": kind == S_IFREG, "isDirectory": kind == S_IFDIR]
    }

    public func exists(_ path: String) throws -> Bool {
        let url = try resolve(path)
        var st = Darwin.stat()
        return fstatat(AT_FDCWD, url.path, &st, 0) == 0
    }

    public func mkdir(_ path: String, recursive: Bool) throws {
        let url = try resolve(path)
        do {
            try FileManager.default.createDirectory(at: url, withIntermediateDirectories: recursive)
        } catch {
            throw Self.failure(error)
        }
    }

    /// リンクをたどった、本当の場所。ファイルが無ければ ENOENT
    public func realpath(_ path: String) throws -> String {
        let url = try resolve(path)
        guard let real = Darwin.realpath(url.path, nil) else { throw Self.failure(errno: errno) }
        defer { free(real) }
        return String(cString: real)
    }

    /// ごみ箱へ移す（消さない）
    public func trash(_ path: String) throws {
        let url = try resolve(path)
        do {
            try FileManager.default.trashItem(at: url, resultingItemURL: nil)
        } catch {
            throw Self.failure(error)
        }
    }

    // MARK: - 失敗の形をそろえる

    private static let names: [Int32: String] = [
        EPERM: "EPERM", ENOENT: "ENOENT", EIO: "EIO", EACCES: "EACCES", EEXIST: "EEXIST", ENOTDIR: "ENOTDIR",
        EISDIR: "EISDIR", EINVAL: "EINVAL", EFBIG: "EFBIG", ENOSPC: "ENOSPC", EROFS: "EROFS",
        ENAMETOOLONG: "ENAMETOOLONG", ENOTEMPTY: "ENOTEMPTY", ELOOP: "ELOOP", EBUSY: "EBUSY",
    ]

    static func failure(errno code: Int32) -> FileFailure {
        FileFailure(code: names[code] ?? "EIO", detail: String(cString: strerror(code)))
    }

    static func failure(_ error: Error) -> FileFailure {
        if let known = error as? FileFailure { return known }
        let ns = error as NSError
        if ns.domain == NSPOSIXErrorDomain { return failure(errno: Int32(ns.code)) }
        if let under = ns.userInfo[NSUnderlyingErrorKey] as? NSError, under.domain == NSPOSIXErrorDomain {
            return failure(errno: Int32(under.code))
        }
        if ns.domain == NSCocoaErrorDomain {
            switch ns.code {
            case NSFileNoSuchFileError, NSFileReadNoSuchFileError: return failure(errno: ENOENT)
            case NSFileReadNoPermissionError, NSFileWriteNoPermissionError: return failure(errno: EACCES)
            case NSFileWriteOutOfSpaceError: return failure(errno: ENOSPC)
            case NSFileWriteVolumeReadOnlyError: return failure(errno: EROFS)
            case NSFileWriteFileExistsError: return failure(errno: EEXIST)
            case NSFileReadTooLargeError: return failure(errno: EFBIG)
            default: break
            }
        }
        return FileFailure(code: "EIO", detail: ns.localizedDescription)
    }
}
