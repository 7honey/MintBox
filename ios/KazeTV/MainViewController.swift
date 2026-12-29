import UIKit
import WebKit

final class KazeSchemeHandler: NSObject, WKURLSchemeHandler {
    private let appOrigin = "kazetv-app://appassets.kazetv.local"
    private let userAgent = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1"
    private let session: URLSession
    private var activeTasks: [ObjectIdentifier: URLSessionDataTask] = [:]
    private let lock = NSLock()

    override init() {
        let cfg = URLSessionConfiguration.default
        cfg.timeoutIntervalForRequest = 15
        self.session = URLSession(configuration: cfg, delegate: TrustAllSessionDelegate(), delegateQueue: nil)
        super.init()
    }

    func webView(_ webView: WKWebView, start urlSchemeTask: WKURLSchemeTask) {
        guard let url = urlSchemeTask.request.url else {
            finishWithError(urlSchemeTask, status: 400)
            return
        }

        let path = url.path.isEmpty || url.path == "/" ? "/index.html" : url.path

        if path == "/__proxy_image__" {
            let comps = URLComponents(url: url, resolvingAgainstBaseURL: false)
            let rawUrl = comps?.queryItems?.first(where: { $0.name == "url" })?.value ?? ""
            proxyRemoteResource(urlSchemeTask, rawUrl: rawUrl, customReferer: nil, isImage: true)
            return
        }

        if path == "/__proxy_stream__" {
            let comps = URLComponents(url: url, resolvingAgainstBaseURL: false)
            let rawUrl = comps?.queryItems?.first(where: { $0.name == "url" })?.value ?? ""
            let ref = comps?.queryItems?.first(where: { $0.name == "referer" })?.value
            proxyRemoteResource(urlSchemeTask, rawUrl: rawUrl, customReferer: ref, isImage: false)
            return
        }

        if path.hasPrefix("/__offline__/") {
            serveOfflineMedia(urlSchemeTask, path: path)
            return
        }

        serveBundledAsset(urlSchemeTask, path: path)
    }

    func webView(_ webView: WKWebView, stop urlSchemeTask: WKURLSchemeTask) {
        let key = ObjectIdentifier(urlSchemeTask)
        lock.lock()
        let task = activeTasks.removeValue(forKey: key)
        lock.unlock()
        task?.cancel()
    }

    private func inferReferer(_ target: URL) -> String {
        let host = (target.host ?? "").lowercased()
        if host.contains("doubanio.com") || host.contains("douban.com") {
            return "https://movie.douban.com/"
        }
        if host.contains("hdslb.com") || host.contains("bilibili.com") {
            return "https://www.bilibili.com/"
        }
        if let scheme = target.scheme, let h = target.host {
            return "\(scheme)://\(h)/"
        }
        return ""
    }

    private func serveBundledAsset(_ task: WKURLSchemeTask, path: String) {
        let clean = path.hasPrefix("/") ? String(path.dropFirst()) : path
        guard let publicRoot = Bundle.main.resourceURL?.appendingPathComponent("public") else {
            finishWithError(task, status: 404)
            return
        }
        var fileUrl = publicRoot.appendingPathComponent(clean)
        if !FileManager.default.fileExists(atPath: fileUrl.path) {
            fileUrl = publicRoot.appendingPathComponent("index.html")
        }
        guard let data = try? Data(contentsOf: fileUrl), let reqUrl = task.request.url else {
            finishWithError(task, status: 404)
            return
        }
        let mime = guessMime(fileUrl.path)
        let headers = [
            "Content-Type": mime,
            "Content-Length": "\(data.count)",
            "Access-Control-Allow-Origin": "*"
        ]
        if let resp = HTTPURLResponse(url: reqUrl, statusCode: 200, httpVersion: "HTTP/1.1", headerFields: headers) {
            task.didReceive(resp)
            task.didReceive(data)
            task.didFinish()
        }
    }

    private func serveOfflineMedia(_ task: WKURLSchemeTask, path: String) {
        let parts = path.split(separator: "/").map(String.init)
        guard parts.count >= 3, let reqUrl = task.request.url else {
            finishWithError(task, status: 404)
            return
        }
        let taskId = parts[1]
        let kind = parts[2]
        guard let info = KazeDownloadManager.shared.offlineFileInfo(taskId: taskId) else {
            finishWithError(task, status: 404)
            return
        }

        if kind == "index.m3u8" {
            guard let data = try? Data(contentsOf: info.m3u8Url) else {
                finishWithError(task, status: 404)
                return
            }
            let headers = [
                "Content-Type": "application/vnd.apple.mpegurl; charset=utf-8",
                "Content-Length": "\(data.count)",
                "Access-Control-Allow-Origin": "*"
            ]
            if let resp = HTTPURLResponse(url: reqUrl, statusCode: 200, httpVersion: "HTTP/1.1", headerFields: headers) {
                task.didReceive(resp)
                task.didReceive(data)
                task.didFinish()
            }
            return
        }

        // Serve media with HTTP 206 Range support for iOS AVPlayer / WKWebView
        guard let attrs = try? FileManager.default.attributesOfItem(atPath: info.mediaUrl.path),
              let total = (attrs[.size] as? NSNumber)?.int64Value,
              let fh = try? FileHandle(forReadingFrom: info.mediaUrl) else {
            finishWithError(task, status: 404)
            return
        }
        defer { try? fh.close() }

        let mime = info.streamType == "mp4" ? "video/mp4" : "video/mp2t"
        let rangeHdr = task.request.value(forHTTPHeaderField: "Range")
        var start: Int64 = 0
        var end: Int64 = max(0, total - 1)
        var statusCode = 200

        if let r = rangeHdr, r.hasPrefix("bytes=") {
            let spec = r.dropFirst(6).split(separator: "-", omittingEmptySubsequences: false)
            if spec.count == 2 {
                start = Int64(spec[0]) ?? 0
                end = spec[1].isEmpty ? (total - 1) : (Int64(spec[1]) ?? (total - 1))
                if end >= total { end = total - 1 }
                statusCode = 206
            }
        }

        let length = max(0, end - start + 1)
        try? fh.seek(toOffset: UInt64(start))
        let chunk = fh.readData(ofLength: Int(length))

        var headers: [String: String] = [
            "Content-Type": mime,
            "Accept-Ranges": "bytes",
            "Content-Length": "\(chunk.count)",
            "Access-Control-Allow-Origin": "*"
        ]
        if statusCode == 206 {
            headers["Content-Range"] = "bytes \(start)-\(end)/\(total)"
        }
        if let resp = HTTPURLResponse(url: reqUrl, statusCode: statusCode, httpVersion: "HTTP/1.1", headerFields: headers) {
            task.didReceive(resp)
            task.didReceive(chunk)
            task.didFinish()
        }
    }

    private func proxyRemoteResource(_ task: WKURLSchemeTask, rawUrl: String, customReferer: String?, isImage: Bool) {
        guard let targetUrl = URL(string: rawUrl), let reqUrl = task.request.url else {
            finishWithError(task, status: 400)
            return
        }

        var upstreamReq = URLRequest(url: targetUrl, timeoutInterval: 15)
        upstreamReq.setValue(userAgent, forHTTPHeaderField: "User-Agent")
        let ref = (customReferer?.isEmpty == false) ? customReferer! : inferReferer(targetUrl)
        if !ref.isEmpty {
            upstreamReq.setValue(ref, forHTTPHeaderField: "Referer")
        }
        if !isImage, let range = task.request.value(forHTTPHeaderField: "Range") {
            upstreamReq.setValue(range, forHTTPHeaderField: "Range")
        }

        let key = ObjectIdentifier(task)
        let dataTask = session.dataTask(with: upstreamReq) { [weak self] data, resp, err in
            guard let self = self else { return }
            self.lock.lock()
            let stillActive = self.activeTasks.removeValue(forKey: key) != nil
            self.lock.unlock()
            guard stillActive else { return }

            if err != nil || data == nil {
                self.finishWithError(task, status: 502)
                return
            }

            var outData = data!
            let httpResp = resp as? HTTPURLResponse
            var status = httpResp?.statusCode ?? 200
            var mime = httpResp?.mimeType ?? (isImage ? "image/jpeg" : "video/mp2t")

            if !isImage && rawUrl.lowercased().contains(".m3u8"),
               let text = String(data: outData, encoding: .utf8),
               text.trimmingCharacters(in: .whitespacesAndNewlines).hasPrefix("#EXTM3U") {
                let rewritten = self.rewriteM3u8(text, baseUrl: targetUrl, customRef: customReferer)
                outData = rewritten.data(using: .utf8) ?? outData
                mime = "application/vnd.apple.mpegurl"
                status = 200
            }

            var headers: [String: String] = [
                "Content-Type": mime,
                "Content-Length": "\(outData.count)",
                "Access-Control-Allow-Origin": "*"
            ]
            if isImage {
                headers["Cache-Control"] = "public, max-age=86400"
            } else {
                headers["Accept-Ranges"] = "bytes"
                if let cr = httpResp?.value(forHTTPHeaderField: "Content-Range") {
                    headers["Content-Range"] = cr
                }
            }

            if let response = HTTPURLResponse(url: reqUrl, statusCode: status, httpVersion: "HTTP/1.1", headerFields: headers) {
                task.didReceive(response)
                task.didReceive(outData)
                task.didFinish()
            }
        }

        lock.lock()
        activeTasks[key] = dataTask
        lock.unlock()
        dataTask.resume()
    }

    private func rewriteM3u8(_ text: String, baseUrl: URL, customRef: String?) -> String {
        let refSuffix = (customRef?.isEmpty == false)
            ? "&referer=" + (customRef!.addingPercentEncoding(withAllowedCharacters: .urlQueryAllowed) ?? "")
            : ""
        let wrap: (String) -> String = { ref in
            guard let abs = URL(string: ref.trimmingCharacters(in: .whitespaces), relativeTo: baseUrl)?.absoluteString,
                  let enc = abs.addingPercentEncoding(withAllowedCharacters: .urlQueryAllowed) else {
                return ref
            }
            return "\(self.appOrigin)/__proxy_stream__?url=\(enc)\(refSuffix)"
        }

        return text.components(separatedBy: .newlines).map { rawLine in
            let line = rawLine.trimmingCharacters(in: .whitespaces)
            if line.isEmpty { return "" }
            if line.hasPrefix("#") {
                if let r = line.range(of: "URI=\"[^\"]+\"", options: .regularExpression) {
                    let inner = String(line[r]).dropFirst(5).dropLast(1)
                    return line.replacingCharacters(in: r, with: "URI=\"\(wrap(String(inner)))\"")
                }
                return line
            }
            return wrap(line)
        }.joined(separator: "\n")
    }

    private func finishWithError(_ task: WKURLSchemeTask, status: Int) {
        guard let url = task.request.url,
              let resp = HTTPURLResponse(url: url, statusCode: status, httpVersion: "HTTP/1.1", headerFields: ["Access-Control-Allow-Origin": "*"]) else {
            return
        }
        task.didReceive(resp)
        task.didReceive(Data())
        task.didFinish()
    }

    private func guessMime(_ path: String) -> String {
        let lower = path.lowercased()
        if lower.hasSuffix(".html") { return "text/html; charset=utf-8" }
        if lower.hasSuffix(".js") { return "application/javascript; charset=utf-8" }
        if lower.hasSuffix(".css") { return "text/css; charset=utf-8" }
        if lower.hasSuffix(".svg") { return "image/svg+xml" }
        if lower.hasSuffix(".png") { return "image/png" }
        if lower.hasSuffix(".webp") { return "image/webp" }
        if lower.hasSuffix(".woff2") { return "font/woff2" }
        if lower.hasSuffix(".json") || lower.hasSuffix(".webmanifest") { return "application/json" }
        return "application/octet-stream"
    }
}

final class MainViewController: UIViewController, WKScriptMessageHandler {
    private var webView: WKWebView!
    private let schemeHandler = KazeSchemeHandler()
    private let httpSession: URLSession
    private let userAgent = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1"

    override init(nibName nibNameOrNil: String?, bundle nibBundleOrNil: Bundle?) {
        let cfg = URLSessionConfiguration.default
        cfg.timeoutIntervalForRequest = 10
        self.httpSession = URLSession(configuration: cfg, delegate: TrustAllSessionDelegate(), delegateQueue: nil)
        super.init(nibName: nibNameOrNil, bundle: nibBundleOrNil)
    }

    required init?(coder: NSCoder) {
        fatalError("init(coder:) has not been implemented")
    }

    override var preferredStatusBarStyle: UIStatusBarStyle {
        return .darkContent
    }

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = UIColor(red: 246/255.0, green: 252/255.0, blue: 248/255.0, alpha: 1.0)

        let config = WKWebViewConfiguration()
        config.allowsInlineMediaPlayback = true
        config.allowsPictureInPictureMediaPlayback = true
        config.allowsAirPlayForMediaPlayback = true
        config.mediaTypesRequiringUserActionForPlayback = []
        config.setURLSchemeHandler(schemeHandler, forURLScheme: "kazetv-app")

        let initialDownloadsJson = KazeDownloadManager.shared.listDownloadsJson()
        let bridgeScript = """
        (function() {
          window.__kazeIosDownloadsCache = \(initialDownloadsJson);
          window.__onKazeIosDownloadsSync = function(jsonObj) {
            window.__kazeIosDownloadsCache = jsonObj;
          };
          window.KazeNative = {
            getPlatformInfo: function() { return 'ios-native-1.0.0'; },
            httpFetchAsync: function(reqId, url, method, headersJson, body) {
              window.webkit.messageHandlers.KazeBridge.postMessage({
                action: 'httpFetch', reqId: reqId, url: url, method: method, headersJson: headersJson, body: body
              });
            },
            listDownloads: function() {
              return JSON.stringify(window.__kazeIosDownloadsCache || { downloads: [], downloadsDir: '' });
            },
            enqueueDownload: function(itemJson) {
              window.webkit.messageHandlers.KazeBridge.postMessage({ action: 'enqueueDownload', payload: itemJson });
              return JSON.stringify({ id: 'pending' });
            },
            retryDownload: function(taskId) {
              window.webkit.messageHandlers.KazeBridge.postMessage({ action: 'retryDownload', taskId: taskId });
              return JSON.stringify({ ok: true });
            },
            deleteDownload: function(taskId) {
              window.webkit.messageHandlers.KazeBridge.postMessage({ action: 'deleteDownload', taskId: taskId });
              return JSON.stringify(window.__kazeIosDownloadsCache || { downloads: [] });
            },
            setDownloadDir: function(folderName) {
              window.webkit.messageHandlers.KazeBridge.postMessage({ action: 'setDownloadDir', folderName: folderName });
              return JSON.stringify({ ok: true, downloadsDir: '我的 iPhone / MintBox / ' + (folderName || 'MintBox_Downloads') });
            },
            exportDownloadToPublic: function(taskId) {
              window.webkit.messageHandlers.KazeBridge.postMessage({ action: 'shareDownload', taskId: taskId });
              return JSON.stringify({ ok: true, message: '已唤起系统分享面板，也可在「文件 App → 我的 iPhone → MintBox」中直接查看' });
            }
          };
        })();
        """

        let ucc = WKUserContentController()
        ucc.add(self, name: "KazeBridge")
        ucc.addUserScript(WKUserScript(source: bridgeScript, injectionTime: .atDocumentStart, forMainFrameOnly: true))
        config.userContentController = ucc

        webView = WKWebView(frame: view.bounds, configuration: config)
        webView.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        webView.isOpaque = false
        webView.backgroundColor = view.backgroundColor
        webView.scrollView.backgroundColor = view.backgroundColor
        webView.scrollView.contentInsetAdjustmentBehavior = .never
        view.addSubview(webView)

        KazeDownloadManager.shared.onChange = { [weak self] json in
            DispatchQueue.main.async {
                self?.webView.evaluateJavaScript("window.__onKazeIosDownloadsSync && window.__onKazeIosDownloadsSync(\(json));", completionHandler: nil)
            }
        }

        if let entry = URL(string: "kazetv-app://appassets.kazetv.local/index.html") {
            webView.load(URLRequest(url: entry))
        }
    }

    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        guard let body = message.body as? [String: Any],
              let action = body["action"] as? String else { return }

        switch action {
        case "httpFetch":
            handleHttpFetch(body)
        case "enqueueDownload":
            if let payload = body["payload"] as? String {
                _ = KazeDownloadManager.shared.enqueueDownload(jsonStr: payload)
            }
        case "retryDownload":
            if let id = body["taskId"] as? String {
                KazeDownloadManager.shared.retryDownload(taskId: id)
            }
        case "deleteDownload":
            if let id = body["taskId"] as? String {
                _ = KazeDownloadManager.shared.deleteDownload(taskId: id)
            }
        case "setDownloadDir":
            let name = body["folderName"] as? String ?? ""
            _ = KazeDownloadManager.shared.setDownloadDir(name)
        case "shareDownload":
            if let id = body["taskId"] as? String,
               let info = KazeDownloadManager.shared.offlineFileInfo(taskId: id),
               FileManager.default.fileExists(atPath: info.mediaUrl.path) {
                DispatchQueue.main.async {
                    let vc = UIActivityViewController(activityItems: [info.mediaUrl], applicationActivities: nil)
                    if let pop = vc.popoverPresentationController {
                        pop.sourceView = self.view
                        pop.sourceRect = CGRect(x: self.view.bounds.midX, y: self.view.bounds.midY, width: 1, height: 1)
                    }
                    self.present(vc, animated: true)
                }
            }
        default:
            break
        }
    }

    private func handleHttpFetch(_ body: [String: Any]) {
        let reqId = body["reqId"] as? String ?? ""
        let urlStr = body["url"] as? String ?? ""
        let method = (body["method"] as? String ?? "GET").uppercased()
        let headersJson = body["headersJson"] as? String ?? ""
        let payloadBody = body["body"] as? String ?? ""

        guard let url = URL(string: urlStr) else {
            deliverJsResult(reqId: reqId, ok: false, payload: "Invalid URL")
            return
        }

        var req = URLRequest(url: url, timeoutInterval: 10)
        req.httpMethod = method
        req.setValue(userAgent, forHTTPHeaderField: "User-Agent")
        req.setValue("application/json, text/plain, text/html, */*", forHTTPHeaderField: "Accept")

        if !headersJson.isEmpty,
           let hData = headersJson.data(using: .utf8),
           let hDict = try? JSONSerialization.jsonObject(with: hData) as? [String: String] {
            for (k, v) in hDict {
                req.setValue(v, forHTTPHeaderField: k)
            }
        }

        if (method == "POST" || method == "PUT") && !payloadBody.isEmpty {
            req.httpBody = payloadBody.data(using: .utf8)
            if req.value(forHTTPHeaderField: "Content-Type") == nil {
                req.setValue("application/json; charset=UTF-8", forHTTPHeaderField: "Content-Type")
            }
        }

        httpSession.dataTask(with: req) { [weak self] data, resp, err in
            if let err = err {
                self?.deliverJsResult(reqId: reqId, ok: false, payload: err.localizedDescription)
                return
            }
            if let http = resp as? HTTPURLResponse, http.statusCode >= 400 {
                self?.deliverJsResult(reqId: reqId, ok: false, payload: "HTTP \(http.statusCode)")
                return
            }
            let text = String(data: data ?? Data(), encoding: .utf8) ?? ""
            self?.deliverJsResult(reqId: reqId, ok: true, payload: text)
        }.resume()
    }

    private func deliverJsResult(reqId: String, ok: Bool, payload: String) {
        let reqIdData = (try? JSONSerialization.data(withJSONObject: [reqId])) ?? Data("[\"\"]".utf8)
        let payData = (try? JSONSerialization.data(withJSONObject: [payload])) ?? Data("[\"\"]".utf8)
        let reqIdJs = String(data: reqIdData, encoding: .utf8) ?? "[\"\"]"
        let payJs = String(data: payData, encoding: .utf8) ?? "[\"\"]"
        let js = "window.__onKazeNativeHttp && window.__onKazeNativeHttp((\(reqIdJs))[0], \(ok ? "true" : "false"), (\(payJs))[0]);"
        DispatchQueue.main.async {
            self.webView.evaluateJavaScript(js, completionHandler: nil)
        }
    }
}
