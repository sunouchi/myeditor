// myeditor の Mac のアプリの入口。
//   MyEditor                     ふつうに開く
//   MyEditor --self-check        入れたものがそろっているかだけを見て終わる
//   MyEditor --home <フォルダ>   ~ の代わりに、そのフォルダを使う（試すとき。持ち主の下書きと設定に触らない）
//   MyEditor --home <フォルダ> --front   試すときも、ウィンドウを前に出す（マウスで確かめるとき）

import AppKit
import EditorKit

let arguments = CommandLine.arguments
if arguments.contains("--self-check") {
    let result = EditorCore.bundled().selfCheck()
    for line in result.lines { print(line) }
    exit(result.ok ? 0 : 1)
}

var home: URL?
if let i = arguments.firstIndex(of: "--home"), i + 1 < arguments.count {
    home = URL(fileURLWithPath: arguments[i + 1], isDirectory: true)
}

let app = NSApplication.shared
let delegate = AppDelegate(home: home, front: arguments.contains("--front"))
app.delegate = delegate
app.setActivationPolicy(.regular)
app.run()
