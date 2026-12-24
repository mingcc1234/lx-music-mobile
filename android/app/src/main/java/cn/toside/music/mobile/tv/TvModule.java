package cn.toside.music.mobile.tv;

import android.app.Activity;
import android.content.res.Configuration;
import android.content.pm.PackageManager;
import android.os.Build;
import android.util.DisplayMetrics;
import android.view.KeyEvent;
import android.view.View;
import android.widget.EditText;

import com.facebook.react.bridge.Arguments;
import com.facebook.react.bridge.Promise;
import com.facebook.react.bridge.ReadableMap;
import com.facebook.react.bridge.ReadableMapKeySetIterator;
import com.facebook.react.bridge.ReactApplicationContext;
import com.facebook.react.bridge.ReactContext;
import com.facebook.react.bridge.ReactContextBaseJavaModule;
import com.facebook.react.bridge.ReactMethod;
import com.facebook.react.bridge.WritableMap;
import com.facebook.react.modules.core.DeviceEventManagerModule;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.InetSocketAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.net.URL;
import java.net.URLDecoder;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;

/**
 * 电视大屏与 K歌相关原生能力：
 * 1. 电视设备识别信息
 * 2. 遥控器方向键/确定键事件转发给 JS 焦点系统
 * 3. K歌扫码点歌局域网 HTTP 服务（请求通过 JS 桥接处理）
 */
public class TvModule extends ReactContextBaseJavaModule {
  private static final String EVENT_TV_KEY = "tvKeyEvent";
  private static final String EVENT_KTV_REQUEST = "ktvRequest";
  // 需大于 JS 侧长轮询挂起时间（10 秒）与搜索超时（7 秒）
  private static final long KTV_REQUEST_TIMEOUT = 20000;

  private static TvModule instance;
  private static boolean remoteKeyEnabled = false;

  private final ReactApplicationContext reactContext;
  private volatile String ktvHtmlCache = null;
  private volatile String remoteHtmlCache = null;
  private volatile String commonJsCache = null;
  private volatile String commonCssCache = null;

  private ServerSocket ktvServerSocket = null;
  private Thread ktvServerThread = null;
  private final Map<String, PendingRequest> pendingRequests = new ConcurrentHashMap<>();
  private final AtomicInteger requestIdGenerator = new AtomicInteger(0);

  TvModule(ReactApplicationContext reactContext) {
    super(reactContext);
    this.reactContext = reactContext;
    instance = this;
  }

  @Override
  public String getName() {
    return "TvModule";
  }

  @ReactMethod
  public void addListener(String eventName) {
  }

  @ReactMethod
  public void removeListeners(Integer count) {
  }

  @ReactMethod
  public void getTvInfo(Promise promise) {
    try {
      Configuration config = reactContext.getResources().getConfiguration();
      PackageManager pm = reactContext.getPackageManager();
      DisplayMetrics metrics = reactContext.getResources().getDisplayMetrics();

      int uiModeType = config.uiMode & Configuration.UI_MODE_TYPE_MASK;
      boolean isTvUiMode = uiModeType == Configuration.UI_MODE_TYPE_TELEVISION;
      boolean isCarUiMode = uiModeType == Configuration.UI_MODE_TYPE_CAR;

      WritableMap info = Arguments.createMap();
      info.putInt("uiModeType", uiModeType);
      info.putBoolean("isTvUiMode", isTvUiMode);
      info.putBoolean("isCarUiMode", isCarUiMode);
      info.putBoolean("hasTelevision", pm.hasSystemFeature(PackageManager.FEATURE_TELEVISION));
      info.putBoolean("hasLeanback", pm.hasSystemFeature("android.software.leanback"));
      info.putBoolean("hasTouch", pm.hasSystemFeature(PackageManager.FEATURE_TOUCHSCREEN));
      info.putBoolean("isLandscape", metrics.widthPixels >= metrics.heightPixels);
      info.putInt("widthPx", metrics.widthPixels);
      info.putInt("heightPx", metrics.heightPixels);
      info.putInt("densityDpi", metrics.densityDpi);
      info.putInt("sdkInt", Build.VERSION.SDK_INT);
      promise.resolve(info);
    } catch (Exception e) {
      promise.reject("TV_INFO_ERROR", e);
    }
  }

  /**
   * 是否拦截遥控器按键。仅在 JS 层存在可焦点页面时开启，避免影响普通界面。
   */
  @ReactMethod
  public void setRemoteKeyEnabled(boolean enabled, Promise promise) {
    remoteKeyEnabled = enabled;
    promise.resolve(true);
  }

  /**
   * 轻量探测请求：支持 HEAD 或带 Range 的 GET，只获取响应头后立即断开，不读取响应体，
   * 避免部分服务器忽略 Range/HEAD 返回整个音频文件导致内存溢出
   */
  @ReactMethod
  public void probeUrl(final String url, final String method, final ReadableMap headers, final int timeoutMs, final Promise promise) {
    new Thread(new Runnable() {
      @Override
      public void run() {
        HttpURLConnection connection = null;
        try {
          String currentUrl = url;
          int status = 0;
          String statusMessage = "";
          boolean isHead = method != null && method.equalsIgnoreCase("HEAD");
          for (int i = 0; i < 5; i++) {
            URL target = new URL(currentUrl);
            connection = (HttpURLConnection) target.openConnection();
            connection.setRequestMethod(isHead ? "HEAD" : "GET");
            connection.setConnectTimeout(timeoutMs);
            connection.setReadTimeout(timeoutMs);
            connection.setInstanceFollowRedirects(false);
            connection.setRequestProperty("Accept", "*/*");
            if (headers != null) {
              ReadableMapKeySetIterator iterator = headers.keySetIterator();
              while (iterator.hasNextKey()) {
                String key = iterator.nextKey();
                try {
                  String value = headers.getString(key);
                  if (value != null) connection.setRequestProperty(key, value);
                } catch (Exception ignored) {
                }
              }
            }
            status = connection.getResponseCode();
            statusMessage = connection.getResponseMessage();
            if (status == 301 || status == 302 || status == 303 || status == 307 || status == 308) {
              String location = connection.getHeaderField("Location");
              connection.disconnect();
              connection = null;
              if (location == null || location.isEmpty()) break;
              currentUrl = new URL(target, location).toString();
              continue;
            }
            break;
          }
          if (connection == null) throw new Exception("redirect failed");
          WritableMap responseHeaders = Arguments.createMap();
          Map<String, List<String>> headerFields = connection.getHeaderFields();
          if (headerFields != null) {
            for (Map.Entry<String, List<String>> entry : headerFields.entrySet()) {
              String key = entry.getKey();
              if (key == null) continue;
              List<String> values = entry.getValue();
              StringBuilder valueBuilder = new StringBuilder();
              if (values != null) {
                for (int i = 0; i < values.size(); i++) {
                  if (i > 0) valueBuilder.append(", ");
                  valueBuilder.append(values.get(i));
                }
              }
              responseHeaders.putString(key.toLowerCase(), valueBuilder.toString());
            }
          }
          String contentType = connection.getContentType();
          long contentLength = -1;
          String contentRange = connection.getHeaderField("Content-Range");
          if (contentRange != null) {
            int slash = contentRange.lastIndexOf('/');
            if (slash >= 0) {
              try {
                contentLength = Long.parseLong(contentRange.substring(slash + 1).trim());
              } catch (Exception ignored) {
              }
            }
          }
          if (contentLength <= 0 && status == 200) {
            String lengthHeader = connection.getHeaderField("Content-Length");
            if (lengthHeader != null) {
              try {
                contentLength = Long.parseLong(lengthHeader.trim());
              } catch (Exception ignored) {
              }
            }
          }
          WritableMap result = Arguments.createMap();
          result.putInt("status", status);
          result.putString("statusMessage", statusMessage == null ? "" : statusMessage);
          result.putString("contentType", contentType == null ? "" : contentType);
          result.putDouble("contentLength", contentLength > 0 ? (double) contentLength : -1);
          result.putMap("headers", responseHeaders);
          result.putString("url", currentUrl);
          promise.resolve(result);
        } catch (Exception e) {
          WritableMap result = Arguments.createMap();
          result.putInt("status", 0);
          result.putString("statusMessage", "");
          result.putString("contentType", "");
          result.putDouble("contentLength", -1);
          promise.resolve(result);
        } finally {
          if (connection != null) connection.disconnect();
        }
      }
    }).start();
  }

  /**
   * 由 MainActivity 的 dispatchKeyEvent 调用，将遥控器方向键与确定键转发给 JS。
   */
  public static boolean handleRemoteKeyEvent(Activity activity, KeyEvent event) {
    if (!remoteKeyEnabled || event == null || event.getAction() == KeyEvent.ACTION_MULTIPLE) return false;
    String key = keyCodeToTvKey(event.getKeyCode());
    if (key == null) return false;
    if (activity != null) {
      View focused = activity.getCurrentFocus();
      if (focused instanceof EditText) return false;
    }
    if (event.getAction() == KeyEvent.ACTION_DOWN && event.getRepeatCount() == 0) {
      emitTvKey(key);
    }
    return true;
  }

  private static String keyCodeToTvKey(int keyCode) {
    switch (keyCode) {
      case KeyEvent.KEYCODE_DPAD_UP:
        return "up";
      case KeyEvent.KEYCODE_DPAD_DOWN:
        return "down";
      case KeyEvent.KEYCODE_DPAD_LEFT:
        return "left";
      case KeyEvent.KEYCODE_DPAD_RIGHT:
        return "right";
      case KeyEvent.KEYCODE_DPAD_CENTER:
      case KeyEvent.KEYCODE_ENTER:
      case KeyEvent.KEYCODE_NUMPAD_ENTER:
        return "center";
      case KeyEvent.KEYCODE_MENU:
        return "menu";
      default:
        return null;
    }
  }

  private static void emitTvKey(String key) {
    if (instance == null || instance.reactContext == null) return;
    try {
      WritableMap params = Arguments.createMap();
      params.putString("key", key);
      instance.reactContext
        .getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter.class)
        .emit(EVENT_TV_KEY, params);
    } catch (Exception ignored) {
    }
  }

  /**
   * 启动 K歌扫码点歌 HTTP 服务
   */
  @ReactMethod
  public void startKtvServer(int port, Promise promise) {
    try {
      stopKtvServerInternal();
      final ServerSocket serverSocket = new ServerSocket();
      serverSocket.setReuseAddress(true);
      serverSocket.bind(new InetSocketAddress(port));
      ktvServerSocket = serverSocket;
      ktvServerThread = new Thread(new Runnable() {
        @Override
        public void run() {
          while (!serverSocket.isClosed()) {
            try {
              final Socket socket = serverSocket.accept();
              // 搜索等请求可能耗时较长，每个连接独立线程处理，避免阻塞其他设备
              new Thread(new Runnable() {
                @Override
                public void run() {
                  handleKtvClient(socket);
                }
              }).start();
            } catch (Exception e) {
              if (serverSocket.isClosed()) break;
            }
          }
        }
      });
      ktvServerThread.setDaemon(true);
      ktvServerThread.start();
      promise.resolve(port);
    } catch (Exception e) {
      stopKtvServerInternal();
      promise.reject("KTV_SERVER_ERROR", e);
    }
  }

  @ReactMethod
  public void stopKtvServer(Promise promise) {
    stopKtvServerInternal();
    promise.resolve(true);
  }

  /**
   * JS 层处理完点歌请求后回传 JSON 结果
   */
  @ReactMethod
  public void respondKtvRequest(String requestId, String responseJson) {
    PendingRequest pending = pendingRequests.get(requestId);
    if (pending != null) pending.complete(responseJson);
  }

  private void stopKtvServerInternal() {
    if (ktvServerSocket != null) {
      try {
        ktvServerSocket.close();
      } catch (Exception ignored) {
      }
    }
    ktvServerSocket = null;
    ktvServerThread = null;
    for (PendingRequest pending : pendingRequests.values()) {
      pending.complete("{\"ok\":false,\"error\":\"server_stopped\"}");
    }
    pendingRequests.clear();
  }

  private static class PendingRequest {
    private final CountDownLatch latch = new CountDownLatch(1);
    private volatile String responseJson;

    void complete(String json) {
      if (responseJson != null) return;
      responseJson = json;
      latch.countDown();
    }

    String await() throws InterruptedException {
      if (!latch.await(KTV_REQUEST_TIMEOUT, TimeUnit.MILLISECONDS)) return null;
      return responseJson;
    }
  }

  private String requestJs(String action, Map<String, String> params) {
    ReactApplicationContext context = instance != null ? instance.reactContext : null;
    if (context == null) return "{\"ok\":false,\"error\":\"not_ready\"}";
    String requestId = "ktv_" + requestIdGenerator.incrementAndGet();
    PendingRequest pending = new PendingRequest();
    pendingRequests.put(requestId, pending);
    try {
      WritableMap event = Arguments.createMap();
      event.putString("requestId", requestId);
      event.putString("action", action);
      WritableMap paramMap = Arguments.createMap();
      if (params != null) {
        for (Map.Entry<String, String> entry : params.entrySet()) {
          paramMap.putString(entry.getKey(), entry.getValue());
        }
      }
      event.putMap("params", paramMap);
      context
        .getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter.class)
        .emit(EVENT_KTV_REQUEST, event);
    } catch (Exception e) {
      pendingRequests.remove(requestId);
      return "{\"ok\":false,\"error\":\"emit_failed\"}";
    }
    try {
      String result = pending.await();
      if (result == null) return "{\"ok\":false,\"error\":\"timeout\"}";
      return result;
    } catch (InterruptedException e) {
      Thread.currentThread().interrupt();
      return "{\"ok\":false,\"error\":\"interrupted\"}";
    } finally {
      pendingRequests.remove(requestId);
    }
  }

  private void handleKtvClient(Socket socket) {
    try {
      socket.setSoTimeout(8000);
      InputStream input = socket.getInputStream();
      OutputStream out = socket.getOutputStream();

      String requestLine = readHttpLine(input);
      if (requestLine == null) return;
      String[] parts = requestLine.split(" ");
      String method = parts.length > 0 ? parts[0].toUpperCase() : "GET";
      String path = parts.length >= 2 ? parts[1] : "/";

      String query = "";
      int queryIndex = path.indexOf('?');
      if (queryIndex >= 0) {
        query = path.substring(queryIndex + 1);
        path = path.substring(0, queryIndex);
      }

      int contentLength = 0;
      String line;
      while ((line = readHttpLine(input)) != null && !line.isEmpty()) {
        int colon = line.indexOf(':');
        if (colon > 0) {
          String name = line.substring(0, colon).trim().toLowerCase();
          String value = line.substring(colon + 1).trim();
          if ("content-length".equals(name)) {
            try {
              contentLength = Integer.parseInt(value);
            } catch (Exception ignored) {
            }
          }
        }
      }
      String body = "";
      if (contentLength > 0) {
        byte[] buffer = new byte[Math.min(contentLength, 256 * 1024)];
        int read = 0;
        while (read < buffer.length) {
          int n = input.read(buffer, read, buffer.length - read);
          if (n < 0) break;
          read += n;
        }
        body = new String(buffer, 0, read, "UTF-8");
      }

      if ("OPTIONS".equals(method)) {
        writeResponse(out, 204, "No Content", "text/plain; charset=utf-8", new byte[0]);
        return;
      }

      HashMap<String, String> queryParams = parseQuery(query);
      if ("/".equals(path) || "/index.html".equals(path)) {
        byte[] bytes = buildKtvHtml().getBytes("UTF-8");
        writeResponse(out, 200, "OK", "text/html; charset=utf-8", bytes);
        return;
      }
      if ("/remote".equals(path) || "/remote/".equals(path) || "/remote.html".equals(path)) {
        byte[] bytes = buildRemoteHtml().getBytes("UTF-8");
        writeResponse(out, 200, "OK", "text/html; charset=utf-8", bytes);
        return;
      }
      if ("/ktv/common.js".equals(path)) {
        byte[] bytes = buildKtvAsset("ktv/common.js", true).getBytes("UTF-8");
        writeResponse(out, 200, "OK", "application/javascript; charset=utf-8", bytes);
        return;
      }
      if ("/ktv/common.css".equals(path)) {
        byte[] bytes = buildKtvAsset("ktv/common.css", false).getBytes("UTF-8");
        writeResponse(out, 200, "OK", "text/css; charset=utf-8", bytes);
        return;
      }

      String result;
      if ("/api/state".equals(path)) {
        HashMap<String, String> params = new HashMap<>();
        params.put("clientId", queryParams.containsKey("clientId") ? queryParams.get("clientId") : "");
        result = requestJs("state", params);
      } else if ("/api/events".equals(path)) {
        HashMap<String, String> params = new HashMap<>();
        params.put("clientId", queryParams.containsKey("clientId") ? queryParams.get("clientId") : "");
        params.put("version", queryParams.containsKey("version") ? queryParams.get("version") : "");
        result = requestJs("events", params);
      } else if ("/api/search".equals(path)) {
        HashMap<String, String> params = new HashMap<>();
        params.put("q", queryParams.containsKey("q") ? queryParams.get("q") : "");
        result = requestJs("search", params);
      } else if ("/api/boards".equals(path)) {
        result = requestJs("boards", new HashMap<String, String>());
      } else if ("/api/board".equals(path)) {
        HashMap<String, String> params = new HashMap<>();
        params.put("id", queryParams.containsKey("id") ? queryParams.get("id") : "");
        result = requestJs("board", params);
      } else if ("/api/order".equals(path)) {
        HashMap<String, String> params = new HashMap<>();
        params.put("body", body);
        result = requestJs("order", params);
      } else if ("/api/top".equals(path)) {
        HashMap<String, String> params = new HashMap<>();
        params.put("body", body);
        result = requestJs("top", params);
      } else if ("/api/remove".equals(path)) {
        HashMap<String, String> params = new HashMap<>();
        params.put("body", body);
        result = requestJs("remove", params);
      } else if ("/api/clear".equals(path)) {
        result = requestJs("clear", new HashMap<String, String>());
      } else if ("/api/shuffle".equals(path)) {
        result = requestJs("shuffle", new HashMap<String, String>());
      } else if ("/api/onesong".equals(path)) {
        HashMap<String, String> params = new HashMap<>();
        params.put("body", body);
        result = requestJs("onesong", params);
      } else if ("/api/instrumental".equals(path)) {
        result = requestJs("instrumental", new HashMap<String, String>());
      } else if ("/api/cheer".equals(path)) {
        HashMap<String, String> params = new HashMap<>();
        params.put("body", body);
        result = requestJs("cheer", params);
      } else if ("/api/volume".equals(path)) {
        HashMap<String, String> params = new HashMap<>();
        params.put("body", body);
        result = requestJs("volume", params);
      } else if ("/api/cmd".equals(path)) {
        HashMap<String, String> params = new HashMap<>();
        params.put("body", body);
        params.put("command", queryParams.containsKey("command") ? queryParams.get("command") : "");
        result = requestJs("command", params);
      } else if ("/api/remote/play".equals(path)) {
        HashMap<String, String> params = new HashMap<>();
        params.put("body", body);
        result = requestJs("remotePlaySong", params);
      } else if ("/api/remote/playlist-song".equals(path)) {
        HashMap<String, String> params = new HashMap<>();
        params.put("body", body);
        result = requestJs("remotePlayListSong", params);
      } else if ("/api/remote/songlist-play".equals(path)) {
        HashMap<String, String> params = new HashMap<>();
        params.put("body", body);
        result = requestJs("remoteSonglistPlay", params);
      } else if ("/api/remote/favorite".equals(path)) {
        HashMap<String, String> params = new HashMap<>();
        params.put("body", body);
        result = requestJs("remoteFavorite", params);
      } else if ("/api/remote/favorites".equals(path)) {
        result = requestJs("remoteFavorites", new HashMap<>());
      } else if ("/api/remote/fav-folders".equals(path)) {
        HashMap<String, String> params = new HashMap<>();
        params.put("id", queryParams.containsKey("id") ? queryParams.get("id") : "");
        result = requestJs("remoteFavFolders", params);
      } else if ("/api/remote/list-add".equals(path)) {
        HashMap<String, String> params = new HashMap<>();
        params.put("body", body);
        result = requestJs("remoteListAdd", params);
      } else if ("/api/remote/list-create".equals(path)) {
        HashMap<String, String> params = new HashMap<>();
        params.put("body", body);
        result = requestJs("remoteListCreate", params);
      } else if ("/api/remote/list-import-names".equals(path)) {
        HashMap<String, String> params = new HashMap<>();
        params.put("body", body);
        result = requestJs("remoteListImportNames", params);
      } else if ("/api/remote/import-names/start".equals(path)) {
        HashMap<String, String> params = new HashMap<>();
        params.put("body", body);
        result = requestJs("remoteImportNamesStart", params);
      } else if ("/api/remote/import-names/status".equals(path)) {
        HashMap<String, String> params = new HashMap<>();
        params.put("jobId", queryParams.containsKey("jobId") ? queryParams.get("jobId") : "");
        result = requestJs("remoteImportNamesStatus", params);
      } else if ("/api/remote/import-names/cancel".equals(path)) {
        HashMap<String, String> params = new HashMap<>();
        params.put("body", body);
        result = requestJs("remoteImportNamesCancel", params);
      } else if ("/api/remote/list-rename".equals(path)) {
        HashMap<String, String> params = new HashMap<>();
        params.put("body", body);
        result = requestJs("remoteListRename", params);
      } else if ("/api/remote/list-delete".equals(path)) {
        HashMap<String, String> params = new HashMap<>();
        params.put("body", body);
        result = requestJs("remoteListDelete", params);
      } else if ("/api/remote/lists".equals(path)) {
        result = requestJs("remoteLists", new HashMap<>());
      } else if ("/api/remote/list-songs".equals(path)) {
        HashMap<String, String> params = new HashMap<>();
        params.put("listId", queryParams.containsKey("listId") ? queryParams.get("listId") : "");
        result = requestJs("remoteListSongs", params);
      } else if ("/api/remote/list-remove".equals(path)) {
        HashMap<String, String> params = new HashMap<>();
        params.put("body", body);
        result = requestJs("remoteListRemove", params);
      } else if ("/api/remote/songlist-sources".equals(path)) {
        result = requestJs("remoteSonglistSources", new HashMap<>());
      } else if ("/api/remote/songlist-meta".equals(path)) {
        HashMap<String, String> params = new HashMap<>();
        params.put("source", queryParams.containsKey("source") ? queryParams.get("source") : "");
        result = requestJs("remoteSonglistMeta", params);
      } else if ("/api/remote/songlist-list".equals(path)) {
        HashMap<String, String> params = new HashMap<>();
        params.put("source", queryParams.containsKey("source") ? queryParams.get("source") : "");
        params.put("sortId", queryParams.containsKey("sortId") ? queryParams.get("sortId") : "");
        params.put("tagId", queryParams.containsKey("tagId") ? queryParams.get("tagId") : "");
        params.put("page", queryParams.containsKey("page") ? queryParams.get("page") : "1");
        result = requestJs("remoteSonglistList", params);
      } else if ("/api/remote/songlist-detail".equals(path)) {
        HashMap<String, String> params = new HashMap<>();
        params.put("source", queryParams.containsKey("source") ? queryParams.get("source") : "");
        params.put("id", queryParams.containsKey("id") ? queryParams.get("id") : "");
        params.put("page", queryParams.containsKey("page") ? queryParams.get("page") : "1");
        result = requestJs("remoteSonglistDetail", params);
      } else if ("/api/theme-bg".equals(path)) {
        result = requestJs("themeBg", new HashMap<>());
      } else if ("/api/remote/settings".equals(path)) {
        if ("POST".equals(method)) {
          HashMap<String, String> params = new HashMap<>();
          params.put("body", body);
          result = requestJs("remoteSettingSet", params);
        } else {
          result = requestJs("remoteSettings", new HashMap<>());
        }
      } else {
        writeResponse(out, 404, "Not Found", "application/json; charset=utf-8",
          "{\"ok\":false,\"error\":\"not_found\"}".getBytes("UTF-8"));
        return;
      }
      byte[] bytes = result.getBytes("UTF-8");
      writeResponse(out, 200, "OK", "application/json; charset=utf-8", bytes);
    } catch (Exception ignored) {
    } finally {
      try {
        socket.close();
      } catch (Exception ignored) {
      }
    }
  }

  private static HashMap<String, String> parseQuery(String query) {
    HashMap<String, String> map = new HashMap<>();
    if (query == null || query.isEmpty()) return map;
    for (String pair : query.split("&")) {
      if (pair.isEmpty()) continue;
      int eq = pair.indexOf('=');
      String key = eq >= 0 ? pair.substring(0, eq) : pair;
      String value = eq >= 0 ? pair.substring(eq + 1) : "";
      try {
        key = URLDecoder.decode(key, "UTF-8");
        value = URLDecoder.decode(value, "UTF-8");
      } catch (Exception ignored) {
      }
      map.put(key, value);
    }
    return map;
  }

  private static String readHttpLine(InputStream input) throws Exception {
    ByteArrayOutputStream buf = new ByteArrayOutputStream();
    int b;
    while ((b = input.read()) != -1) {
      if (b == '\n') break;
      if (b != '\r') buf.write(b);
      if (buf.size() > 8192) break;
    }
    if (b == -1 && buf.size() == 0) return null;
    return buf.toString("UTF-8");
  }

  private static void writeResponse(OutputStream out, int statusCode, String statusText, String contentType, byte[] body) throws Exception {
    String header = "HTTP/1.1 " + statusCode + " " + statusText + "\r\n" +
      "Content-Type: " + contentType + "\r\n" +
      "Content-Length: " + body.length + "\r\n" +
      "Cache-Control: no-store\r\n" +
      "Access-Control-Allow-Origin: *\r\n" +
      "Access-Control-Allow-Methods: GET, POST, OPTIONS\r\n" +
      "Access-Control-Allow-Headers: Content-Type\r\n" +
      "Connection: close\r\n\r\n";
    out.write(header.getBytes("UTF-8"));
    out.write(body);
    out.flush();
  }

  private String buildKtvHtml() {
    String cached = ktvHtmlCache;
    if (cached != null) return cached;
    try (InputStream input = reactContext.getAssets().open("ktv/index.html")) {
      ByteArrayOutputStream output = new ByteArrayOutputStream();
      byte[] buffer = new byte[8192];
      int read;
      while ((read = input.read(buffer)) != -1) {
        output.write(buffer, 0, read);
      }
      cached = output.toString("UTF-8");
      ktvHtmlCache = cached;
      return cached;
    } catch (Exception e) {
      return "<!DOCTYPE html><html lang=\"zh-CN\"><head><meta charset=\"utf-8\"><title>LX Music · K歌点歌</title></head><body>K歌页面资源缺失</body></html>";
    }
  }

  private String buildKtvAsset(String assetPath, boolean isJs) {
    String cached = isJs ? commonJsCache : commonCssCache;
    if (cached != null) return cached;
    try (InputStream input = reactContext.getAssets().open(assetPath)) {
      ByteArrayOutputStream output = new ByteArrayOutputStream();
      byte[] buffer = new byte[8192];
      int read;
      while ((read = input.read(buffer)) != -1) {
        output.write(buffer, 0, read);
      }
      cached = output.toString("UTF-8");
      if (isJs) commonJsCache = cached;
      else commonCssCache = cached;
      return cached;
    } catch (Exception e) {
      return "";
    }
  }

  private String buildRemoteHtml() {
    String cached = remoteHtmlCache;
    if (cached != null) return cached;
    try (InputStream input = reactContext.getAssets().open("ktv/remote.html")) {
      ByteArrayOutputStream output = new ByteArrayOutputStream();
      byte[] buffer = new byte[8192];
      int read;
      while ((read = input.read(buffer)) != -1) {
        output.write(buffer, 0, read);
      }
      cached = output.toString("UTF-8");
      remoteHtmlCache = cached;
      return cached;
    } catch (Exception e) {
      return "<!DOCTYPE html><html lang=\"zh-CN\"><head><meta charset=\"utf-8\"><title>LX Music · 手机遥控</title></head><body>手机遥控页面资源缺失</body></html>";
    }
  }
}
