// ファイルの読み書きの試験。どれも、その場で作った一時フォルダの中だけを使う。

import XCTest
@testable import EditorKit

final class FilesTests: XCTestCase {
    private var home: URL!
    private var files: Files!

    override func setUpWithError() throws {
        home = FileManager.default.temporaryDirectory.appendingPathComponent("myeditor-test-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: home, withIntermediateDirectories: true)
        files = Files(home: home)
    }

    override func tearDownWithError() throws {
        try? FileManager.default.removeItem(at: home)
    }

    private func code(_ work: () throws -> Void) -> String {
        do {
            try work()
            return "失敗しなかった"
        } catch let failure as FileFailure {
            return failure.code
        } catch {
            return "別の失敗: \(error)"
        }
    }

    func test_チルダで始まる場所は_渡したホームの中になる() throws {
        XCTAssertEqual(try files.resolve("~/Documents/メモ.md").path, home.appendingPathComponent("Documents/メモ.md").standardizedFileURL.path)
        XCTAssertEqual(try files.resolve("~").path, home.standardizedFileURL.path)
        XCTAssertEqual(try files.resolve("/tmp/a.txt").path, URL(fileURLWithPath: "/tmp/a.txt").standardizedFileURL.path)
    }

    func test_スラッシュでもチルダでも始まらない場所は_受けない() {
        XCTAssertEqual(code { _ = try files.resolve("メモ.md") }, "EINVAL")
        XCTAssertEqual(code { _ = try files.resolve("") }, "EINVAL")
    }

    func test_書いたものを_そのまま読める() throws {
        try files.mkdir("~/下書き", recursive: true)
        try files.writeFile("~/下書き/買い物.md", "- りんご\n- 牛乳\n")
        XCTAssertEqual(try files.readFile("~/下書き/買い物.md"), "- りんご\n- 牛乳\n")
        try files.writeFile("~/下書き/買い物.md", "- りんご\n")
        XCTAssertEqual(try files.readFile("~/下書き/買い物.md"), "- りんご\n")
    }

    func test_無いファイルを読むと_ENOENT() {
        XCTAssertEqual(code { _ = try files.readFile("~/どこにも無い.md") }, "ENOENT")
        XCTAssertEqual(code { _ = try files.stat("~/どこにも無い.md") }, "ENOENT")
        XCTAssertEqual(code { _ = try files.realpath("~/どこにも無い.md") }, "ENOENT")
    }

    func test_無いフォルダの中には_書けない() {
        XCTAssertEqual(code { try files.writeFile("~/無いフォルダ/a.md", "あ") }, "ENOENT")
    }

    func test_フォルダを_ファイルとして読むと_失敗する() throws {
        try files.mkdir("~/フォルダ", recursive: false)
        XCTAssertNotEqual(code { _ = try files.readFile("~/フォルダ") }, "失敗しなかった")
    }

    func test_失敗の文は_符号で始まる() {
        do {
            _ = try files.readFile("~/どこにも無い.md")
            XCTFail("失敗するはず")
        } catch let failure as FileFailure {
            XCTAssertTrue(failure.message.hasPrefix("ENOENT: "))
        } catch {
            XCTFail("別の失敗: \(error)")
        }
    }

    func test_あるかどうかと_種類と_書き換わった時刻() throws {
        XCTAssertFalse(try files.exists("~/a.md"))
        try files.writeFile("~/a.md", "あ")
        XCTAssertTrue(try files.exists("~/a.md"))
        let stat = try files.stat("~/a.md")
        XCTAssertEqual(stat["isFile"] as? Bool, true)
        XCTAssertEqual(stat["isDirectory"] as? Bool, false)
        XCTAssertEqual(stat["size"] as? Double, 3)
        let first = try XCTUnwrap(stat["mtimeMs"] as? Double)
        XCTAssertGreaterThan(first, 1_600_000_000_000)
        // 書き換えていなければ、何度見ても同じ値（画面の側は、この値が変わったかで、ほかのアプリの書き換えを見分ける）
        XCTAssertEqual(try files.stat("~/a.md")["mtimeMs"] as? Double, first)
        XCTAssertEqual(try files.stat("~")["isDirectory"] as? Bool, true)
    }

    func test_フォルダは_途中も含めて作れる() throws {
        try files.mkdir("~/a/b/c", recursive: true)
        XCTAssertEqual(try files.stat("~/a/b/c")["isDirectory"] as? Bool, true)
        // もうあっても、失敗しない
        try files.mkdir("~/a/b/c", recursive: true)
        XCTAssertEqual(code { try files.mkdir("~/x/y", recursive: false) }, "ENOENT")
    }

    func test_本当の場所は_リンクをたどる() throws {
        try files.writeFile("~/本物.md", "あ")
        try FileManager.default.createSymbolicLink(at: home.appendingPathComponent("リンク.md"), withDestinationURL: home.appendingPathComponent("本物.md"))
        XCTAssertEqual(try files.realpath("~/リンク.md"), try files.realpath("~/本物.md"))
    }

    func test_リンクに書くと_リンクの先が書き換わる() throws {
        try files.writeFile("~/本物.md", "前")
        try FileManager.default.createSymbolicLink(at: home.appendingPathComponent("リンク.md"), withDestinationURL: home.appendingPathComponent("本物.md"))
        try files.writeFile("~/リンク.md", "後")
        XCTAssertEqual(try files.readFile("~/本物.md"), "後")
        let attributes = try FileManager.default.attributesOfItem(atPath: home.appendingPathComponent("リンク.md").path)
        XCTAssertEqual(attributes[.type] as? FileAttributeType, .typeSymbolicLink)
    }

    func test_UTF8_として読めない所は_置き換えの字になる() throws {
        try Data([0x41, 0xFF, 0x42]).write(to: home.appendingPathComponent("壊れた.txt"))
        XCTAssertEqual(try files.readFile("~/壊れた.txt"), "A\u{FFFD}B")
    }
}
