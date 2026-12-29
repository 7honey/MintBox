package app.kazetv.player;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Intent;
import android.content.pm.ActivityInfo;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.provider.MediaStore;
import android.view.View;
import android.view.ViewGroup;
import android.view.Window;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.Toast;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.io.RandomAccessFile;
import java.net.HttpURLConnection;
import java.net.URL;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.security.SecureRandom;
import java.security.cert.X509Certificate;
import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Date;
import java.util.HashMap;
import java.util.HashSet;
import java.util.Iterator;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.TimeZone;
import java.util.concurrent.Callable;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.zip.GZIPInputStream;

import javax.crypto.Cipher;
import javax.crypto.spec.IvParameterSpec;
import javax.crypto.spec.SecretKeySpec;
import javax.net.ssl.HostnameVerifier;
import javax.net.ssl.HttpsURLConnection;
import javax.net.ssl.SSLContext;
import javax.net.ssl.SSLSession;
import javax.net.ssl.SSLSocketFactory;
import javax.net.ssl.TrustManager;
import javax.net.ssl.X509TrustManager;

public class MainActivity extends Activity {
    private static final String APP_HOST = "appassets.kazetv.local";
    private static final String APP_ORIGIN = "https://" + APP_HOST;
    private static final String DEFAULT_UA =
            "Mozilla/5.0 (Linux; Android 14; KazeTV) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36";

    private WebView webView;
    private FrameLayout fullscreenContainer;
    private View customFullscreenView;
    private WebChromeClient.CustomViewCallback customViewCallback;
    private long lastBackPressTime = 0L;

    private final ExecutorService httpPool = Executors.newFixedThreadPool(12);
    private final ExecutorService downloadQueuePool = Executors.newFixedThreadPool(2);
    private final ExecutorService segmentPool = Executors.newFixedThreadPool(6);

    private File downloadsBaseDir;
    private File downloadsDir;
    private File downloadsMetaFile;
    private String downloadSubdirName = "MintBox";
    private final Object dlLock = new Object();
    private final List<JSONObject> downloadTasks = new ArrayList<>();
    private final Set<String> cancelledTaskIds = new HashSet<>();

    private SSLSocketFactory trustAllSslFactory;
    private final HostnameVerifier trustAllHostnameVerifier = new HostnameVerifier() {
        @Override
        public boolean verify(String hostname, SSLSession session) {
            return true;
        }
    };

    @SuppressLint({"SetJavaScriptEnabled", "AddJavascriptInterface"})
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        initTrustAllSsl();
        initDownloadsStorage();

        Window window = getWindow();
        if (window != null) {
            window.addFlags(WindowManager.LayoutParams.FLAG_DRAWS_SYSTEM_BAR_BACKGROUNDS);
            window.setStatusBarColor(Color.parseColor("#F4FBF7"));
            window.setNavigationBarColor(Color.parseColor("#FFFFFF"));
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                int flags = window.getDecorView().getSystemUiVisibility();
                flags |= View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR;
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    flags |= View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR;
                }
                window.getDecorView().setSystemUiVisibility(flags);
            }
        }

        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(Color.parseColor("#F4FBF7"));

        webView = new WebView(this);
        webView.setBackgroundColor(Color.parseColor("#F4FBF7"));

        fullscreenContainer = new FrameLayout(this);
        fullscreenContainer.setBackgroundColor(Color.BLACK);
        fullscreenContainer.setVisibility(View.GONE);

        root.addView(webView, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
        ));
        root.addView(fullscreenContainer, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
        ));
        setContentView(root);

        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setDatabaseEnabled(true);
        settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_ALWAYS_ALLOW);
        settings.setAllowFileAccess(true);
        settings.setAllowContentAccess(true);
        settings.setLoadWithOverviewMode(true);
        settings.setUseWideViewPort(true);
        settings.setTextZoom(100);
        settings.setUserAgentString(DEFAULT_UA);

        webView.addJavascriptInterface(new KazeNativeBridge(), "KazeNative");

        webView.setWebViewClient(new WebViewClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                Uri uri = request.getUrl();
                if (uri == null) return null;

                String host = uri.getHost();
                if (APP_HOST.equalsIgnoreCase(host)) {
                    if ("OPTIONS".equalsIgnoreCase(request.getMethod())) {
                        return createCorsOptionsResponse();
                    }
                    String path = uri.getPath();
                    if (path == null || path.isEmpty() || "/".equals(path)) {
                        path = "/index.html";
                    }
                    if ("/__proxy_image__".equals(path)) {
                        return handleImageProxy(uri.getQueryParameter("url"));
                    }
                    if ("/__proxy_stream__".equals(path)) {
                        return handleStreamProxy(
                                uri.getQueryParameter("url"),
                                uri.getQueryParameter("referer"),
                                request.getRequestHeaders()
                        );
                    }
                    if (path.startsWith("/__offline__/")) {
                        return handleOfflineMediaRequest(path, request.getRequestHeaders());
                    }
                    return serveBundledAsset(path);
                }
                return super.shouldInterceptRequest(view, request);
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri uri = request.getUrl();
                if (uri == null) return false;
                String scheme = uri.getScheme();
                if ("http".equalsIgnoreCase(scheme) || "https".equalsIgnoreCase(scheme)) {
                    return false;
                }
                try {
                    startActivity(new Intent(Intent.ACTION_VIEW, uri));
                } catch (Exception ignored) {
                }
                return true;
            }
        });

        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public void onShowCustomView(View view, CustomViewCallback callback) {
                if (customFullscreenView != null) {
                    callback.onCustomViewHidden();
                    return;
                }
                customFullscreenView = view;
                customViewCallback = callback;
                fullscreenContainer.addView(view, new FrameLayout.LayoutParams(
                        ViewGroup.LayoutParams.MATCH_PARENT,
                        ViewGroup.LayoutParams.MATCH_PARENT
                ));
                fullscreenContainer.setVisibility(View.VISIBLE);
                webView.setVisibility(View.GONE);
                getWindow().addFlags(WindowManager.LayoutParams.FLAG_FULLSCREEN);
                setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE);
            }

            @Override
            public void onHideCustomView() {
                if (customFullscreenView == null) return;
                fullscreenContainer.removeView(customFullscreenView);
                fullscreenContainer.setVisibility(View.GONE);
                customFullscreenView = null;
                if (customViewCallback != null) {
                    customViewCallback.onCustomViewHidden();
                    customViewCallback = null;
                }
                webView.setVisibility(View.VISIBLE);
                getWindow().clearFlags(WindowManager.LayoutParams.FLAG_FULLSCREEN);
                setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED);
            }
        });

        webView.loadUrl(APP_ORIGIN + "/index.html");
    }

    private void initDownloadsStorage() {
        File base = getExternalFilesDir(null);
        if (base == null) base = getFilesDir();
        downloadsBaseDir = base;
        String savedSub = getSharedPreferences("kazetv_prefs", MODE_PRIVATE)
                .getString("download_subdir", "MintBox");
        if (savedSub == null || savedSub.trim().isEmpty()) {
            savedSub = "MintBox";
        }
        downloadSubdirName = savedSub.trim();
        downloadsDir = new File(downloadsBaseDir, downloadSubdirName);
        if (!downloadsDir.exists()) {
            downloadsDir.mkdirs();
        }
        downloadsMetaFile = new File(downloadsBaseDir, "downloads_index.json");
        File legacyMeta = new File(new File(downloadsBaseDir, "downloads"), "downloads_index.json");
        if (!downloadsMetaFile.exists() && legacyMeta.exists()) {
            downloadsMetaFile = legacyMeta;
        }
        synchronized (dlLock) {
            downloadTasks.clear();
            if (downloadsMetaFile.exists()) {
                try {
                    String raw = readFileString(downloadsMetaFile);
                    JSONArray arr = new JSONArray(raw);
                    for (int i = 0; i < arr.length(); i++) {
                        JSONObject obj = arr.optJSONObject(i);
                        if (obj != null) {
                            String st = obj.optString("status");
                            if ("downloading".equals(st) || "queued".equals(st)) {
                                obj.put("status", "failed");
                                obj.put("error", "上次退出时未完成，点击重试即可继续");
                            }
                            downloadTasks.add(obj);
                        }
                    }
                    persistDownloadsLocked();
                } catch (Exception ignored) {
                }
            }
        }
    }

    private void persistDownloadsLocked() {
        try {
            JSONArray arr = new JSONArray();
            for (JSONObject t : downloadTasks) {
                arr.put(t);
            }
            FileOutputStream fos = new FileOutputStream(downloadsMetaFile);
            fos.write(arr.toString().getBytes(StandardCharsets.UTF_8));
            fos.flush();
            fos.close();
        } catch (Exception ignored) {
        }
    }

    private static String readFileString(File f) throws IOException {
        FileInputStream fis = new FileInputStream(f);
        ByteArrayOutputStream bos = new ByteArrayOutputStream();
        byte[] buf = new byte[4096];
        int n;
        while ((n = fis.read(buf)) != -1) {
            bos.write(buf, 0, n);
        }
        fis.close();
        return new String(bos.toByteArray(), StandardCharsets.UTF_8);
    }

    private static String isoNow() {
        SimpleDateFormat sdf = new SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", Locale.US);
        sdf.setTimeZone(TimeZone.getTimeZone("UTC"));
        return sdf.format(new Date());
    }

    private static String sanitizeName(String raw) {
        if (raw == null) return "video";
        String clean = raw.replaceAll("[<>:\"/\\\\|?*\\x00-\\x1F\\s]+", "_");
        return clean.length() > 70 ? clean.substring(0, 70) : clean;
    }

    private WebResourceResponse handleOfflineMediaRequest(String path, Map<String, String> reqHeaders) {
        // Expected: /__offline__/<taskId>/index.m3u8 or /__offline__/<taskId>/media
        String[] parts = path.split("/");
        if (parts.length < 4) {
            return new WebResourceResponse("text/plain", "UTF-8", 404, "Not Found", defaultCorsHeaders(),
                    new ByteArrayInputStream(new byte[0]));
        }
        String taskId = parts[2];
        String kind = parts[3];

        if ("index.m3u8".equalsIgnoreCase(kind)) {
            File m3u8 = new File(downloadsDir, taskId + ".m3u8");
            synchronized (dlLock) {
                for (JSONObject t : downloadTasks) {
                    if (taskId.equals(t.optString("id"))) {
                        String fp = t.optString("filePath");
                        if (!fp.isEmpty()) {
                            File sibling = new File(new File(fp).getParentFile(), taskId + ".m3u8");
                            if (sibling.exists()) m3u8 = sibling;
                        }
                        break;
                    }
                }
            }
            if (!m3u8.exists()) {
                return new WebResourceResponse("text/plain", "UTF-8", 404, "Not Found", defaultCorsHeaders(),
                        new ByteArrayInputStream(new byte[0]));
            }
            try {
                return new WebResourceResponse(
                        "application/vnd.apple.mpegurl",
                        "UTF-8",
                        200,
                        "OK",
                        defaultCorsHeaders(),
                        new FileInputStream(m3u8)
                );
            } catch (Exception e) {
                return new WebResourceResponse("text/plain", "UTF-8", 500, "Error", defaultCorsHeaders(),
                        new ByteArrayInputStream(new byte[0]));
            }
        }

        // Serve media with HTTP Range support
        File mediaFile = null;
        String streamType = "hls";
        synchronized (dlLock) {
            for (JSONObject t : downloadTasks) {
                if (taskId.equals(t.optString("id"))) {
                    String fp = t.optString("filePath");
                    streamType = t.optString("streamType", "hls");
                    if (!fp.isEmpty()) mediaFile = new File(fp);
                    break;
                }
            }
        }

        if (mediaFile == null || !mediaFile.exists()) {
            return new WebResourceResponse("text/plain", "UTF-8", 404, "Not Found", defaultCorsHeaders(),
                    new ByteArrayInputStream(new byte[0]));
        }

        try {
            long total = mediaFile.length();
            String mime = "mp4".equalsIgnoreCase(streamType) ? "video/mp4" : "video/mp2t";
            Map<String, String> headers = defaultCorsHeaders();
            headers.put("Accept-Ranges", "bytes");

            String rangeHeader = null;
            if (reqHeaders != null) {
                for (Map.Entry<String, String> e : reqHeaders.entrySet()) {
                    if ("Range".equalsIgnoreCase(e.getKey())) {
                        rangeHeader = e.getValue();
                        break;
                    }
                }
            }

            if (rangeHeader != null && rangeHeader.startsWith("bytes=")) {
                String spec = rangeHeader.substring(6).trim();
                int dash = spec.indexOf('-');
                if (dash >= 0) {
                    long start = Long.parseLong(spec.substring(0, dash));
                    String endStr = spec.substring(dash + 1);
                    long end = endStr.isEmpty() ? (total - 1) : Long.parseLong(endStr);
                    if (end >= total) end = total - 1;
                    if (start <= end && start < total) {
                        long len = end - start + 1;
                        headers.put("Content-Range", "bytes " + start + "-" + end + "/" + total);
                        headers.put("Content-Length", String.valueOf(len));
                        return new WebResourceResponse(
                                mime,
                                null,
                                206,
                                "Partial Content",
                                headers,
                                new BoundedFileInputStream(mediaFile, start, len)
                        );
                    }
                }
            }

            headers.put("Content-Length", String.valueOf(total));
            return new WebResourceResponse(mime, null, 200, "OK", headers, new FileInputStream(mediaFile));
        } catch (Exception e) {
            return new WebResourceResponse("text/plain", "UTF-8", 500, "Error", defaultCorsHeaders(),
                    new ByteArrayInputStream(new byte[0]));
        }
    }

    private static class BoundedFileInputStream extends InputStream {
        private final RandomAccessFile raf;
        private long remaining;

        BoundedFileInputStream(File file, long start, long length) throws IOException {
            this.raf = new RandomAccessFile(file, "r");
            this.raf.seek(start);
            this.remaining = length;
        }

        @Override
        public int read() throws IOException {
            if (remaining <= 0) return -1;
            int b = raf.read();
            if (b >= 0) remaining--;
            return b;
        }

        @Override
        public int read(byte[] b, int off, int len) throws IOException {
            if (remaining <= 0) return -1;
            int toRead = (int) Math.min(len, remaining);
            int n = raf.read(b, off, toRead);
            if (n > 0) remaining -= n;
            return n;
        }

        @Override
        public void close() throws IOException {
            raf.close();
        }
    }

    private void initTrustAllSsl() {
        try {
            TrustManager[] trustAllCerts = new TrustManager[]{
                    new X509TrustManager() {
                        @Override
                        public void checkClientTrusted(X509Certificate[] chain, String authType) {
                        }

                        @Override
                        public void checkServerTrusted(X509Certificate[] chain, String authType) {
                        }

                        @Override
                        public X509Certificate[] getAcceptedIssuers() {
                            return new X509Certificate[0];
                        }
                    }
            };
            SSLContext sc = SSLContext.getInstance("TLS");
            sc.init(null, trustAllCerts, new SecureRandom());
            trustAllSslFactory = sc.getSocketFactory();
        } catch (Exception ignored) {
        }
    }

    private HttpURLConnection openConfiguredConnection(String targetUrl, int timeoutMs) throws Exception {
        URL url = new URL(targetUrl);
        HttpURLConnection conn = (HttpURLConnection) url.openConnection();
        if (conn instanceof HttpsURLConnection) {
            HttpsURLConnection https = (HttpsURLConnection) conn;
            if (trustAllSslFactory != null) {
                https.setSSLSocketFactory(trustAllSslFactory);
            }
            https.setHostnameVerifier(trustAllHostnameVerifier);
        }
        conn.setConnectTimeout(timeoutMs);
        conn.setReadTimeout(timeoutMs);
        conn.setInstanceFollowRedirects(true);
        conn.setRequestProperty("User-Agent", DEFAULT_UA);
        return conn;
    }

    private String inferReferer(String rawUrl) {
        try {
            URL u = new URL(rawUrl);
            String host = u.getHost().toLowerCase(Locale.ROOT);
            if (host.contains("doubanio.com") || host.contains("douban.com")) {
                return "https://movie.douban.com/";
            }
            if (host.contains("hdslb.com") || host.contains("bilibili.com")) {
                return "https://www.bilibili.com/";
            }
            return u.getProtocol() + "://" + u.getAuthority() + "/";
        } catch (Exception e) {
            return "";
        }
    }

    private Map<String, String> defaultCorsHeaders() {
        Map<String, String> headers = new HashMap<>();
        headers.put("Access-Control-Allow-Origin", "*");
        headers.put("Access-Control-Allow-Methods", "GET, HEAD, OPTIONS");
        headers.put("Access-Control-Allow-Headers", "*");
        return headers;
    }

    private WebResourceResponse createCorsOptionsResponse() {
        return new WebResourceResponse(
                "text/plain",
                "UTF-8",
                200,
                "OK",
                defaultCorsHeaders(),
                new ByteArrayInputStream(new byte[0])
        );
    }

    private WebResourceResponse serveBundledAsset(String webPath) {
        String clean = webPath.startsWith("/") ? webPath.substring(1) : webPath;
        try {
            InputStream is = getAssets().open("public/" + clean);
            String mime = guessMimeType(clean);
            return new WebResourceResponse(mime, "UTF-8", 200, "OK", defaultCorsHeaders(), is);
        } catch (Exception e) {
            try {
                InputStream fallback = getAssets().open("public/index.html");
                return new WebResourceResponse("text/html", "UTF-8", 200, "OK", defaultCorsHeaders(), fallback);
            } catch (Exception ex) {
                return new WebResourceResponse(
                        "text/plain",
                        "UTF-8",
                        404,
                        "Not Found",
                        defaultCorsHeaders(),
                        new ByteArrayInputStream("Asset not found".getBytes(StandardCharsets.UTF_8))
                );
            }
        }
    }

    private WebResourceResponse handleImageProxy(String rawUrl) {
        if (rawUrl == null || rawUrl.isEmpty()) {
            return new WebResourceResponse("text/plain", "UTF-8", 400, "Bad Request", defaultCorsHeaders(),
                    new ByteArrayInputStream(new byte[0]));
        }
        try {
            HttpURLConnection conn = openConfiguredConnection(rawUrl, 8000);
            String ref = inferReferer(rawUrl);
            if (!ref.isEmpty()) conn.setRequestProperty("Referer", ref);
            conn.setRequestProperty("Accept", "image/avif,image/webp,image/apng,image/*,*/*;q=0.8");

            int code = conn.getResponseCode();
            if (code >= 300 && code < 400) {
                String loc = conn.getHeaderField("Location");
                if (loc != null) {
                    String resolved = new URL(new URL(rawUrl), loc).toString();
                    conn.disconnect();
                    return handleImageProxy(resolved);
                }
            }

            String ct = conn.getContentType();
            String mime = (ct != null && ct.contains(";")) ? ct.split(";")[0].trim() : (ct != null ? ct : "image/jpeg");
            Map<String, String> headers = defaultCorsHeaders();
            headers.put("Cache-Control", "public, max-age=86400");
            return new WebResourceResponse(mime, null, 200, "OK", headers, conn.getInputStream());
        } catch (Exception e) {
            return new WebResourceResponse("text/plain", "UTF-8", 502, "Bad Gateway", defaultCorsHeaders(),
                    new ByteArrayInputStream(new byte[0]));
        }
    }

    private WebResourceResponse handleStreamProxy(String rawUrl, String customRef, Map<String, String> reqHeaders) {
        if (rawUrl == null || rawUrl.isEmpty()) {
            return new WebResourceResponse("text/plain", "UTF-8", 400, "Bad Request", defaultCorsHeaders(),
                    new ByteArrayInputStream(new byte[0]));
        }
        try {
            String referer = (customRef != null && !customRef.isEmpty()) ? customRef : inferReferer(rawUrl);
            boolean isM3u8 = rawUrl.toLowerCase(Locale.ROOT).contains(".m3u8");

            HttpURLConnection conn = openConfiguredConnection(rawUrl, 12000);
            if (!referer.isEmpty()) conn.setRequestProperty("Referer", referer);
            if (!isM3u8 && reqHeaders != null) {
                for (Map.Entry<String, String> entry : reqHeaders.entrySet()) {
                    if ("Range".equalsIgnoreCase(entry.getKey())) {
                        conn.setRequestProperty("Range", entry.getValue());
                    }
                }
            }

            int status = conn.getResponseCode();
            if (status >= 300 && status < 400) {
                String loc = conn.getHeaderField("Location");
                if (loc != null) {
                    String resolved = new URL(new URL(rawUrl), loc).toString();
                    conn.disconnect();
                    return handleStreamProxy(resolved, customRef, reqHeaders);
                }
            }

            if (isM3u8) {
                String text = readStreamAsString(conn);
                conn.disconnect();
                if (text.trim().startsWith("#EXTM3U")) {
                    String rewritten = rewriteM3u8(text, new URL(rawUrl), customRef);
                    byte[] bytes = rewritten.getBytes(StandardCharsets.UTF_8);
                    return new WebResourceResponse(
                            "application/vnd.apple.mpegurl",
                            "UTF-8",
                            200,
                            "OK",
                            defaultCorsHeaders(),
                            new ByteArrayInputStream(bytes)
                    );
                }
            }

            String ct = conn.getContentType();
            String mime = (ct != null && ct.contains(";")) ? ct.split(";")[0].trim() : (ct != null ? ct : "video/mp2t");
            Map<String, String> respHeaders = defaultCorsHeaders();
            String contentRange = conn.getHeaderField("Content-Range");
            if (contentRange != null) respHeaders.put("Content-Range", contentRange);
            String acceptRanges = conn.getHeaderField("Accept-Ranges");
            if (acceptRanges != null) respHeaders.put("Accept-Ranges", acceptRanges);
            String contentLength = conn.getHeaderField("Content-Length");
            if (contentLength != null) respHeaders.put("Content-Length", contentLength);

            int safeStatus = (status == 206) ? 206 : 200;
            String reason = (safeStatus == 206) ? "Partial Content" : "OK";
            return new WebResourceResponse(mime, null, safeStatus, reason, respHeaders, conn.getInputStream());
        } catch (Exception e) {
            return new WebResourceResponse("text/plain", "UTF-8", 502, "Bad Gateway", defaultCorsHeaders(),
                    new ByteArrayInputStream(new byte[0]));
        }
    }

    private String rewriteM3u8(String content, URL baseUrl, String customRef) {
        String refSuffix = "";
        try {
            if (customRef != null && !customRef.isEmpty()) {
                refSuffix = "&referer=" + URLEncoder.encode(customRef, "UTF-8");
            }
        } catch (Exception ignored) {
        }

        StringBuilder sb = new StringBuilder();
        String[] lines = content.split("\\r?\\n");
        Pattern uriPattern = Pattern.compile("URI=\"([^\"]+)\"");

        for (String line : lines) {
            String trimmed = line.trim();
            if (trimmed.isEmpty()) {
                sb.append("\n");
                continue;
            }
            if (trimmed.startsWith("#")) {
                Matcher m = uriPattern.matcher(trimmed);
                StringBuffer lineBuf = new StringBuffer();
                while (m.find()) {
                    String wrapped = wrapProxyStreamUrl(m.group(1), baseUrl, refSuffix);
                    m.appendReplacement(lineBuf, Matcher.quoteReplacement("URI=\"" + wrapped + "\""));
                }
                m.appendTail(lineBuf);
                sb.append(lineBuf).append("\n");
            } else {
                sb.append(wrapProxyStreamUrl(trimmed, baseUrl, refSuffix)).append("\n");
            }
        }
        return sb.toString();
    }

    private String wrapProxyStreamUrl(String ref, URL baseUrl, String refSuffix) {
        try {
            String abs = new URL(baseUrl, ref.trim()).toString();
            return APP_ORIGIN + "/__proxy_stream__?url=" + URLEncoder.encode(abs, "UTF-8") + refSuffix;
        } catch (Exception e) {
            return ref;
        }
    }

    private static String readStreamAsString(HttpURLConnection conn) throws Exception {
        InputStream is = conn.getErrorStream() != null && conn.getResponseCode() >= 400
                ? conn.getErrorStream()
                : conn.getInputStream();
        String encoding = conn.getContentEncoding();
        if (encoding != null && encoding.toLowerCase(Locale.ROOT).contains("gzip")) {
            is = new GZIPInputStream(is);
        }
        ByteArrayOutputStream bos = new ByteArrayOutputStream();
        byte[] buf = new byte[8192];
        int n;
        int total = 0;
        int maxBytes = 8 * 1024 * 1024;
        while ((n = is.read(buf)) != -1) {
            total += n;
            if (total > maxBytes) break;
            bos.write(buf, 0, n);
        }
        is.close();
        return new String(bos.toByteArray(), StandardCharsets.UTF_8);
    }

    private byte[] downloadBytesWithRetry(String urlStr, String referer, int retries) throws Exception {
        Exception lastErr = null;
        for (int attempt = 0; attempt <= retries; attempt++) {
            HttpURLConnection conn = null;
            try {
                conn = openConfiguredConnection(urlStr, 15000);
                String ref = (referer != null && !referer.isEmpty()) ? referer : inferReferer(urlStr);
                if (!ref.isEmpty()) conn.setRequestProperty("Referer", ref);
                int code = conn.getResponseCode();
                if (code >= 300 && code < 400) {
                    String loc = conn.getHeaderField("Location");
                    if (loc != null) {
                        String next = new URL(new URL(urlStr), loc).toString();
                        conn.disconnect();
                        return downloadBytesWithRetry(next, referer, retries - attempt);
                    }
                }
                if (code < 200 || code >= 400) {
                    throw new IOException("HTTP " + code);
                }
                InputStream is = conn.getInputStream();
                ByteArrayOutputStream bos = new ByteArrayOutputStream();
                byte[] buf = new byte[16384];
                int n;
                while ((n = is.read(buf)) != -1) {
                    bos.write(buf, 0, n);
                }
                is.close();
                return bos.toByteArray();
            } catch (Exception e) {
                lastErr = e;
                if (attempt < retries) {
                    Thread.sleep(400L * (attempt + 1));
                }
            } finally {
                if (conn != null) conn.disconnect();
            }
        }
        throw lastErr != null ? lastErr : new IOException("Download failed");
    }

    private static byte[] decryptAes128(byte[] data, byte[] key, int seq, String ivHex) throws Exception {
        byte[] iv = new byte[16];
        if (ivHex != null && !ivHex.isEmpty()) {
            String clean = ivHex.startsWith("0x") || ivHex.startsWith("0X") ? ivHex.substring(2) : ivHex;
            while (clean.length() < 32) clean = "0" + clean;
            for (int i = 0; i < 16; i++) {
                iv[i] = (byte) Integer.parseInt(clean.substring(i * 2, i * 2 + 2), 16);
            }
        } else {
            iv[12] = (byte) ((seq >> 24) & 0xFF);
            iv[13] = (byte) ((seq >> 16) & 0xFF);
            iv[14] = (byte) ((seq >> 8) & 0xFF);
            iv[15] = (byte) (seq & 0xFF);
        }
        Cipher cipher = Cipher.getInstance("AES/CBC/PKCS5Padding");
        cipher.init(Cipher.DECRYPT_MODE, new SecretKeySpec(key, "AES"), new IvParameterSpec(iv));
        return cipher.doFinal(data);
    }

    private static class SegmentJob {
        int index;
        int seq;
        double duration;
        String url;
        boolean encrypted;
        String keyUrl;
        String ivHex;
    }

    private void runDownloadTask(final JSONObject task) {
        final String taskId = task.optString("id");
        try {
            synchronized (dlLock) {
                task.put("status", "downloading");
                task.remove("error");
                persistDownloadsLocked();
            }

            String srcUrl = task.optString("sourceUrl");
            String referer = task.optString("referer", "");
            boolean isMp4 = srcUrl.toLowerCase(Locale.ROOT).contains(".mp4");

            if (isMp4) {
                runMp4Download(task, srcUrl, referer);
            } else {
                runHlsDownload(task, srcUrl, referer);
            }
        } catch (Exception e) {
            synchronized (dlLock) {
                if (cancelledTaskIds.contains(taskId)) return;
                try {
                    task.put("status", "failed");
                    task.put("speedBps", 0);
                    task.put("error", e.getMessage() != null ? e.getMessage() : "下载失败");
                    persistDownloadsLocked();
                } catch (Exception ignored) {
                }
            }
        }
    }

    private void runMp4Download(JSONObject task, String mp4Url, String referer) throws Exception {
        String taskId = task.optString("id");
        String fileName = sanitizeName(task.optString("title")) + "_"
                + sanitizeName(task.optString("episodeTitle")) + "_"
                + taskId.substring(Math.max(0, taskId.length() - 4)) + ".mp4";
        File outFile = new File(downloadsDir, fileName);

        HttpURLConnection conn = openConfiguredConnection(mp4Url, 20000);
        String ref = (referer != null && !referer.isEmpty()) ? referer : inferReferer(mp4Url);
        if (!ref.isEmpty()) conn.setRequestProperty("Referer", ref);

        int code = conn.getResponseCode();
        if (code < 200 || code >= 400) {
            conn.disconnect();
            throw new IOException("HTTP " + code);
        }

        long totalLen = conn.getContentLengthLong();
        InputStream is = conn.getInputStream();
        FileOutputStream fos = new FileOutputStream(outFile);
        byte[] buf = new byte[32768];
        int n;
        long downloaded = 0;
        long lastTick = System.currentTimeMillis();
        long lastBytes = 0;

        try {
            while ((n = is.read(buf)) != -1) {
                synchronized (dlLock) {
                    if (cancelledTaskIds.contains(taskId)) {
                        throw new IOException("CANCELLED");
                    }
                }
                fos.write(buf, 0, n);
                downloaded += n;
                long now = System.currentTimeMillis();
                if (now - lastTick >= 600) {
                    long speed = ((downloaded - lastBytes) * 1000L) / Math.max(1L, now - lastTick);
                    lastTick = now;
                    lastBytes = downloaded;
                    synchronized (dlLock) {
                        task.put("fileName", fileName);
                        task.put("filePath", outFile.getAbsolutePath());
                        task.put("downloadedBytes", downloaded);
                        task.put("speedBps", speed);
                        if (totalLen > 0) {
                            task.put("progress", Math.min(99, (int) ((downloaded * 100L) / totalLen)));
                        }
                        persistDownloadsLocked();
                    }
                }
            }
            fos.flush();
        } finally {
            fos.close();
            is.close();
            conn.disconnect();
        }

        synchronized (dlLock) {
            task.put("fileName", fileName);
            task.put("filePath", outFile.getAbsolutePath());
            task.put("downloadedBytes", downloaded);
            task.put("progress", 100);
            task.put("speedBps", 0);
            task.put("status", "completed");
            task.put("completedAt", isoNow());
            task.put("offlinePlayUrl", APP_ORIGIN + "/__offline__/" + taskId + "/media");
            persistDownloadsLocked();
        }
    }

    private void runHlsDownload(JSONObject task, String initialUrl, final String referer) throws Exception {
        final String taskId = task.optString("id");
        String currentUrl = initialUrl;
        String playlist = new String(downloadBytesWithRetry(currentUrl, referer, 2), StandardCharsets.UTF_8);

        if (!playlist.contains("#EXTM3U")) {
            throw new IOException("目标不是有效的 M3U8 视频流");
        }

        // Master playlist resolution
        if (playlist.contains("#EXT-X-STREAM-INF")) {
            String[] lines = playlist.split("\\r?\\n");
            long bestBw = -1;
            String bestSub = null;
            Pattern bwPat = Pattern.compile("BANDWIDTH=(\\d+)", Pattern.CASE_INSENSITIVE);
            for (int i = 0; i < lines.length; i++) {
                String l = lines[i].trim();
                if (l.startsWith("#EXT-X-STREAM-INF")) {
                    Matcher m = bwPat.matcher(l);
                    long bw = m.find() ? Long.parseLong(m.group(1)) : 0;
                    for (int j = i + 1; j < lines.length; j++) {
                        String sub = lines[j].trim();
                        if (!sub.isEmpty() && !sub.startsWith("#")) {
                            if (bw >= bestBw) {
                                bestBw = bw;
                                bestSub = new URL(new URL(currentUrl), sub).toString();
                            }
                            break;
                        }
                    }
                }
            }
            if (bestSub != null) {
                currentUrl = bestSub;
                playlist = new String(downloadBytesWithRetry(currentUrl, referer, 2), StandardCharsets.UTF_8);
            }
        }

        String[] lines = playlist.split("\\r?\\n");
        int mediaSeq = 0;
        int targetDuration = 10;
        boolean enc = false;
        String keyUrl = null;
        String ivHex = null;
        double pendingDur = 5.0;
        List<SegmentJob> segments = new ArrayList<>();
        Pattern uriPat = Pattern.compile("URI=\"([^\"]+)\"", Pattern.CASE_INSENSITIVE);
        Pattern ivPat = Pattern.compile("IV=(0x[0-9a-fA-F]+)", Pattern.CASE_INSENSITIVE);

        for (String rawLine : lines) {
            String line = rawLine.trim();
            if (line.isEmpty()) continue;
            if (line.startsWith("#EXT-X-MEDIA-SEQUENCE:")) {
                try {
                    mediaSeq = Integer.parseInt(line.substring(22).trim());
                } catch (Exception ignored) {
                }
            } else if (line.startsWith("#EXT-X-TARGETDURATION:")) {
                try {
                    targetDuration = Math.max(targetDuration, (int) Math.ceil(Double.parseDouble(line.substring(22).trim())));
                } catch (Exception ignored) {
                }
            } else if (line.startsWith("#EXT-X-KEY:")) {
                if (line.toUpperCase(Locale.ROOT).contains("METHOD=AES-128")) {
                    enc = true;
                    Matcher um = uriPat.matcher(line);
                    keyUrl = um.find() ? new URL(new URL(currentUrl), um.group(1)).toString() : null;
                    Matcher im = ivPat.matcher(line);
                    ivHex = im.find() ? im.group(1) : null;
                } else {
                    enc = false;
                    keyUrl = null;
                    ivHex = null;
                }
            } else if (line.startsWith("#EXTINF:")) {
                try {
                    String num = line.substring(8).split(",")[0].trim();
                    pendingDur = Double.parseDouble(num);
                } catch (Exception ignored) {
                }
            } else if (!line.startsWith("#")) {
                SegmentJob job = new SegmentJob();
                job.index = segments.size();
                job.seq = mediaSeq + job.index;
                job.duration = pendingDur;
                job.url = new URL(new URL(currentUrl), line).toString();
                job.encrypted = enc;
                job.keyUrl = keyUrl;
                job.ivHex = ivHex;
                segments.add(job);
                pendingDur = 5.0;
            }
        }

        if (segments.isEmpty()) {
            throw new IOException("M3U8 未包含可下载分片");
        }

        String fileName = sanitizeName(task.optString("title")) + "_"
                + sanitizeName(task.optString("episodeTitle")) + "_"
                + taskId.substring(Math.max(0, taskId.length() - 4)) + ".ts";
        File outFile = new File(downloadsDir, fileName);
        File m3u8File = new File(downloadsDir, taskId + ".m3u8");

        synchronized (dlLock) {
            task.put("fileName", fileName);
            task.put("filePath", outFile.getAbsolutePath());
            task.put("totalSegments", segments.size());
            task.put("doneSegments", 0);
            persistDownloadsLocked();
        }

        final Map<String, byte[]> keyCache = new HashMap<>();
        FileOutputStream fos = new FileOutputStream(outFile);
        StringBuilder m3u8Out = new StringBuilder();
        m3u8Out.append("#EXTM3U\n#EXTM3U-OFFLINE\n#EXT-X-VERSION:4\n");
        m3u8Out.append("#EXT-X-TARGETDURATION:").append(targetDuration).append("\n");
        m3u8Out.append("#EXT-X-PLAYLIST-TYPE:VOD\n#EXT-X-MEDIA-SEQUENCE:0\n");

        long byteOffset = 0L;
        long lastSpeedTick = System.currentTimeMillis();
        long bytesSinceTick = 0L;
        int batchSize = 5;

        try {
            for (int start = 0; start < segments.size(); start += batchSize) {
                synchronized (dlLock) {
                    if (cancelledTaskIds.contains(taskId)) {
                        throw new IOException("CANCELLED");
                    }
                }
                int end = Math.min(segments.size(), start + batchSize);
                List<SegmentJob> batch = segments.subList(start, end);

                for (SegmentJob sj : batch) {
                    if (sj.encrypted && sj.keyUrl != null && !keyCache.containsKey(sj.keyUrl)) {
                        keyCache.put(sj.keyUrl, downloadBytesWithRetry(sj.keyUrl, referer, 2));
                    }
                }

                List<Future<byte[]>> futures = new ArrayList<>();
                for (final SegmentJob sj : batch) {
                    futures.add(segmentPool.submit(new Callable<byte[]>() {
                        @Override
                        public byte[] call() throws Exception {
                            byte[] raw = downloadBytesWithRetry(sj.url, referer, 2);
                            if (sj.encrypted && sj.keyUrl != null && keyCache.containsKey(sj.keyUrl)) {
                                return decryptAes128(raw, keyCache.get(sj.keyUrl), sj.seq, sj.ivHex);
                            }
                            return raw;
                        }
                    }));
                }

                for (int i = 0; i < futures.size(); i++) {
                    byte[] segBytes = futures.get(i).get();
                    SegmentJob sj = batch.get(i);
                    fos.write(segBytes);
                    m3u8Out.append(String.format(Locale.US, "#EXTINF:%.3f,\n", sj.duration));
                    m3u8Out.append("#EXT-X-BYTERANGE:").append(segBytes.length).append("@").append(byteOffset).append("\n");
                    m3u8Out.append(APP_ORIGIN).append("/__offline__/").append(taskId).append("/media\n");
                    byteOffset += segBytes.length;
                    bytesSinceTick += segBytes.length;
                }

                long now = System.currentTimeMillis();
                long speed = 0L;
                if (now - lastSpeedTick >= 500) {
                    speed = (bytesSinceTick * 1000L) / Math.max(1L, now - lastSpeedTick);
                    lastSpeedTick = now;
                    bytesSinceTick = 0L;
                }

                synchronized (dlLock) {
                    task.put("doneSegments", end);
                    task.put("downloadedBytes", byteOffset);
                    task.put("progress", Math.min(99, (end * 100) / segments.size()));
                    if (speed > 0) task.put("speedBps", speed);
                    persistDownloadsLocked();
                }
            }
            fos.flush();
        } finally {
            fos.close();
        }

        m3u8Out.append("#EXT-X-ENDLIST\n");
        FileOutputStream mfos = new FileOutputStream(m3u8File);
        mfos.write(m3u8Out.toString().getBytes(StandardCharsets.UTF_8));
        mfos.flush();
        mfos.close();

        synchronized (dlLock) {
            task.put("doneSegments", segments.size());
            task.put("downloadedBytes", byteOffset);
            task.put("progress", 100);
            task.put("speedBps", 0);
            task.put("status", "completed");
            task.put("completedAt", isoNow());
            task.put("offlinePlayUrl", APP_ORIGIN + "/__offline__/" + taskId + "/index.m3u8");
            persistDownloadsLocked();
        }
    }

    private String guessMimeType(String path) {
        String lower = path.toLowerCase(Locale.ROOT);
        if (lower.endsWith(".html")) return "text/html";
        if (lower.endsWith(".js") || lower.endsWith(".mjs")) return "application/javascript";
        if (lower.endsWith(".css")) return "text/css";
        if (lower.endsWith(".svg")) return "image/svg+xml";
        if (lower.endsWith(".png")) return "image/png";
        if (lower.endsWith(".webp")) return "image/webp";
        if (lower.endsWith(".woff2")) return "font/woff2";
        if (lower.endsWith(".json") || lower.endsWith(".webmanifest")) return "application/json";
        if (lower.endsWith(".ico")) return "image/x-icon";
        return "application/octet-stream";
    }

    public class KazeNativeBridge {
        @JavascriptInterface
        public String getPlatformInfo() {
            return "android-native-1.1.0";
        }

        @JavascriptInterface
        public void httpFetchAsync(
                final String reqId,
                final String urlStr,
                final String method,
                final String headersJson,
                final String body
        ) {
            httpPool.submit(new Runnable() {
                @Override
                public void run() {
                    HttpURLConnection conn = null;
                    try {
                        conn = openConfiguredConnection(urlStr, 10000);
                        String m = (method == null || method.isEmpty()) ? "GET" : method.toUpperCase(Locale.ROOT);
                        conn.setRequestMethod(m);
                        conn.setRequestProperty("Accept", "application/json, text/plain, text/html, */*");
                        conn.setRequestProperty("Accept-Encoding", "gzip");

                        String autoRef = inferReferer(urlStr);
                        if (!autoRef.isEmpty()) {
                            conn.setRequestProperty("Referer", autoRef);
                        }

                        if (headersJson != null && !headersJson.isEmpty()) {
                            JSONObject hdrs = new JSONObject(headersJson);
                            Iterator<String> keys = hdrs.keys();
                            while (keys.hasNext()) {
                                String k = keys.next();
                                conn.setRequestProperty(k, hdrs.optString(k));
                            }
                        }

                        if (("POST".equals(m) || "PUT".equals(m)) && body != null && !body.isEmpty()) {
                            conn.setDoOutput(true);
                            if (conn.getRequestProperty("Content-Type") == null) {
                                conn.setRequestProperty("Content-Type", "application/json; charset=UTF-8");
                            }
                            byte[] outBytes = body.getBytes(StandardCharsets.UTF_8);
                            OutputStream os = conn.getOutputStream();
                            os.write(outBytes);
                            os.flush();
                            os.close();
                        }

                        int code = conn.getResponseCode();
                        if (code >= 200 && code < 400) {
                            String result = readStreamAsString(conn);
                            deliverJsResult(reqId, true, result);
                        } else {
                            deliverJsResult(reqId, false, "HTTP " + code);
                        }
                    } catch (Exception e) {
                        deliverJsResult(reqId, false, e.getMessage() != null ? e.getMessage() : "Network error");
                    } finally {
                        if (conn != null) conn.disconnect();
                    }
                }
            });
        }

        @JavascriptInterface
        public String setDownloadDir(String folderInput) {
            try {
                String cleaned = folderInput == null ? "" : folderInput.trim();
                cleaned = cleaned.replaceAll("[<>:\"/\\\\|?*\\x00-\\x1F]+", "_").trim();
                if (cleaned.isEmpty()) cleaned = "MintBox";
                File target = new File(downloadsBaseDir, cleaned);
                if (!target.exists()) target.mkdirs();
                downloadSubdirName = cleaned;
                downloadsDir = target;
                getSharedPreferences("kazetv_prefs", MODE_PRIVATE)
                        .edit()
                        .putString("download_subdir", cleaned)
                        .apply();
                JSONObject out = new JSONObject();
                out.put("ok", true);
                out.put("downloadsDir", target.getAbsolutePath());
                out.put("subdir", cleaned);
                return out.toString();
            } catch (Exception e) {
                return "{\"ok\":false,\"error\":\"更改保存目录失败\"}";
            }
        }

        @JavascriptInterface
        public String listDownloads() {
            synchronized (dlLock) {
                try {
                    JSONObject res = new JSONObject();
                    JSONArray arr = new JSONArray();
                    for (JSONObject t : downloadTasks) {
                        arr.put(new JSONObject(t.toString()));
                    }
                    res.put("downloads", arr);
                    res.put("downloadsDir", downloadsDir.getAbsolutePath());
                    return res.toString();
                } catch (Exception e) {
                    return "{\"downloads\":[]}";
                }
            }
        }

        @JavascriptInterface
        public String enqueueDownload(String itemJson) {
            try {
                JSONObject in = new JSONObject(itemJson);
                String title = in.optString("title", "视频").trim();
                String epTitle = in.optString("episodeTitle", "第1集").trim();
                String srcUrl = in.optString("sourceUrl", "").trim();
                if (srcUrl.isEmpty()) {
                    return "{\"error\":\"缺少下载地址\"}";
                }

                synchronized (dlLock) {
                    for (JSONObject ex : downloadTasks) {
                        String st = ex.optString("status");
                        if (title.equals(ex.optString("title"))
                                && epTitle.equals(ex.optString("episodeTitle"))
                                && ("completed".equals(st) || "downloading".equals(st) || "queued".equals(st))) {
                            return ex.toString();
                        }
                    }

                    String id = "adl-" + Long.toString(System.currentTimeMillis(), 36)
                            + "-" + Integer.toString((int) (Math.random() * 46656), 36);
                    boolean isMp4 = srcUrl.toLowerCase(Locale.ROOT).contains(".mp4");

                    final JSONObject task = new JSONObject();
                    task.put("id", id);
                    task.put("title", title);
                    task.put("episodeTitle", epTitle);
                    task.put("cover", in.optString("cover", ""));
                    task.put("category", in.optString("category", "tv"));
                    task.put("sourceId", in.optString("sourceId", ""));
                    task.put("sourceName", in.optString("sourceName", ""));
                    task.put("vodId", in.optString("vodId", ""));
                    task.put("routeIndex", in.optInt("routeIndex", 0));
                    task.put("episodeIndex", in.optInt("episodeIndex", 0));
                    task.put("sourceUrl", srcUrl);
                    task.put("referer", in.optString("referer", ""));
                    task.put("streamType", isMp4 ? "mp4" : "hls");
                    task.put("status", "queued");
                    task.put("progress", 0);
                    task.put("downloadedBytes", 0);
                    task.put("createdAt", isoNow());

                    cancelledTaskIds.remove(id);
                    downloadTasks.add(0, task);
                    persistDownloadsLocked();

                    downloadQueuePool.submit(new Runnable() {
                        @Override
                        public void run() {
                            runDownloadTask(task);
                        }
                    });
                    return task.toString();
                }
            } catch (Exception e) {
                return "{\"error\":\"创建下载任务失败\"}";
            }
        }

        @JavascriptInterface
        public String retryDownload(String taskId) {
            synchronized (dlLock) {
                for (final JSONObject t : downloadTasks) {
                    if (taskId.equals(t.optString("id"))) {
                        try {
                            cancelledTaskIds.remove(taskId);
                            t.put("status", "queued");
                            t.put("progress", 0);
                            t.put("downloadedBytes", 0);
                            t.remove("error");
                            persistDownloadsLocked();
                            downloadQueuePool.submit(new Runnable() {
                                @Override
                                public void run() {
                                    runDownloadTask(t);
                                }
                            });
                            return t.toString();
                        } catch (Exception ignored) {
                        }
                    }
                }
            }
            return "{\"error\":\"任务不存在\"}";
        }

        @JavascriptInterface
        public String deleteDownload(String taskId) {
            synchronized (dlLock) {
                cancelledTaskIds.add(taskId);
                Iterator<JSONObject> it = downloadTasks.iterator();
                while (it.hasNext()) {
                    JSONObject t = it.next();
                    if (taskId.equals(t.optString("id"))) {
                        String fp = t.optString("filePath");
                        if (!fp.isEmpty()) {
                            File f = new File(fp);
                            if (f.exists()) f.delete();
                        }
                        File m3 = new File(downloadsDir, taskId + ".m3u8");
                        if (m3.exists()) m3.delete();
                        it.remove();
                        break;
                    }
                }
                persistDownloadsLocked();
            }
            return listDownloads();
        }

        @JavascriptInterface
        public String exportDownloadToPublic(final String taskId) {
            File srcFile = null;
            String fileName = "video.ts";
            String streamType = "hls";
            synchronized (dlLock) {
                for (JSONObject t : downloadTasks) {
                    if (taskId.equals(t.optString("id"))) {
                        String fp = t.optString("filePath");
                        fileName = t.optString("fileName", "video.ts");
                        streamType = t.optString("streamType", "hls");
                        if (!fp.isEmpty()) srcFile = new File(fp);
                        break;
                    }
                }
            }
            if (srcFile == null || !srcFile.exists()) {
                return "{\"ok\":false,\"message\":\"本地视频文件不存在\"}";
            }

            try {
                String mime = "mp4".equalsIgnoreCase(streamType) ? "video/mp4" : "video/mp2t";
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    ContentValues values = new ContentValues();
                    values.put(MediaStore.Downloads.DISPLAY_NAME, fileName);
                    values.put(MediaStore.Downloads.MIME_TYPE, mime);
                    values.put(MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS + "/" + downloadSubdirName);
                    ContentResolver resolver = getContentResolver();
                    Uri uri = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values);
                    if (uri == null) throw new IOException("无法写入系统下载目录");
                    OutputStream os = resolver.openOutputStream(uri);
                    FileInputStream fis = new FileInputStream(srcFile);
                    byte[] buf = new byte[32768];
                    int n;
                    while ((n = fis.read(buf)) != -1) {
                        os.write(buf, 0, n);
                    }
                    fis.close();
                    os.flush();
                    os.close();
                } else {
                    File pubDir = new File(Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS), "KazeTV");
                    if (!pubDir.exists()) pubDir.mkdirs();
                    File dest = new File(pubDir, fileName);
                    FileInputStream fis = new FileInputStream(srcFile);
                    FileOutputStream fos = new FileOutputStream(dest);
                    byte[] buf = new byte[32768];
                    int n;
                    while ((n = fis.read(buf)) != -1) {
                        fos.write(buf, 0, n);
                    }
                    fis.close();
                    fos.flush();
                    fos.close();
                }
                final String finalName = fileName;
                runOnUiThread(new Runnable() {
                    @Override
                    public void run() {
                        Toast.makeText(MainActivity.this, "已导出至手机「Download/" + downloadSubdirName + "/" + finalName + "」", Toast.LENGTH_LONG).show();
                    }
                });
                return "{\"ok\":true,\"message\":\"已导出到手机 Download/" + downloadSubdirName + " 目录\"}";
            } catch (Exception e) {
                return "{\"ok\":false,\"message\":\"" + (e.getMessage() != null ? e.getMessage().replace("\"", "'") : "导出失败") + "\"}";
            }
        }
    }

    private void deliverJsResult(final String reqId, final boolean ok, final String payload) {
        final String js = "window.__onKazeNativeHttp && window.__onKazeNativeHttp("
                + JSONObject.quote(reqId) + ","
                + (ok ? "true" : "false") + ","
                + JSONObject.quote(payload != null ? payload : "")
                + ");";
        runOnUiThread(new Runnable() {
            @Override
            public void run() {
                if (webView != null) {
                    webView.evaluateJavascript(js, null);
                }
            }
        });
    }

    @SuppressWarnings("deprecation")
    @Override
    public void onBackPressed() {
        if (customFullscreenView != null && webView != null) {
            webView.getWebChromeClient().onHideCustomView();
            return;
        }
        if (webView != null) {
            webView.evaluateJavascript(
                    "Boolean(window.__kazeHandleBack && window.__kazeHandleBack())",
                    new ValueCallback<String>() {
                        @Override
                        public void onReceiveValue(String value) {
                            if ("true".equals(value)) {
                                return;
                            }
                            long now = System.currentTimeMillis();
                            if (now - lastBackPressTime < 2000) {
                                finish();
                            } else {
                                lastBackPressTime = now;
                                Toast.makeText(MainActivity.this, "再按一次退出 MintBox", Toast.LENGTH_SHORT).show();
                            }
                        }
                    }
            );
            return;
        }
        super.onBackPressed();
    }

    @Override
    protected void onDestroy() {
        httpPool.shutdownNow();
        downloadQueuePool.shutdownNow();
        segmentPool.shutdownNow();
        if (webView != null) {
            webView.destroy();
            webView = null;
        }
        super.onDestroy();
    }
}
