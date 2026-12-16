// Day todo: a small native macOS app around index.html, styles.css and app.js.
// The page is served from the app bundle through the app:// scheme so its saved data
// (localStorage) has a stable home. shim.js connects the page to the native features below:
// notifications, menu bar item, Dock badge, menus and Companion Mode.
import Cocoa
import UserNotifications
import WebKit

final class Files: NSObject, WKURLSchemeHandler {
    let root: URL
    init(root: URL) { self.root = root }
    func webView(_ webView: WKWebView, start task: WKURLSchemeTask) {
        guard let url = task.request.url else { return }
        var path = url.path.isEmpty || url.path == "/" ? "/index.html" : url.path
        if path.contains("..") { path = "/index.html" }
        let file = root.appendingPathComponent(String(path.dropFirst()))
        guard let data = try? Data(contentsOf: file) else {
            task.didFailWithError(NSError(domain: NSURLErrorDomain, code: NSURLErrorFileDoesNotExist)); return
        }
        let types = ["html": "text/html", "css": "text/css", "js": "text/javascript"]
        let mime = types[file.pathExtension] ?? "application/octet-stream"
        task.didReceive(HTTPURLResponse(url: url, statusCode: 200, httpVersion: "HTTP/1.1",
            headerFields: ["Content-Type": mime + "; charset=utf-8", "Content-Length": String(data.count),
                           // Only the app's own files may run or load, and the page can't send data anywhere
                           "Content-Security-Policy": "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; base-uri 'none'; form-action 'none'"])!)
        task.didReceive(data)
        task.didFinish()
    }
    func webView(_ webView: WKWebView, stop task: WKURLSchemeTask) {}
}

/// Remembers the last mouse press, which AppKit needs to start a window drag.
final class WebView: WKWebView {
    var lastPress: NSEvent?
    override func mouseDown(with event: NSEvent) { lastPress = event; super.mouseDown(with: event) }
    override func acceptsFirstMouse(for event: NSEvent?) -> Bool { true }
}

final class CompanionWindow: NSWindow {
    override var canBecomeKey: Bool { true }
    override var canBecomeMain: Bool { true }
}

final class AppDelegate: NSObject, NSApplicationDelegate, NSWindowDelegate, WKNavigationDelegate, WKUIDelegate,
                         WKScriptMessageHandlerWithReply, UNUserNotificationCenterDelegate {
    var web: WebView!
    var full: NSWindow!
    var mini: CompanionWindow!
    var isMini = false
    var tray: NSStatusItem?
    var pointerTimer: Timer?
    var lastPointer = NSPoint.zero
    var loaded = false
    var filesToImport: [URL] = []
    var activity: NSObjectProtocol?
    var current: NSWindow { isMini ? mini : full }

    func applicationDidFinishLaunching(_ note: Notification) {
        // Without this, macOS naps the app when its window is closed and reminders stop
        activity = ProcessInfo.processInfo.beginActivity(options: .userInitiatedAllowingIdleSystemSleep, reason: "Task reminders")
        UNUserNotificationCenter.current().delegate = self

        let conf = WKWebViewConfiguration()
        conf.websiteDataStore = .default()
        conf.mediaTypesRequiringUserActionForPlayback = []
        if #available(macOS 14.0, *) { conf.preferences.inactiveSchedulingPolicy = .none }
        conf.setURLSchemeHandler(Files(root: Bundle.main.resourceURL!.appendingPathComponent("web")), forURLScheme: "app")
        let shim = try! String(contentsOf: Bundle.main.url(forResource: "shim", withExtension: "js")!, encoding: .utf8)
        conf.userContentController.addUserScript(WKUserScript(source: shim, injectionTime: .atDocumentStart, forMainFrameOnly: true))
        conf.userContentController.addScriptMessageHandler(self, contentWorld: .page, name: "native")
        web = WebView(frame: .zero, configuration: conf)
        web.navigationDelegate = self
        web.uiDelegate = self
        web.setValue(false, forKey: "drawsBackground")
        web.autoresizingMask = [.width, .height]

        full = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 900, height: 620),
                        styleMask: [.titled, .closable, .miniaturizable, .resizable, .fullSizeContentView],
                        backing: .buffered, defer: false)
        full.title = "Day todo"
        full.titleVisibility = .hidden
        full.titlebarAppearsTransparent = true
        full.isReleasedWhenClosed = false
        full.minSize = NSSize(width: 680, height: 440)
        full.delegate = self
        let glass = NSVisualEffectView()
        glass.material = .sidebar
        full.contentView = glass
        full.setFrameAutosaveName("DayTodoMain")
        if !full.setFrameUsingName("DayTodoMain") { full.center() }

        mini = CompanionWindow(contentRect: NSRect(x: 0, y: 0, width: 300, height: 460),
                               styleMask: [.borderless], backing: .buffered, defer: false)
        mini.title = "Day todo companion"
        mini.isReleasedWhenClosed = false
        mini.isOpaque = false
        mini.backgroundColor = .clear
        mini.hasShadow = false
        mini.level = .floating
        mini.collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary]

        attach(to: glass)
        setMenu([])
        web.load(URLRequest(url: URL(string: "app://daytodo/index.html")!))
        // The page picks the window (full or companion) once it has loaded
    }

    // MARK: Windows

    func attach(to view: NSView) {
        web.removeFromSuperview()
        web.frame = view.bounds
        view.addSubview(web)
    }

    func setView(_ toMini: Bool) {
        let target: NSWindow = toMini ? mini : full, other: NSWindow = toMini ? full : mini
        let first = !target.isVisible && !other.isVisible
        if web.window !== target { attach(to: target.contentView!) }
        let switched = isMini != toMini
        isMini = toMini
        other.orderOut(nil)
        pointerTimer?.invalidate(); pointerTimer = nil
        if toMini {
            pointerTimer = Timer.scheduledTimer(withTimeInterval: 0.05, repeats: true) { [weak self] _ in self?.reportPointer() }
        }
        if switched || first { showWindow() }
        placeTrafficLights()
    }

    @objc func showWindow() {
        NSApp.activate(ignoringOtherApps: true)
        current.makeKeyAndOrderFront(nil)
        placeTrafficLights()
    }

    func reportPointer() {
        let p = NSEvent.mouseLocation
        guard p != lastPointer, mini.isVisible else { return }
        let wasInside = mini.frame.contains(lastPointer)
        lastPointer = p
        guard wasInside || mini.frame.contains(p) else { return }
        web.evaluateJavaScript("__native.pointer(\(p.x - mini.frame.minX), \(mini.frame.maxY - p.y))")
    }

    /// Centers the close, minimize and zoom buttons in the page's 52 pt toolbar.
    func placeTrafficLights() {
        guard !full.styleMask.contains(.fullScreen),
              let close = full.standardWindowButton(.closeButton),
              let bar = close.superview?.superview else { return }
        bar.frame = NSRect(x: 0, y: full.frame.height - 52, width: full.frame.width, height: 52)
        for (i, kind) in [NSWindow.ButtonType.closeButton, .miniaturizeButton, .zoomButton].enumerated() {
            guard let b = full.standardWindowButton(kind) else { continue }
            b.setFrameOrigin(NSPoint(x: 18 + CGFloat(i) * 20, y: (52 - b.frame.height) / 2))
        }
    }
    func windowDidResize(_ n: Notification) { placeTrafficLights() }
    func windowDidExitFullScreen(_ n: Notification) { placeTrafficLights() }
    func windowDidBecomeKey(_ n: Notification) { placeTrafficLights() }

    func placeMiniBottomRight() {
        guard let area = (NSScreen.main ?? NSScreen.screens.first)?.visibleFrame else { return }
        mini.setFrameOrigin(NSPoint(x: area.maxX - mini.frame.width - 12, y: area.minY + 12))
    }

    // MARK: Messages from the page

    func userContentController(_ c: WKUserContentController, didReceive message: WKScriptMessage,
                               replyHandler reply: @escaping (Any?, String?) -> Void) {
        guard let body = message.body as? [String: Any], let op = body["op"] as? String else { return reply(nil, "Bad message") }
        let arg = body["arg"]
        let screenTop = NSScreen.screens.first?.frame.maxY ?? 0  // page coordinates count down from the main screen's top
        switch op {
        case "badge": NSApp.dockTile.badgeLabel = arg as? String
        case "show": showWindow()
        case "view": setView(arg as? String == "mini")
        case "drag": if let e = web.lastPress { current.performDrag(with: e) }
        case "zoom": full.performZoom(nil)
        case "place": placeMiniBottomRight()
        case "ignoreMouse": mini.ignoresMouseEvents = arg as? Bool ?? false
        case "getBounds":
            let f = current.frame
            return reply(["x": f.minX, "y": screenTop - f.maxY, "width": f.width, "height": f.height], nil)
        case "setBounds":
            if let b = arg as? [String: Any], let x = b["x"] as? Double, let y = b["y"] as? Double {
                current.setFrameOrigin(NSPoint(x: x, y: screenTop - y - current.frame.height))
                // The saved spot may be on a display that is no longer connected
                if isMini, !NSScreen.screens.contains(where: { $0.visibleFrame.contains(NSPoint(x: mini.frame.midX, y: mini.frame.minY + 60)) }) {
                    placeMiniBottomRight()
                }
            }
        case "menu": setMenu(arg as? [[String: Any]] ?? [])
        case "tray": setTray(arg as? [String: Any] ?? [:])
        case "notify":
            let content = UNMutableNotificationContent()
            content.title = "Day todo"
            content.body = arg as? String ?? ""
            UNUserNotificationCenter.current().add(UNNotificationRequest(identifier: "reminder", content: content, trigger: nil)) { err in
                DispatchQueue.main.async { reply(nil, err?.localizedDescription) }
            }
            return
        case "notifyState":
            UNUserNotificationCenter.current().getNotificationSettings { s in
                let state = s.authorizationStatus == .notDetermined ? "prompt" : s.authorizationStatus == .denied ? "denied" : "granted"
                DispatchQueue.main.async { reply(state, nil) }
            }
            return
        case "notifyRequest":
            UNUserNotificationCenter.current().requestAuthorization(options: [.alert, .sound, .badge]) { ok, err in
                if let err { NSLog("Notifications: %@", err.localizedDescription) }
                DispatchQueue.main.async { reply(ok, nil) }
            }
            return
        case "notifySettings":
            NSWorkspace.shared.open(URL(string: "x-apple.systempreferences:com.apple.Notifications-Settings.extension")!)
        default: return reply(nil, "Unknown call: " + op)
        }
        reply(nil, nil)
    }

    // MARK: Notifications

    func userNotificationCenter(_ c: UNUserNotificationCenter, willPresent n: UNNotification,
                                withCompletionHandler done: @escaping (UNNotificationPresentationOptions) -> Void) { done([.banner, .list]) }
    func userNotificationCenter(_ c: UNUserNotificationCenter, didReceive r: UNNotificationResponse,
                                withCompletionHandler done: @escaping () -> Void) {
        DispatchQueue.main.async { self.showWindow(); done() }
    }

    // MARK: Menus

    @objc func menuClick(_ item: NSMenuItem) {
        if let id = item.representedObject as? String { web.evaluateJavaScript("__native.fire('\(id)')") }
    }

    func pageItem(_ d: [String: Any]) -> NSMenuItem {
        if d["type"] as? String == "separator" { return .separator() }
        let item = NSMenuItem(title: d["label"] as? String ?? "", action: #selector(menuClick(_:)), keyEquivalent: "")
        item.target = self
        item.representedObject = d["id"]
        var flags: NSEvent.ModifierFlags = []
        for part in (d["accelerator"] as? String ?? "").split(separator: "+") {
            switch part {
            case "CmdOrCtrl", "Cmd": flags.insert(.command)
            case "Ctrl": flags.insert(.control)
            case "Shift": flags.insert(.shift)
            case "Alt": flags.insert(.option)
            default: item.keyEquivalent = part.lowercased()
            }
        }
        item.keyEquivalentModifierMask = flags
        return item
    }

    func setMenu(_ page: [[String: Any]]) {
        let main = NSMenu()
        func add(_ title: String, _ items: [NSMenuItem]) {
            let item = NSMenuItem(); let menu = NSMenu(title: title)
            items.forEach { menu.addItem($0) }
            item.submenu = menu; main.addItem(item)
        }
        func mine(_ title: String, _ action: Selector) -> NSMenuItem {
            let i = NSMenuItem(title: title, action: action, keyEquivalent: ""); i.target = self; return i
        }
        add("Day todo", [
            NSMenuItem(title: "About Day todo", action: #selector(NSApplication.orderFrontStandardAboutPanel(_:)), keyEquivalent: ""),
            .separator(),
            NSMenuItem(title: "Hide Day todo", action: #selector(NSApplication.hide(_:)), keyEquivalent: "h"),
            .separator(),
            NSMenuItem(title: "Quit Day todo", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q")])
        for m in page {
            switch m["role"] as? String {
            case "editMenu":
                add("Edit", [
                    NSMenuItem(title: "Undo", action: Selector(("undo:")), keyEquivalent: "z"),
                    NSMenuItem(title: "Redo", action: Selector(("redo:")), keyEquivalent: "Z"),
                    .separator(),
                    NSMenuItem(title: "Cut", action: #selector(NSText.cut(_:)), keyEquivalent: "x"),
                    NSMenuItem(title: "Copy", action: #selector(NSText.copy(_:)), keyEquivalent: "c"),
                    NSMenuItem(title: "Paste", action: #selector(NSText.paste(_:)), keyEquivalent: "v"),
                    NSMenuItem(title: "Select All", action: #selector(NSText.selectAll(_:)), keyEquivalent: "a")])
            case "windowMenu":
                add("Window", [
                    NSMenuItem(title: "Minimize", action: #selector(NSWindow.performMiniaturize(_:)), keyEquivalent: "m"),
                    NSMenuItem(title: "Close", action: #selector(NSWindow.performClose(_:)), keyEquivalent: "w")])
            default:
                var items = (m["submenu"] as? [[String: Any]] ?? []).map(pageItem)
                if m["label"] as? String == "File" {
                    items += [.separator(), mine("Export Tasks…", #selector(exportTasks)), mine("Import Tasks…", #selector(importTasks))]
                }
                add(m["label"] as? String ?? "", items)
            }
        }
        NSApp.mainMenu = main
    }

    func setTray(_ d: [String: Any]) {
        let item = tray ?? NSStatusBar.system.statusItem(withLength: NSStatusItem.variableLength)
        tray = item
        if item.button?.image == nil, let icon = d["icon"] as? String, let comma = icon.firstIndex(of: ","),
           let data = Data(base64Encoded: String(icon[icon.index(after: comma)...])), let image = NSImage(data: data) {
            image.size = NSSize(width: 18, height: 18)
            image.isTemplate = true
            item.button?.image = image
            item.button?.imagePosition = .imageLeading
        }
        item.button?.title = d["title"] as? String ?? ""
        item.button?.toolTip = d["toolTip"] as? String
        let menu = NSMenu()
        (d["menu"] as? [[String: Any]] ?? []).forEach { menu.addItem(pageItem($0)) }
        menu.addItem(.separator())
        menu.addItem(NSMenuItem(title: "Quit Day todo", action: #selector(NSApplication.terminate(_:)), keyEquivalent: ""))
        item.menu = menu
    }

    // MARK: Export and import

    func say(_ title: String, _ text: String) {
        let a = NSAlert(); a.messageText = title; a.informativeText = text; a.runModal()
    }

    @objc func exportTasks() {
        web.evaluateJavaScript("__native.exportTasks()") { text, _ in
            guard let text = text as? String else { return }
            let panel = NSSavePanel()
            panel.nameFieldStringValue = "Day todo tasks.json"
            guard panel.runModal() == .OK, let url = panel.url else { return }
            do { try text.write(to: url, atomically: true, encoding: .utf8) }
            catch { self.say("Could not export", error.localizedDescription) }
        }
    }

    @objc func importTasks() {
        let panel = NSOpenPanel()
        panel.message = "Choose a file made with Export Tasks. Tasks you already have are kept."
        guard panel.runModal() == .OK, let url = panel.url else { return }
        importFile(url, quiet: false)
    }

    func importFile(_ url: URL, quiet: Bool) {
        guard let text = try? String(contentsOf: url, encoding: .utf8) else { return say("Could not import", "The file can't be read.") }
        web.callAsyncJavaScript("return __native.importTasks(text)", arguments: ["text": text], in: nil, in: .page) { result in
            if case .success(let v) = result, v as? Int == -2 {
                return self.say("Could not import", "There is no room left to save these tasks. Your own tasks have not changed.")
            }
            guard case .success(let v) = result, let n = v as? Int, n >= 0 else {
                return self.say("Could not import", "This isn't a file made with Export Tasks.")
            }
            self.web.reload()
            if !quiet { self.say("Import finished", n == 1 ? "1 task was added." : "\(n) tasks were added.") }
        }
    }

    // `open -a "Day todo" tasks.json`, or a file dropped on the Dock icon
    func application(_ app: NSApplication, open urls: [URL]) {
        if loaded { urls.forEach { importFile($0, quiet: true) } } else { filesToImport += urls }
    }

    // MARK: Page and app lifecycle

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        loaded = true
        let files = filesToImport; filesToImport = []
        files.forEach { importFile($0, quiet: true) }
        #if TESTHOOK
        runTest()
        #endif
    }
    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) { webView.reload() }

    // Links to other sites open in the default browser
    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        guard let url = action.request.url, url.scheme != "app" else { return decisionHandler(.allow) }
        if url.scheme == "https" || url.scheme == "http" { NSWorkspace.shared.open(url) }
        decisionHandler(.cancel)
    }

    func applicationShouldTerminateAfterLastWindowClosed(_ app: NSApplication) -> Bool { false }
    func applicationShouldHandleReopen(_ app: NSApplication, hasVisibleWindows: Bool) -> Bool {
        if !hasVisibleWindows { showWindow() }
        return true
    }
}

let app = NSApplication.shared
let delegate = AppDelegate()
app.delegate = delegate
app.setActivationPolicy(.regular)
app.run()
