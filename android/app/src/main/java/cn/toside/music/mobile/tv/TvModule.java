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
import com.facebook.react.bridge.ReactApplicationContext;
import com.facebook.react.bridge.ReactContext;
import com.facebook.react.bridge.ReactContextBaseJavaModule;
import com.facebook.react.bridge.ReactMethod;
import com.facebook.react.bridge.WritableMap;
import com.facebook.react.modules.core.DeviceEventManagerModule;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.InetSocketAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.net.URLDecoder;
import java.util.HashMap;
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
  private static final long KTV_REQUEST_TIMEOUT = 15000;

  private static TvModule instance;
  private static boolean remoteKeyEnabled = false;

  private final ReactApplicationContext reactContext;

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

      String result;
      if ("/api/state".equals(path)) {
        HashMap<String, String> params = new HashMap<>();
        params.put("clientId", queryParams.containsKey("clientId") ? queryParams.get("clientId") : "");
        result = requestJs("state", params);
      } else if ("/api/search".equals(path)) {
        HashMap<String, String> params = new HashMap<>();
        params.put("q", queryParams.containsKey("q") ? queryParams.get("q") : "");
        result = requestJs("search", params);
      } else if ("/api/order".equals(path)) {
        HashMap<String, String> params = new HashMap<>();
        params.put("body", body);
        result = requestJs("order", params);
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
      } else if ("/api/cmd".equals(path)) {
        HashMap<String, String> params = new HashMap<>();
        params.put("body", body);
        params.put("command", queryParams.containsKey("command") ? queryParams.get("command") : "");
        result = requestJs("command", params);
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
    return "<!DOCTYPE html><html lang=\"zh-CN\"><head><meta charset=\"utf-8\">" +
      "<meta name=\"viewport\" content=\"width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no\">" +
      "<title>LX Music · K歌点歌</title>" +
      "<style>" +
      ":root{--bg:#101214;--card:#1b1f23;--card2:#22272c;--text:#f2f4f5;--sub:#9aa3ab;--primary:#07c556;--primary2:#06a848;--danger:#e5534b}" +
      "*{box-sizing:border-box;-webkit-tap-highlight-color:transparent}" +
      "body{margin:0;background:var(--bg);color:var(--text);font-family:-apple-system,BlinkMacSystemFont,'Segoe UI','PingFang SC','Microsoft YaHei',sans-serif}" +
      "header{position:sticky;top:0;z-index:10;background:linear-gradient(180deg,#171b1f,#131619);border-bottom:1px solid #252a30;padding:12px 14px}" +
      ".now-title{font-size:17px;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}" +
      ".now-singer{font-size:12px;color:var(--sub);margin-top:3px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}" +
      ".progress{height:4px;background:#2c3238;border-radius:2px;margin-top:8px;overflow:hidden}" +
      "#progressBar{height:100%;width:0;background:var(--primary);border-radius:2px;transition:width .3s linear}" +
      ".times{display:flex;justify-content:space-between;font-size:11px;color:var(--sub);margin-top:4px}" +
      ".controls{display:flex;align-items:center;gap:8px;margin-top:10px;flex-wrap:wrap}" +
      ".controls button{flex:1;min-width:84px;height:42px;border-radius:10px;border:1px solid #30363d;background:var(--card2);color:var(--text);font-size:14px}" +
      ".controls button.primary{background:var(--primary);border-color:var(--primary);color:#06140b;font-weight:600}" +
      "main{padding:12px 14px 30px;max-width:760px;margin:0 auto}" +
      ".search-bar{display:flex;gap:8px}" +
      ".search-bar input{flex:1;height:44px;border-radius:10px;border:1px solid #30363d;background:var(--card);color:var(--text);padding:0 12px;font-size:15px;outline:none}" +
      ".search-bar input:focus{border-color:var(--primary)}" +
      ".search-bar button{width:76px;height:44px;border-radius:10px;border:0;background:var(--primary);color:#06140b;font-weight:600;font-size:15px}" +
      ".status{font-size:12px;color:var(--sub);min-height:18px;margin:8px 2px}" +
      "ul{list-style:none;margin:0;padding:0}" +
      ".song{display:flex;align-items:center;gap:10px;padding:10px;border-radius:10px;background:var(--card);margin-bottom:8px;border:1px solid transparent}" +
      ".song-index{width:22px;font-size:12px;color:var(--sub);text-align:center;flex:none}" +
      ".song-info{flex:1;min-width:0}" +
      ".song-name{font-size:15px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}" +
      ".song-meta{font-size:12px;color:var(--sub);margin-top:3px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}" +
      ".song-actions{display:flex;gap:6px;flex:none}" +
      ".song-actions button{height:34px;padding:0 11px;border-radius:8px;border:1px solid #3a4148;background:var(--card2);color:var(--text);font-size:13px}" +
      ".song-actions button.add{background:var(--primary);border-color:var(--primary);color:#06140b;font-weight:600}" +
      ".song-actions button.remove{border-color:#5a3a3a;color:#ff9c96}" +
      ".section-head{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;margin:18px 2px 8px}" +
      ".section-head h2{font-size:15px;margin:0;font-weight:600}" +
      ".head-actions{display:flex;gap:6px;flex-wrap:wrap;justify-content:flex-end}" +
      ".section-head button{border:1px solid #3a4148;background:var(--card2);color:var(--sub);font-size:12px;height:30px;padding:0 10px;border-radius:8px}" +
      ".section-head button.on{background:var(--primary);border-color:var(--primary);color:#06140b;font-weight:600}" +
      ".queue-empty{color:var(--sub);font-size:13px;text-align:center;padding:18px 0}" +
      ".toast{position:fixed;left:50%;bottom:28px;transform:translateX(-50%);background:rgba(0,0,0,.86);color:#fff;padding:10px 18px;border-radius:22px;font-size:14px;max-width:86vw;text-align:center;opacity:0;pointer-events:none;transition:opacity .2s;z-index:99}" +
      ".toast.show{opacity:1}" +
      "@media(min-width:640px){main{display:flex;gap:16px;max-width:1000px}.search-area{flex:1.25;min-width:0}.queue-area{flex:1;min-width:0}}" +
      "</style></head><body>" +
      "<header>" +
      "<div class=\"now-title\" id=\"nowTitle\">等待播放...</div>" +
      "<div class=\"now-singer\" id=\"nowSinger\">LX Music K歌点歌</div>" +
      "<div class=\"progress\"><div id=\"progressBar\"></div></div>" +
      "<div class=\"times\"><span id=\"nowTime\">00:00</span><span id=\"maxTime\">00:00</span></div>" +
      "<div class=\"controls\">" +
      "<button onclick=\"cmd('prev')\">上一首</button>" +
      "<button class=\"primary\" id=\"playBtn\" onclick=\"cmd('toggle')\">播放 / 暂停</button>" +
      "<button onclick=\"cmd('next')\">下一首</button>" +
      "<button id=\"instBtn\" onclick=\"switchInstrumental()\">切到伴奏</button>" +
      "<button onclick=\"cmd('volumeDown')\">音量 -</button>" +
      "<button onclick=\"cmd('volumeUp')\">音量 +</button>" +
      "</div></header>" +
      "<main>" +
      "<section class=\"search-area\">" +
      "<div class=\"search-bar\"><input id=\"q\" type=\"search\" placeholder=\"搜索歌名 / 歌手\" autocomplete=\"off\" onkeydown=\"if(event.key==='Enter')doSearch()\"><button onclick=\"doSearch()\">搜索</button></div>" +
      "<div class=\"status\" id=\"searchStatus\"></div>" +
      "<ul id=\"results\"></ul>" +
      "</section>" +
      "<section class=\"queue-area\">" +
      "<div class=\"section-head\"><h2>已点歌曲 <span id=\"queueCount\">0</span> 首</h2><div class=\"head-actions\"><button id=\"oneSongBtn\" onclick=\"toggleOneSong()\">一人一首歌：关</button><button onclick=\"shuffleQueue()\">随机打乱</button><button onclick=\"clearQueue()\">清空</button></div></div>" +
      "<ul id=\"queue\"></ul>" +
      "</section>" +
      "</main>" +
      "<div class=\"toast\" id=\"toast\"></div>" +
      "<script>" +
      "var searchResults=[];var stateBusy=false;var toastTimer=null;var lastState={oneSong:false};var instBusy=false;" +
      "var clientId='';try{clientId=localStorage.getItem('ktvClientId')||'';if(!clientId){clientId='u'+Math.random().toString(36).slice(2,10)+Date.now().toString(36);localStorage.setItem('ktvClientId',clientId)}}catch(e){clientId='u'+Math.random().toString(36).slice(2,10)}" +
      "function esc(s){return String(s==null?'':s).replace(/[&<>\"']/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','\"':'&quot;',\"'\":'&#39;'}[c]})}" +
      "function toast(msg){var el=document.getElementById('toast');el.textContent=msg;el.className='toast show';clearTimeout(toastTimer);toastTimer=setTimeout(function(){el.className='toast'},1800)}" +
      "function post(url,data){return fetch(url,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data||{})}).then(function(r){return r.json()}).catch(function(){return {ok:false,error:'network'}})}" +
      "function cmd(name){post('/api/cmd',{command:name}).then(function(res){if(res&&!res.ok)toast('操作失败');setTimeout(loadState,300)})}" +
      "function loadState(){if(stateBusy)return;stateBusy=true;fetch('/api/state?clientId='+encodeURIComponent(clientId)).then(function(r){return r.json()}).then(function(s){" +
      "if(!s||!s.ok)return;var c=s.current;lastState=s;" +
      "document.getElementById('nowTitle').textContent=c?(c.name||'-'):'等待播放...';" +
      "document.getElementById('nowSinger').textContent=c?(c.singer||''):'LX Music K歌点歌';" +
      "document.getElementById('nowTime').textContent=c?(c.nowStr||'00:00'):'00:00';" +
      "document.getElementById('maxTime').textContent=c?(c.maxStr||'00:00'):'00:00';" +
      "document.getElementById('progressBar').style.width=Math.max(0,Math.min(100,(c&&c.progress?c.progress*100:0)))+'%';" +
      "document.getElementById('playBtn').textContent=c&&c.isPlay?'暂停':'播放';" +
      "var ib=document.getElementById('instBtn');if(ib&&!instBusy){ib.textContent=c&&c.instrumental?'切到原声':'切到伴奏';ib.className=c&&c.instrumental?'on':''}" +
      "var ob=document.getElementById('oneSongBtn');if(ob){ob.textContent='一人一首歌：'+(s.oneSong?'开':'关');ob.className=s.oneSong?'on':''}" +
      "var q=s.queue||[];document.getElementById('queueCount').textContent=q.length;" +
      "var qe=document.getElementById('queue');if(!q.length){qe.innerHTML='<li class=\"queue-empty\">还没有点歌，快搜索喜欢的歌曲吧</li>'}else{qe.innerHTML=q.map(function(item,i){return '<li class=\"song\"><div class=\"song-index\">'+(i+1)+'</div><div class=\"song-info\"><div class=\"song-name\">'+esc(item.name)+'</div><div class=\"song-meta\">'+(item.mine?'我 · ':'')+esc(item.singer||'')+'</div></div><div class=\"song-actions\"><button class=\"remove\" onclick=\"removeQueue('+i+')\">移除</button></div></li>'}).join('')}" +
      "}).catch(function(){}).then(function(){stateBusy=false})}" +
      "function doSearch(){var q=document.getElementById('q').value.trim();if(!q){toast('请输入歌名或歌手');return}" +
      "var status=document.getElementById('searchStatus');status.textContent='正在搜索，请稍候...';document.getElementById('results').innerHTML='';" +
      "fetch('/api/search?q='+encodeURIComponent(q)).then(function(r){return r.json()}).then(function(res){" +
      "if(!res||!res.ok){status.textContent=(res&&res.error)||'搜索失败，请稍后重试';return}" +
      "searchResults=res.list||[];status.textContent=searchResults.length?'找到 '+searchResults.length+' 首歌曲，点击「点歌」加入播放队列':'没有找到相关歌曲';" +
      "document.getElementById('results').innerHTML=searchResults.map(function(s,i){return '<li class=\"song\"><div class=\"song-index\">'+(i+1)+'</div><div class=\"song-info\"><div class=\"song-name\">'+esc(s.name)+'</div><div class=\"song-meta\">'+esc(s.singer||'')+(s.album?' · '+esc(s.album):'')+(s.sourceName?' · '+esc(s.sourceName):'')+'</div></div><div class=\"song-actions\"><button onclick=\"orderSong('+i+',true)\">置顶</button><button class=\"add\" onclick=\"orderSong('+i+',false)\">点歌</button></div></li>'}).join('')" +
      "}).catch(function(){status.textContent='网络异常，请检查网络连接'})}" +
      "function orderSong(index,top){var s=searchResults[index];if(!s)return;post('/api/order',{id:s.id,top:!!top,clientId:clientId}).then(function(res){toast((res&&res.message)||(res&&res.ok?'已点歌':'点歌失败'));loadState()})}" +
      "function removeQueue(i){post('/api/remove',{index:i}).then(function(res){if(res&&!res.ok)toast('移除失败');loadState()})}" +
      "function clearQueue(){if(!confirm('确定清空已点歌曲吗？'))return;post('/api/clear',{}).then(function(res){toast(res&&res.ok?'已清空':'清空失败');loadState()})}" +
      "function toggleOneSong(){post('/api/onesong',{enabled:!lastState.oneSong}).then(function(res){toast((res&&res.message)||'操作失败');loadState()})}" +
      "function shuffleQueue(){post('/api/shuffle',{}).then(function(res){toast((res&&res.message)||(res&&res.ok?'已随机打乱':'打乱失败'));loadState()})}" +
      "function switchInstrumental(){if(instBusy)return;instBusy=true;var b=document.getElementById('instBtn');if(b)b.textContent='切换中...';post('/api/instrumental',{}).then(function(res){instBusy=false;toast((res&&res.message)||(res&&res.ok?'已切换':'切换失败'));loadState()})}" +
      "loadState();setInterval(loadState,2000);" +
      "</script></body></html>";
  }
}
