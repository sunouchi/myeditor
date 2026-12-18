// メニューの組み立てと、画面のファイルを渡してよいかの試験。

import AppKit
import XCTest
@testable import EditorKit

final class MenuTests: XCTestCase {
    func test_割り当ての文字を_メニューのキーにする() {
        let d = MenuBuilder.key("Command+Shift+D")
        XCTAssertEqual(d?.key, "d")
        XCTAssertEqual(d?.mask, [.command, .shift])

        let tab = MenuBuilder.key("Control+Tab")
        XCTAssertEqual(tab?.key, "\t")
        XCTAssertEqual(tab?.mask, [.control])

        let comma = MenuBuilder.key("Command+,")
        XCTAssertEqual(comma?.key, ",")
        XCTAssertEqual(comma?.mask, [.command])

        XCTAssertEqual(MenuBuilder.key("Alt+Command+Return")?.key, "\r")
        XCTAssertEqual(MenuBuilder.key("Alt+Command+Return")?.mask, [.command, .option])
        XCTAssertEqual(MenuBuilder.key("Command+F5")?.key, String(UnicodeScalar(NSF5FunctionKey)!))
    }

    func test_読めない割り当ては_キーにしない() {
        XCTAssertNil(MenuBuilder.key(""))
        XCTAssertNil(MenuBuilder.key("Command+"))
        XCTAssertNil(MenuBuilder.key("Hyper+D"))
        XCTAssertNil(MenuBuilder.key("Command+Home"))
    }

    func test_メニューバーは_アプリのメニューを先頭に置く() {
        let builder = MenuBuilder(appName: "myeditor")
        let bar = builder.mainMenu([
            ["label": "ファイル", "submenu": [["label": "新しいタブ", "id": 0, "accelerator": "Command+T"], ["type": "separator"], ["label": "閉じる", "id": 1]]],
            ["role": "appMenu", "submenu": [["label": "設定…", "id": 2, "accelerator": "Command+,"]]],
            ["role": "editMenu"],
            ["label": "ウインドウ", "submenu": [["role": "minimize"], ["role": "zoom"], ["role": "togglefullscreen"]]],
        ])
        XCTAssertEqual(bar.items.compactMap { $0.submenu?.title }, ["myeditor", "ファイル", "編集", "ウインドウ"])

        let appItems = bar.items[0].submenu!.items.filter { !$0.isSeparatorItem }.map(\.title)
        XCTAssertEqual(appItems, ["myeditor について", "設定…", "myeditor を隠す", "ほかを隠す", "すべてを表示", "myeditor を終了"])

        let file = bar.items[1].submenu!
        XCTAssertEqual(file.items.map(\.title), ["新しいタブ", "", "閉じる"])
        XCTAssertEqual(file.items[0].keyEquivalent, "t")
        XCTAssertEqual(file.items[0].keyEquivalentModifierMask, [.command])
        XCTAssertTrue(file.items[1].isSeparatorItem)

        let edit = bar.items[2].submenu!.items.filter { !$0.isSeparatorItem }.map(\.title)
        XCTAssertEqual(edit, ["取り消す", "やり直す", "カット", "コピー", "ペースト", "すべてを選択"])

        XCTAssertEqual(builder.windowsMenu(in: bar)?.title, "ウインドウ")
    }

    func test_ひな形にアプリのメニューが無くても_終了は付く() {
        let bar = MenuBuilder(appName: "myeditor").defaultMenu()
        XCTAssertEqual(bar.items.compactMap { $0.submenu?.title }, ["myeditor", "編集", "ウインドウ"])
        XCTAssertEqual(bar.items[0].submenu?.items.last?.keyEquivalent, "q")
    }

    func test_押された項目の番号が届く() {
        let builder = MenuBuilder(appName: "myeditor")
        var picked: [Int] = []
        builder.onPick = { picked.append($0) }
        let bar = builder.mainMenu([["label": "書く", "submenu": [["label": "日付", "id": 7], ["label": "押せない", "id": 8, "enabled": false]]]])
        let menu = bar.items[1].submenu!
        let date = menu.items[0]
        _ = (date.target as AnyObject).perform(date.action!, with: date)
        XCTAssertEqual(picked, [7])
        let off = menu.items[1]
        XCTAssertEqual((off.target as? NSMenuItemValidation)?.validateMenuItem(off), false)
        XCTAssertEqual((date.target as? NSMenuItemValidation)?.validateMenuItem(date), true)
    }

    func test_画面のファイルだけを渡す() {
        XCTAssertTrue(EditorSchemeHandler.allowed("index.html"))
        XCTAssertTrue(EditorSchemeHandler.allowed("style.css"))
        XCTAssertTrue(EditorSchemeHandler.allowed("src/main.js"))
        XCTAssertTrue(EditorSchemeHandler.allowed("vendor/codemirror.js"))
        XCTAssertFalse(EditorSchemeHandler.allowed("src/../../secret.txt"))
        XCTAssertFalse(EditorSchemeHandler.allowed(".env"))
        XCTAssertFalse(EditorSchemeHandler.allowed("src/.hidden.js"))
        XCTAssertFalse(EditorSchemeHandler.allowed("notes.md"))
        XCTAssertFalse(EditorSchemeHandler.allowed("src//main.js"))
    }
}
