import Foundation
import CommonCrypto

final class TrustAllSessionDelegate: NSObject, URLSessionDelegate {
    func urlSession(
        _ session: URLSession,
        didReceive challenge: URLAuthenticationChallenge,
        completionHandler: @escaping (URLSession.AuthChallengeDisposition, URLCredential?) -> Void
    ) {
        if challenge.protectionSpace.authenticationMethod == NSURLAuthenticationMethodServerTrust,
           let trust = challenge.protectionSpace.serverTrust {
            completionHandler(.useCredential, URLCredential(trust: trust))
        } else {
            completionHandler(.performDefaultHandling, nil)
        }
    }
}

final class KazeDownloadManager {
    static let shared = KazeDownloadManager()

    let appOrigin = "kazetv-app://appassets.kazetv.local"
    private let userAgent = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1"
    private let lock = NSLock()
    private let downloadQueue = OperationQueue()
    private let session: URLSession
    private let baseDir: URL
    private let metaFile: URL

    private var subdirName: String
    private var currentDir: URL
    private var tasks: [[String: Any]] = []
    private var cancelledIds: Set<String> = []
    var onChange: ((String) -> Void)?

    private init() {
        downloadQueue.maxConcurrentOperationCount = 2
        let cfg = URLSessionConfiguration.default
        cfg.timeoutIntervalForRequest = 15
        cfg.timeoutIntervalForResource = 60
        session = URLSession(configuration: cfg, delegate: TrustAllSessionDelegate(), delegateQueue: nil)

        let docs = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask).first!
        baseDir = docs
        let savedSub = UserDefaults.standard.string(forKey: "kazetv_download_subdir")?.trimmingCharacters(in: .whitespacesAndNewlines)
        subdirName = (savedSub?.isEmpty == false) ? savedSub! : "MintBox_Downloads"
        currentDir = baseDir.appendingPathComponent(subdirName, isDirectory: true)
        try? FileManager.default.createDirectory(at: currentDir, withIntermediateDirectories: true)
        metaFile = baseDir.appendingPathComponent("downloads_index.json")

        loadIndex()
    }

    private func loadIndex() {
        guard let data = try? Data(contentsOf: metaFile),
              let arr = try? JSONSerialization.jsonObject(with: data) as? [[String: Any]] else {
            return
        }
        lock.lock()
        tasks = arr.map { item in
            var copy = item
            let st = copy["status"] as? String ?? ""
            if st == "downloading" || st == "queued" {
                copy["status"] = "failed"
                copy["error"] = "应用重启中断，点击重试继续下载"
            }
            return copy
        }
        persistLocked()
        lock.unlock()
    }

    private func persistLocked() {
        if let data = try? JSONSerialization.data(withJSONObject: tasks, options: []) {
            try? data.write(to: metaFile, options: .atomic)
        }
    }

    private func notifyUpdate() {
        let json = listDownloadsJson()
        onChange?(json)
    }

    func listDownloadsJson() -> String {
        lock.lock()
        let payload: [String: Any] = [
            "downloads": tasks,
            "downloadsDir": currentDir.path
        ]
        lock.unlock()
        guard let data = try? JSONSerialization.data(withJSONObject: payload),
              let str = String(data: data, encoding: .utf8) else {
            return "{\"downloads\":[],\"downloadsDir\":\"\"}"
        }
        return str
    }

    func setDownloadDir(_ folderInput: String) -> String {
        let cleaned = folderInput
            .trimmingCharacters(in: .whitespacesAndNewlines)
            .replacingOccurrences(of: "[<>:\"/\\\\|?*]+", with: "_", options: .regularExpression)
        let targetName = cleaned.isEmpty ? "MintBox_Downloads" : cleaned
        let targetUrl = baseDir.appendingPathComponent(targetName, isDirectory: true)
        do {
            try FileManager.default.createDirectory(at: targetUrl, withIntermediateDirectories: true)
            lock.lock()
            subdirName = targetName
            currentDir = targetUrl
            UserDefaults.standard.set(targetName, forKey: "kazetv_download_subdir")
            lock.unlock()
            notifyUpdate()
            let out: [String: Any] = ["ok": true, "downloadsDir": targetUrl.path, "subdir": targetName]
            let data = try JSONSerialization.data(withJSONObject: out)
            return String(data: data, encoding: .utf8) ?? "{\"ok\":true}"
        } catch {
            return "{\"ok\":false,\"error\":\"无法创建下载子文件夹\"}"
        }
    }

    func enqueueDownload(jsonStr: String) -> String {
        guard let rawData = jsonStr.data(using: .utf8),
              let req = try? JSONSerialization.jsonObject(with: rawData) as? [String: Any],
              let sourceUrl = req["sourceUrl"] as? String, !sourceUrl.isEmpty else {
            return "{\"error\":\"缺少下载地址\"}"
        }

        let title = (req["title"] as? String ?? "视频").trimmingCharacters(in: .whitespacesAndNewlines)
        let epTitle = (req["episodeTitle"] as? String ?? "第1集").trimmingCharacters(in: .whitespacesAndNewlines)

        lock.lock()
        if let existing = tasks.first(where: {
            ($0["title"] as? String) == title &&
            ($0["episodeTitle"] as? String) == epTitle &&
            ["completed", "downloading", "queued"].contains($0["status"] as? String ?? "")
        }) {
            lock.unlock()
            if let d = try? JSONSerialization.data(withJSONObject: existing),
               let s = String(data: d, encoding: .utf8) {
                return s
            }
        }

        let taskId = "idl-" + String(Int(Date().timeIntervalSince1970 * 1000), radix: 36)
        let isMp4 = sourceUrl.lowercased().contains(".mp4")
        let task: [String: Any] = [
            "id": taskId,
            "title": title,
            "episodeTitle": epTitle,
            "cover": req["cover"] as? String ?? "",
            "category": req["category"] as? String ?? "tv",
            "sourceId": req["sourceId"] as? String ?? "",
            "sourceName": req["sourceName"] as? String ?? "",
            "vodId": req["vodId"] as? String ?? "",
            "routeIndex": req["routeIndex"] as? Int ?? 0,
            "episodeIndex": req["episodeIndex"] as? Int ?? 0,
            "sourceUrl": sourceUrl,
            "referer": req["referer"] as? String ?? "",
            "streamType": isMp4 ? "mp4" : "hls",
            "status": "queued",
            "progress": 0,
            "downloadedBytes": 0,
            "createdAt": ISO8601DateFormatter().string(from: Date())
        ]
        cancelledIds.remove(taskId)
        tasks.insert(task, at: 0)
        persistLocked()
        lock.unlock()

        notifyUpdate()
        downloadQueue.addOperation { [weak self] in
            self?.runDownload(taskId: taskId)
        }

        if let d = try? JSONSerialization.data(withJSONObject: task),
           let s = String(data: d, encoding: .utf8) {
            return s
        }
        return "{}"
    }

    func retryDownload(taskId: String) {
        lock.lock()
        guard let idx = tasks.firstIndex(where: { ($0["id"] as? String) == taskId }) else {
            lock.unlock()
            return
        }
        cancelledIds.remove(taskId)
        tasks[idx]["status"] = "queued"
        tasks[idx]["progress"] = 0
        tasks[idx]["downloadedBytes"] = 0
        tasks[idx].removeValue(forKey: "error")
        persistLocked()
        lock.unlock()

        notifyUpdate()
        downloadQueue.addOperation { [weak self] in
            self?.runDownload(taskId: taskId)
        }
    }

    func deleteDownload(taskId: String) -> String {
        lock.lock()
        cancelledIds.insert(taskId)
        if let idx = tasks.firstIndex(where: { ($0["id"] as? String) == taskId }) {
            let t = tasks[idx]
            if let fp = t["filePath"] as? String, !fp.isEmpty {
                let mediaUrl = URL(fileURLWithPath: fp)
                try? FileManager.default.removeItem(at: mediaUrl)
                let m3u8Url = mediaUrl.deletingLastPathComponent().appendingPathComponent("\(taskId).m3u8")
                try? FileManager.default.removeItem(at: m3u8Url)
            }
            tasks.remove(at: idx)
            persistLocked()
        }
        lock.unlock()
        notifyUpdate()
        return listDownloadsJson()
    }

    func offlineFileInfo(taskId: String) -> (mediaUrl: URL, m3u8Url: URL, streamType: String)? {
        lock.lock()
        defer { lock.unlock() }
        guard let t = tasks.first(where: { ($0["id"] as? String) == taskId }),
              let fp = t["filePath"] as? String, !fp.isEmpty else {
            return nil
        }
        let mediaUrl = URL(fileURLWithPath: fp)
        let m3u8Url = mediaUrl.deletingLastPathComponent().appendingPathComponent("\(taskId).m3u8")
        let streamType = t["streamType"] as? String ?? "hls"
        return (mediaUrl, m3u8Url, streamType)
    }

    private func updateTask(_ taskId: String, mutate: (inout [String: Any]) -> Void) {
        lock.lock()
        if let idx = tasks.firstIndex(where: { ($0["id"] as? String) == taskId }) {
            mutate(&tasks[idx])
            persistLocked()
        }
        lock.unlock()
        notifyUpdate()
    }

    private func fetchSyncData(url: URL, referer: String?) throws -> Data {
        var req = URLRequest(url: url, timeoutInterval: 15)
        req.setValue(userAgent, forHTTPHeaderField: "User-Agent")
        if let ref = referer, !ref.isEmpty {
            req.setValue(ref, forHTTPHeaderField: "Referer")
        } else if let scheme = url.scheme, let host = url.host {
            req.setValue("\(scheme)://\(host)/", forHTTPHeaderField: "Referer")
        }

        let sem = DispatchSemaphore(value: 0)
        var outData: Data?
        var outErr: Error?
        let dt = session.dataTask(with: req) { data, resp, err in
            if let err = err {
                outErr = err
            } else if let http = resp as? HTTPURLResponse, http.statusCode >= 400 {
                outErr = NSError(domain: "KazeDL", code: http.statusCode, userInfo: [NSLocalizedDescriptionKey: "HTTP \(http.statusCode)"])
            } else {
                outData = data ?? Data()
            }
            sem.signal()
        }
        dt.resume()
        sem.wait()
        if let e = outErr { throw e }
        return outData ?? Data()
    }

    private func decryptAES128(data: Data, key: Data, seq: Int, ivHex: String?) -> Data {
        var ivBytes = [UInt8](repeating: 0, count: 16)
        if let hex = ivHex {
            var clean = hex.replacingOccurrences(of: "0x", with: "", options: .caseInsensitive)
            while clean.count < 32 { clean = "0" + clean }
            for i in 0..<16 {
                let start = clean.index(clean.startIndex, offsetBy: i * 2)
                let end = clean.index(start, offsetBy: 2)
                ivBytes[i] = UInt8(clean[start..<end], radix: 16) ?? 0
            }
        } else {
            ivBytes[12] = UInt8((seq >> 24) & 0xFF)
            ivBytes[13] = UInt8((seq >> 16) & 0xFF)
            ivBytes[14] = UInt8((seq >> 8) & 0xFF)
            ivBytes[15] = UInt8(seq & 0xFF)
        }

        let bufferSize = data.count + kCCBlockSizeAES128
        var outBytes = [UInt8](repeating: 0, count: bufferSize)
        var numBytesDecrypted: size_t = 0

        let status = data.withUnsafeBytes { dataPtr in
            key.withUnsafeBytes { keyPtr in
                CCCrypt(
                    CCOperation(kCCDecrypt),
                    CCAlgorithm(kCCAlgorithmAES128),
                    CCOptions(kCCOptionPKCS7Padding),
                    keyPtr.baseAddress,
                    key.count,
                    ivBytes,
                    dataPtr.baseAddress,
                    data.count,
                    &outBytes,
                    bufferSize,
                    &numBytesDecrypted
                )
            }
        }
        if status == kCCSuccess {
            return Data(outBytes.prefix(numBytesDecrypted))
        }
        return data
    }

    private func sanitizeFileName(_ s: String) -> String {
        let cleaned = s.replacingOccurrences(of: "[<>:\"/\\\\|?*\\s]+", with: "_", options: .regularExpression)
        return String(cleaned.prefix(64))
    }

    private func runDownload(taskId: String) {
        lock.lock()
        guard let snap = tasks.first(where: { ($0["id"] as? String) == taskId }) else {
            lock.unlock()
            return
        }
        let targetDir = currentDir
        lock.unlock()

        let title = snap["title"] as? String ?? "video"
        let epTitle = snap["episodeTitle"] as? String ?? "ep1"
        let sourceUrlStr = snap["sourceUrl"] as? String ?? ""
        let referer = snap["referer"] as? String ?? ""
        let isMp4 = sourceUrlStr.lowercased().contains(".mp4")

        updateTask(taskId) {
            $0["status"] = "downloading"
            $0.removeValue(forKey: "error")
        }

        do {
            guard let initialUrl = URL(string: sourceUrlStr) else {
                throw NSError(domain: "KazeDL", code: -1, userInfo: [NSLocalizedDescriptionKey: "无效的视频地址"])
            }

            if isMp4 {
                let fname = "\(sanitizeFileName(title))_\(sanitizeFileName(epTitle))_\(taskId.suffix(4)).mp4"
                let outFile = targetDir.appendingPathComponent(fname)
                let data = try fetchSyncData(url: initialUrl, referer: referer)
                try data.write(to: outFile, options: .atomic)
                updateTask(taskId) {
                    $0["fileName"] = fname
                    $0["filePath"] = outFile.path
                    $0["downloadedBytes"] = data.count
                    $0["progress"] = 100
                    $0["status"] = "completed"
                    $0["completedAt"] = ISO8601DateFormatter().string(from: Date())
                    $0["offlinePlayUrl"] = "\(appOrigin)/__offline__/\(taskId)/media"
                }
                return
            }

            // HLS M3U8 download
            var playlistUrl = initialUrl
            var playlistStr = String(data: try fetchSyncData(url: playlistUrl, referer: referer), encoding: .utf8) ?? ""
            if !playlistStr.contains("#EXTM3U") {
                throw NSError(domain: "KazeDL", code: -2, userInfo: [NSLocalizedDescriptionKey: "不是有效的 M3U8 流地址"])
            }

            // Resolve master playlist if needed
            if playlistStr.contains("#EXT-X-STREAM-INF") {
                let lines = playlistStr.components(separatedBy: .newlines).map { $0.trimmingCharacters(in: .whitespaces) }
                for i in 0..<lines.count where lines[i].hasPrefix("#EXT-X-STREAM-INF") {
                    for j in (i + 1)..<lines.count where !lines[j].isEmpty && !lines[j].hasPrefix("#") {
                        if let resolved = URL(string: lines[j], relativeTo: playlistUrl)?.absoluteURL {
                            playlistUrl = resolved
                            playlistStr = String(data: try fetchSyncData(url: playlistUrl, referer: referer), encoding: .utf8) ?? ""
                        }
                        break
                    }
                    break
                }
            }

            struct Seg { let url: URL; let dur: Double; let seq: Int; let keyUrl: URL?; let ivHex: String? }
            var segs: [Seg] = []
            var mediaSeq = 0
            var targetDur = 10
            var curKeyUrl: URL? = nil
            var curIv: String? = nil
            var pendingDur = 5.0

            for rawLine in playlistStr.components(separatedBy: .newlines) {
                let line = rawLine.trimmingCharacters(in: .whitespaces)
                if line.isEmpty { continue }
                if line.hasPrefix("#EXT-X-MEDIA-SEQUENCE:") {
                    mediaSeq = Int(line.dropFirst(22).trimmingCharacters(in: .whitespaces)) ?? 0
                } else if line.hasPrefix("#EXT-X-TARGETDURATION:") {
                    targetDur = max(targetDur, Int(ceil(Double(line.dropFirst(22).trimmingCharacters(in: .whitespaces)) ?? 10)))
                } else if line.hasPrefix("#EXT-X-KEY:") {
                    if line.uppercased().contains("METHOD=AES-128") {
                        if let uriRange = line.range(of: "URI=\"[^\"]+\"", options: .regularExpression) {
                            let uriStr = String(line[uriRange]).dropFirst(5).dropLast(1)
                            curKeyUrl = URL(string: String(uriStr), relativeTo: playlistUrl)?.absoluteURL
                        }
                        if let ivRange = line.range(of: "IV=0x[0-9a-fA-F]+", options: [.regularExpression, .caseInsensitive]) {
                            curIv = String(line[ivRange].dropFirst(3))
                        } else {
                            curIv = nil
                        }
                    } else {
                        curKeyUrl = nil
                        curIv = nil
                    }
                } else if line.hasPrefix("#EXTINF:") {
                    let durPart = line.dropFirst(8).split(separator: ",").first ?? "5"
                    pendingDur = Double(durPart) ?? 5.0
                } else if !line.hasPrefix("#") {
                    if let segUrl = URL(string: line, relativeTo: playlistUrl)?.absoluteURL {
                        segs.append(Seg(url: segUrl, dur: pendingDur, seq: mediaSeq + segs.count, keyUrl: curKeyUrl, ivHex: curIv))
                        pendingDur = 5.0
                    }
                }
            }

            if segs.isEmpty {
                throw NSError(domain: "KazeDL", code: -3, userInfo: [NSLocalizedDescriptionKey: "未解析到可下载的视频分片"])
            }

            let fname = "\(sanitizeFileName(title))_\(sanitizeFileName(epTitle))_\(taskId.suffix(4)).ts"
            let outFile = targetDir.appendingPathComponent(fname)
            let m3u8File = targetDir.appendingPathComponent("\(taskId).m3u8")
            FileManager.default.createFile(atPath: outFile.path, contents: nil)
            let fh = try FileHandle(forWritingTo: outFile)
            defer { try? fh.close() }

            var m3u8Lines = [
                "#EXTM3U",
                "#EXT-X-VERSION:4",
                "#EXT-X-TARGETDURATION:\(targetDur)",
                "#EXT-X-PLAYLIST-TYPE:VOD",
                "#EXT-X-MEDIA-SEQUENCE:0"
            ]
            var keyCache: [URL: Data] = [:]
            var offset: Int64 = 0
            var lastUiTick = Date()
            var bytesSinceTick: Int64 = 0

            updateTask(taskId) {
                $0["fileName"] = fname
                $0["filePath"] = outFile.path
                $0["totalSegments"] = segs.count
                $0["doneSegments"] = 0
            }

            for (idx, seg) in segs.enumerated() {
                lock.lock()
                let isCancelled = cancelledIds.contains(taskId)
                lock.unlock()
                if isCancelled {
                    try? FileManager.default.removeItem(at: outFile)
                    return
                }

                var rawSeg = try fetchSyncData(url: seg.url, referer: referer)
                if let kUrl = seg.keyUrl {
                    let keyData: Data
                    if let cached = keyCache[kUrl] {
                        keyData = cached
                    } else {
                        keyData = try fetchSyncData(url: kUrl, referer: referer)
                        keyCache[kUrl] = keyData
                    }
                    rawSeg = decryptAES128(data: rawSeg, key: keyData, seq: seg.seq, ivHex: seg.ivHex)
                }

                fh.write(rawSeg)
                m3u8Lines.append(String(format: "#EXTINF:%.3f,", seg.dur))
                m3u8Lines.append("#EXT-X-BYTERANGE:\(rawSeg.count)@\(offset)")
                m3u8Lines.append("\(appOrigin)/__offline__/\(taskId)/media")
                offset += Int64(rawSeg.count)
                bytesSinceTick += Int64(rawSeg.count)

                let now = Date()
                let elapsed = now.timeIntervalSince(lastUiTick)
                if elapsed >= 0.6 || idx == segs.count - 1 {
                    let speed = Int64(Double(bytesSinceTick) / max(0.1, elapsed))
                    lastUiTick = now
                    bytesSinceTick = 0
                    updateTask(taskId) {
                        $0["doneSegments"] = idx + 1
                        $0["downloadedBytes"] = offset
                        $0["progress"] = min(99, ((idx + 1) * 100) / segs.count)
                        $0["speedBps"] = speed
                    }
                }
            }

            m3u8Lines.append("#EXT-X-ENDLIST")
            try m3u8Lines.joined(separator: "\n").write(to: m3u8File, atomically: true, encoding: .utf8)

            updateTask(taskId) {
                $0["doneSegments"] = segs.count
                $0["downloadedBytes"] = offset
                $0["progress"] = 100
                $0["speedBps"] = 0
                $0["status"] = "completed"
                $0["completedAt"] = ISO8601DateFormatter().string(from: Date())
                $0["offlinePlayUrl"] = "\(appOrigin)/__offline__/\(taskId)/index.m3u8"
            }
        } catch {
            lock.lock()
            let isCancelled = cancelledIds.contains(taskId)
            lock.unlock()
            if isCancelled { return }
            updateTask(taskId) {
                $0["status"] = "failed"
                $0["speedBps"] = 0
                $0["error"] = error.localizedDescription
            }
        }
    }
}
