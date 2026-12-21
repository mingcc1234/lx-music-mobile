package cn.toside.music.mobile.car;

import android.bluetooth.BluetoothA2dp;
import android.bluetooth.BluetoothAdapter;
import android.bluetooth.BluetoothManager;
import android.bluetooth.BluetoothProfile;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.content.res.Configuration;
import android.net.ConnectivityManager;
import android.net.wifi.WifiConfiguration;
import android.net.wifi.WifiManager;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.speech.tts.TextToSpeech;
import android.util.DisplayMetrics;

import com.facebook.react.bridge.Arguments;
import com.facebook.react.bridge.Promise;
import com.facebook.react.bridge.ReactApplicationContext;
import com.facebook.react.bridge.ReactContextBaseJavaModule;
import com.facebook.react.bridge.ReactMethod;
import com.facebook.react.bridge.WritableMap;
import com.facebook.react.modules.core.DeviceEventManagerModule;

import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.lang.reflect.Field;
import java.lang.reflect.InvocationHandler;
import java.lang.reflect.Method;
import java.lang.reflect.Proxy;
import java.net.Inet4Address;
import java.net.InetAddress;
import java.net.NetworkInterface;
import java.net.ServerSocket;
import java.net.Socket;
import java.util.Enumeration;
import java.util.Locale;

public class CarModule extends ReactContextBaseJavaModule {
  private static final String CAR_PREFS = "car_prefs";
  private static final String KEY_AUTO_START = "autoStart";
  private static final String KEY_HOTSPOT_OWNED = "hotspotOwned";
  private static final String EVENT_A2DP_STATE_CHANGED = "carA2dpStateChanged";
  private static final String EVENT_REMOTE_COMMAND = "carRemoteCommand";

  private final ReactApplicationContext reactContext;

  private int listenerCount = 0;
  private BroadcastReceiver a2dpReceiver = null;

  private ServerSocket remoteServerSocket = null;
  private Thread remoteServerThread = null;

  private TextToSpeech tts = null;
  private boolean ttsReady = false;

  CarModule(ReactApplicationContext reactContext) {
    super(reactContext);
    this.reactContext = reactContext;
  }

  @Override
  public String getName() {
    return "CarModule";
  }

  @ReactMethod
  public void addListener(String eventName) {
    listenerCount += 1;
    if (listenerCount == 1) registerA2dpReceiver();
  }

  @ReactMethod
  public void removeListeners(Integer count) {
    listenerCount = Math.max(listenerCount - count, 0);
    if (listenerCount == 0) unregisterA2dpReceiver();
  }

  /**
   * 获取车机环境相关信息，供 JS 层判断是否进入车机模式
   */
  @ReactMethod
  public void getCarInfo(Promise promise) {
    try {
      Configuration config = reactContext.getResources().getConfiguration();
      PackageManager pm = reactContext.getPackageManager();
      DisplayMetrics metrics = reactContext.getResources().getDisplayMetrics();

      int uiModeType = config.uiMode & Configuration.UI_MODE_TYPE_MASK;

      WritableMap info = Arguments.createMap();
      info.putInt("uiModeType", uiModeType);
      info.putBoolean("isCarUiMode", uiModeType == Configuration.UI_MODE_TYPE_CAR);
      // Android Automotive OS
      info.putBoolean("isAutomotive", pm.hasSystemFeature("android.hardware.type.automotive"));
      info.putBoolean("hasTelephony", pm.hasSystemFeature(PackageManager.FEATURE_TELEPHONY));
      info.putBoolean("isLandscape", metrics.widthPixels >= metrics.heightPixels);
      info.putInt("widthPx", metrics.widthPixels);
      info.putInt("heightPx", metrics.heightPixels);
      info.putInt("densityDpi", metrics.densityDpi);
      info.putInt("sdkInt", Build.VERSION.SDK_INT);
      info.putBoolean("a2dpConnected", isA2dpConnected());
      promise.resolve(info);
    } catch (Exception e) {
      promise.reject("CAR_INFO_ERROR", e);
    }
  }

  /**
   * 记录开机自启开关，供 CarBootReceiver 在开机广播时读取
   */
  @ReactMethod
  public void setAutoStart(boolean enabled, Promise promise) {
    try {
      SharedPreferences prefs = reactContext.getSharedPreferences(CAR_PREFS, Context.MODE_PRIVATE);
      prefs.edit().putBoolean(KEY_AUTO_START, enabled).apply();
      promise.resolve(enabled);
    } catch (Exception e) {
      promise.reject("CAR_SET_AUTO_START_ERROR", e);
    }
  }

  /**
   * 自动开关本机 WiFi 热点（供手机连接车机遥控使用）。
   * 优先通过反射调用旧版 WifiManager#setWifiApEnabled（Android 5~8 常见可用），
   * 失败时尝试 ConnectivityManager#startTethering；均失败返回 manual，由界面提示用户手动打开。
   * 仅关闭由本应用开启的热点，避免影响用户自己打开的热点。
   */
  @ReactMethod
  public void setHotspotEnabled(boolean enabled, Promise promise) {
    try {
      SharedPreferences prefs = reactContext.getSharedPreferences(CAR_PREFS, Context.MODE_PRIVATE);
      boolean owned = prefs.getBoolean(KEY_HOTSPOT_OWNED, false);
      if (enabled) {
        if (isHotspotEnabled()) {
          promise.resolve("already_enabled");
          return;
        }
        if (enableHotspot()) {
          prefs.edit().putBoolean(KEY_HOTSPOT_OWNED, true).apply();
          promise.resolve("enabled");
        } else {
          promise.resolve("manual");
        }
        return;
      }
      if (!owned) {
        promise.resolve("noop");
        return;
      }
      boolean disabled = disableHotspot();
      prefs.edit().putBoolean(KEY_HOTSPOT_OWNED, false).apply();
      promise.resolve(disabled ? "disabled" : "failed");
    } catch (Exception e) {
      promise.resolve("failed");
    }
  }

  /**
   * 启动局域网遥控 HTTP 服务，手机浏览器访问后可控制播放
   */
  @ReactMethod
  public void startRemoteControl(int port, Promise promise) {
    try {
      stopRemoteControlInternal();
      final ServerSocket serverSocket = new ServerSocket(port);
      remoteServerSocket = serverSocket;
      remoteServerThread = new Thread(new Runnable() {
        @Override
        public void run() {
          while (!serverSocket.isClosed()) {
            Socket socket = null;
            try {
              socket = serverSocket.accept();
              handleRemoteClient(socket);
            } catch (Exception e) {
              if (serverSocket.isClosed()) break;
              if (socket != null) {
                try {
                  socket.close();
                } catch (Exception ignored) {
                }
              }
            }
          }
        }
      });
      remoteServerThread.setDaemon(true);
      remoteServerThread.start();
      promise.resolve(port);
    } catch (Exception e) {
      stopRemoteControlInternal();
      promise.reject("CAR_REMOTE_SERVER_ERROR", e);
    }
  }

  @ReactMethod
  public void stopRemoteControl(Promise promise) {
    stopRemoteControlInternal();
    promise.resolve(true);
  }

  /**
   * 获取本机局域网 IPv4 地址（兼容 WiFi / 热点 / 以太网，优先返回私有网段地址）
   */
  @ReactMethod
  public void getLocalIpAddress(Promise promise) {
    try {
      promise.resolve(findLocalIpv4Address());
    } catch (Exception e) {
      promise.resolve(null);
    }
  }

  private String findLocalIpv4Address() throws Exception {
    String fallback = null;
    Enumeration<NetworkInterface> interfaces = NetworkInterface.getNetworkInterfaces();
    while (interfaces != null && interfaces.hasMoreElements()) {
      NetworkInterface networkInterface = interfaces.nextElement();
      if (!networkInterface.isUp() || networkInterface.isLoopback()) continue;
      if (isCellularInterface(networkInterface.getName())) continue;
      Enumeration<InetAddress> addresses = networkInterface.getInetAddresses();
      while (addresses.hasMoreElements()) {
        InetAddress address = addresses.nextElement();
        if (address.isLoopbackAddress() || !(address instanceof Inet4Address)) continue;
        String ip = address.getHostAddress();
        if (ip == null || ip.startsWith("169.254.")) continue;
        if (address.isSiteLocalAddress()) return ip;
        if (fallback == null) fallback = ip;
      }
    }
    return fallback;
  }

  private boolean isCellularInterface(String name) {
    if (name == null) return false;
    String lower = name.toLowerCase(Locale.US);
    return lower.startsWith("rmnet") || lower.startsWith("ccmni") || lower.startsWith("ppp") ||
      lower.startsWith("pdp") || lower.startsWith("wwan") || lower.startsWith("tun") ||
      lower.startsWith("dummy");
  }

  /**
   * 语音播报（TTS），用于切歌时播报歌名
   */
  @ReactMethod
  public void speak(String text, Promise promise) {
    try {
      if (text == null || text.trim().isEmpty()) {
        promise.resolve(false);
        return;
      }
      initTts();
      if (tts == null) {
        promise.resolve(false);
        return;
      }
      int result = tts.speak(text, TextToSpeech.QUEUE_FLUSH, null, "lx_car_tts");
      promise.resolve(result == TextToSpeech.SUCCESS);
    } catch (Exception e) {
      promise.resolve(false);
    }
  }

  private WifiManager getWifiManager() {
    return (WifiManager) reactContext.getApplicationContext().getSystemService(Context.WIFI_SERVICE);
  }

  private boolean isHotspotEnabled() {
    try {
      WifiManager wifiManager = getWifiManager();
      if (wifiManager == null) return false;
      Method isWifiApEnabled = WifiManager.class.getMethod("isWifiApEnabled");
      Object result = isWifiApEnabled.invoke(wifiManager);
      return result instanceof Boolean && (Boolean) result;
    } catch (Exception e) {
      return false;
    }
  }

  private WifiConfiguration getHotspotConfig(WifiManager wifiManager) {
    try {
      Method getWifiApConfiguration = WifiManager.class.getMethod("getWifiApConfiguration");
      Object result = getWifiApConfiguration.invoke(wifiManager);
      if (result instanceof WifiConfiguration) return (WifiConfiguration) result;
    } catch (Exception ignored) {
    }
    // 设备未保存过热热点配置时使用默认的本地热点配置
    WifiConfiguration config = new WifiConfiguration();
    config.SSID = "LX-Music-Car";
    config.preSharedKey = "lxmusic123";
    config.allowedKeyManagement.set(WifiConfiguration.KeyMgmt.WPA_PSK);
    config.allowedAuthAlgorithms.set(WifiConfiguration.AuthAlgorithm.OPEN);
    config.allowedProtocols.set(WifiConfiguration.Protocol.RSN);
    return config;
  }

  private boolean enableHotspot() {
    WifiManager wifiManager = getWifiManager();
    if (wifiManager != null) {
      try {
        WifiConfiguration config = getHotspotConfig(wifiManager);
        Method setWifiApEnabled = WifiManager.class.getMethod("setWifiApEnabled", WifiConfiguration.class, boolean.class);
        Object result = setWifiApEnabled.invoke(wifiManager, config, true);
        if (!(result instanceof Boolean) || (Boolean) result) return true;
      } catch (Exception ignored) {
      }
    }
    return startTethering();
  }

  private boolean disableHotspot() {
    WifiManager wifiManager = getWifiManager();
    if (wifiManager != null) {
      try {
        WifiConfiguration config = getHotspotConfig(wifiManager);
        Method setWifiApEnabled = WifiManager.class.getMethod("setWifiApEnabled", WifiConfiguration.class, boolean.class);
        Object result = setWifiApEnabled.invoke(wifiManager, config, false);
        if (!(result instanceof Boolean) || (Boolean) result) return true;
      } catch (Exception ignored) {
      }
    }
    return stopTethering();
  }

  private int getTetheringWifiType() {
    try {
      Field field = ConnectivityManager.class.getField("TETHERING_WIFI");
      return field.getInt(null);
    } catch (Exception e) {
      return 0;
    }
  }

  private boolean startTethering() {
    try {
      ConnectivityManager connectivityManager = (ConnectivityManager) reactContext.getSystemService(Context.CONNECTIVITY_SERVICE);
      if (connectivityManager == null) return false;
      Class<?> callbackClass = Class.forName("android.net.ConnectivityManager$OnStartTetheringCallback");
      Object callback = Proxy.newProxyInstance(callbackClass.getClassLoader(), new Class<?>[] { callbackClass }, new InvocationHandler() {
        @Override
        public Object invoke(Object proxy, Method method, Object[] args) {
          return null;
        }
      });
      Method startTethering = ConnectivityManager.class.getMethod("startTethering", int.class, boolean.class, callbackClass, Handler.class);
      startTethering.invoke(connectivityManager, getTetheringWifiType(), false, callback, new Handler(Looper.getMainLooper()));
      return true;
    } catch (Exception e) {
      return false;
    }
  }

  private boolean stopTethering() {
    try {
      ConnectivityManager connectivityManager = (ConnectivityManager) reactContext.getSystemService(Context.CONNECTIVITY_SERVICE);
      if (connectivityManager == null) return false;
      Method stopTethering = ConnectivityManager.class.getMethod("stopTethering", int.class);
      stopTethering.invoke(connectivityManager, getTetheringWifiType());
      return true;
    } catch (Exception e) {
      return false;
    }
  }

  private void stopRemoteControlInternal() {
    if (remoteServerSocket != null) {
      try {
        remoteServerSocket.close();
      } catch (Exception ignored) {
      }
    }
    remoteServerSocket = null;
    remoteServerThread = null;
  }

  private void handleRemoteClient(Socket socket) {
    try {
      socket.setSoTimeout(3000);
      BufferedReader reader = new BufferedReader(new InputStreamReader(socket.getInputStream()));
      String requestLine = reader.readLine();
      if (requestLine == null) return;
      String[] parts = requestLine.split(" ");
      String path = parts.length >= 2 ? parts[1] : "/";
      String action = null;
      if (path.startsWith("/cmd/")) {
        action = path.substring(5);
        int queryIndex = action.indexOf('?');
        if (queryIndex >= 0) action = action.substring(0, queryIndex);
      }

      String body;
      String contentType;
      if (action != null && !action.isEmpty()) {
        emitRemoteCommand(action);
        body = "OK";
        contentType = "text/plain; charset=utf-8";
      } else {
        body = buildRemoteHtml();
        contentType = "text/html; charset=utf-8";
      }

      byte[] bytes = body.getBytes("UTF-8");
      String header = "HTTP/1.1 200 OK\r\n" +
        "Content-Type: " + contentType + "\r\n" +
        "Content-Length: " + bytes.length + "\r\n" +
        "Cache-Control: no-store\r\n" +
        "Connection: close\r\n\r\n";
      OutputStream out = socket.getOutputStream();
      out.write(header.getBytes("UTF-8"));
      out.write(bytes);
      out.flush();
    } catch (Exception ignored) {
    } finally {
      try {
        socket.close();
      } catch (Exception ignored) {
      }
    }
  }

  private String buildRemoteHtml() {
    return "<!DOCTYPE html><html lang=\"zh-CN\"><head><meta charset=\"utf-8\">" +
      "<meta name=\"viewport\" content=\"width=device-width,initial-scale=1,maximum-scale=1\">" +
      "<title>LX Music 车机遥控</title>" +
      "<style>body{margin:0;background:#121212;color:#eee;font-family:sans-serif;display:flex;flex-direction:column;align-items:center;justify-content:center;min-height:100vh;gap:18px;padding:20px;box-sizing:border-box}" +
      "h1{font-size:20px;font-weight:500;margin:0 0 10px}#pad{display:grid;grid-template-columns:repeat(3,90px);gap:14px}" +
      "button{height:76px;border-radius:16px;border:0;background:#2a2a2a;color:#eee;font-size:16px;active:opacity:.7}" +
      "button:active{background:#3a3a3a}.wide{grid-column:span 3;height:64px}" +
      "#row{display:flex;gap:14px;width:100%;max-width:320px}#row button{flex:1;height:64px}" +
      ".tips{color:#888;font-size:12px;text-align:center;line-height:1.6}</style></head><body>" +
      "<h1>LX Music 车机遥控</h1>" +
      "<div id=\"pad\">" +
      "<button onclick=\"cmd('prev')\">上一首</button>" +
      "<button onclick=\"cmd('toggle')\">播放/暂停</button>" +
      "<button onclick=\"cmd('next')\">下一首</button>" +
      "</div>" +
      "<div id=\"row\"><button onclick=\"cmd('volumeDown')\">音量 -</button><button onclick=\"cmd('volumeUp')\">音量 +</button></div>" +
      "<p class=\"tips\">请确保手机与车机处于同一局域网<br>播放失败时请检查音源与网络</p>" +
      "<script>function cmd(name){fetch('/cmd/'+name).then(function(r){return r.text()}).catch(function(){})}</script>" +
      "</body></html>";
  }

  private void emitRemoteCommand(String command) {
    try {
      WritableMap params = Arguments.createMap();
      params.putString("command", command);
      reactContext
        .getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter.class)
        .emit(EVENT_REMOTE_COMMAND, params);
    } catch (Exception ignored) {
    }
  }

  private void initTts() {
    if (tts != null) return;
    try {
      tts = new TextToSpeech(reactContext.getApplicationContext(), new TextToSpeech.OnInitListener() {
        @Override
        public void onInit(int status) {
          ttsReady = status == TextToSpeech.SUCCESS;
          if (!ttsReady || tts == null) return;
          try {
            int result = tts.setLanguage(Locale.getDefault());
            if (result == TextToSpeech.LANG_MISSING_DATA || result == TextToSpeech.LANG_NOT_SUPPORTED) {
              tts.setLanguage(Locale.CHINA);
            }
          } catch (Exception ignored) {
          }
        }
      });
    } catch (Exception e) {
      tts = null;
    }
  }

  private boolean isA2dpConnected() {
    try {
      BluetoothManager bluetoothManager = (BluetoothManager) reactContext.getSystemService(Context.BLUETOOTH_SERVICE);
      if (bluetoothManager == null) return false;
      BluetoothAdapter adapter = bluetoothManager.getAdapter();
      if (adapter == null || !adapter.isEnabled()) return false;
      return adapter.getProfileConnectionState(BluetoothProfile.A2DP) == BluetoothProfile.STATE_CONNECTED;
    } catch (Exception e) {
      // Android 12+ 未授予蓝牙权限或设备蓝牙异常时，视为未连接
      return false;
    }
  }

  private void registerA2dpReceiver() {
    if (a2dpReceiver != null) return;
    try {
      a2dpReceiver = new BroadcastReceiver() {
        @Override
        public void onReceive(Context context, Intent intent) {
          if (intent == null) return;
          int state = intent.getIntExtra(BluetoothProfile.EXTRA_STATE, BluetoothProfile.STATE_DISCONNECTED);
          emitA2dpState(state == BluetoothProfile.STATE_CONNECTED, state);
        }
      };
      IntentFilter filter = new IntentFilter();
      filter.addAction(BluetoothA2dp.ACTION_CONNECTION_STATE_CHANGED);
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
        reactContext.registerReceiver(a2dpReceiver, filter, Context.RECEIVER_EXPORTED);
      } else {
        reactContext.registerReceiver(a2dpReceiver, filter);
      }
    } catch (Exception e) {
      // 未授予蓝牙权限或系统限制注册广播时，降级为不监听蓝牙事件
      a2dpReceiver = null;
    }
  }

  private void unregisterA2dpReceiver() {
    if (a2dpReceiver == null) return;
    try {
      reactContext.unregisterReceiver(a2dpReceiver);
    } catch (Exception ignored) {
    } finally {
      a2dpReceiver = null;
    }
  }

  private void emitA2dpState(boolean connected, int state) {
    try {
      WritableMap params = Arguments.createMap();
      params.putBoolean("connected", connected);
      params.putInt("state", state);
      reactContext
        .getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter.class)
        .emit(EVENT_A2DP_STATE_CHANGED, params);
    } catch (Exception ignored) {
    }
  }
}
