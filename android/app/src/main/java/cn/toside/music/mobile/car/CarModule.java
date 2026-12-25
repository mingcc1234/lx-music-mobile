package cn.toside.music.mobile.car;

import android.app.NotificationManager;
import android.bluetooth.BluetoothA2dp;
import android.bluetooth.BluetoothAdapter;
import android.bluetooth.BluetoothDevice;
import android.bluetooth.BluetoothManager;
import android.bluetooth.BluetoothProfile;
import android.content.BroadcastReceiver;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.SharedPreferences;
import android.content.pm.ActivityInfo;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.content.res.Configuration;
import android.media.AudioAttributes;
import android.media.AudioManager;
import android.media.AudioPlaybackConfiguration;
import android.media.MediaMetadata;
import android.media.session.MediaController;
import android.media.session.MediaSessionManager;
import android.media.session.PlaybackState;
import android.net.ConnectivityManager;
import android.net.Uri;
import android.net.wifi.WifiConfiguration;
import android.net.wifi.WifiManager;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.provider.Settings;
import android.speech.tts.TextToSpeech;
import android.util.DisplayMetrics;
import android.view.KeyEvent;

import androidx.core.content.FileProvider;

import com.facebook.react.bridge.Arguments;
import com.facebook.react.bridge.Promise;
import com.facebook.react.bridge.ReactApplicationContext;
import com.facebook.react.bridge.ReactContext;
import com.facebook.react.bridge.ReactContextBaseJavaModule;
import com.facebook.react.bridge.ReactMethod;
import com.facebook.react.bridge.WritableArray;
import com.facebook.react.bridge.WritableMap;
import com.facebook.react.modules.core.DeviceEventManagerModule;

import java.io.BufferedReader;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.lang.reflect.Field;
import java.lang.reflect.InvocationHandler;
import java.lang.reflect.Method;
import java.lang.reflect.Proxy;
import java.net.DatagramPacket;
import java.net.DatagramSocket;
import java.net.HttpURLConnection;
import java.net.Inet4Address;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.InterfaceAddress;
import java.net.NetworkInterface;
import java.net.ServerSocket;
import java.net.Socket;
import java.net.SocketTimeoutException;
import java.net.URL;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Comparator;
import java.util.Enumeration;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.Executor;
import java.util.concurrent.TimeUnit;

public class CarModule extends ReactContextBaseJavaModule {
  private static final String CAR_PREFS = "car_prefs";
  private static final String SHIZUKU_APK_ASSET = "shizuku/shizuku-v13.6.0.apk";
  private static final String KEY_AUTO_START = "autoStart";
  private static final String KEY_HOTSPOT_OWNED = "hotspotOwned";
  private static final String KEY_PENDING_BOOT_LAUNCH = "pendingBootLaunch";
  private static final String EVENT_A2DP_STATE_CHANGED = "carA2dpStateChanged";
  private static final String EVENT_REMOTE_COMMAND = "carRemoteCommand";
  private static final String EVENT_APK_RECEIVED = "carApkReceived";
  private static final String EVENT_PHONE_MUSIC_STATE_CHANGED = "carPhoneMusicStateChanged";
  // 车机作为蓝牙音频接收端（A2DP Sink）时的连接与播放状态广播
  private static final int PROFILE_A2DP_SINK = 11;
  private static final int PROFILE_AVRCP_CONTROLLER = 12;
  private static final int PROFILE_HEADSET_CLIENT = 16;
  // 车机侧可能作为 A2DP Sink / AVRCP Controller / HFP 客户端连接手机，均需计入蓝牙连接判定
  private static final int[] CAR_BLUETOOTH_PROFILES = {
    BluetoothProfile.A2DP,
    PROFILE_A2DP_SINK,
    PROFILE_AVRCP_CONTROLLER,
    PROFILE_HEADSET_CLIENT,
    BluetoothProfile.HEADSET,
  };
  private static final String ACTION_A2DP_SINK_CONNECTION_STATE_CHANGED = "android.bluetooth.a2dp-sink.profile.action.CONNECTION_STATE_CHANGED";
  private static final String ACTION_A2DP_SINK_PLAYING_STATE_CHANGED = "android.bluetooth.a2dp-sink.profile.action.PLAYING_STATE_CHANGED";
  private static final int A2DP_SINK_STATE_PLAYING = 10;
  private static final long TTS_INIT_TIMEOUT = 5000;
  private static final long TTS_RETRY_INTERVAL = 10000;

  private static CarModule instance;
  private final ReactApplicationContext reactContext;

  private int listenerCount = 0;
  private BroadcastReceiver a2dpReceiver = null;
  private boolean a2dpSinkPlaying = false;
  private boolean a2dpConnectedFromBroadcast = false;
  private boolean aclConnectedFromBroadcast = false;

  private final Handler mainHandler = new Handler(Looper.getMainLooper());
  private MediaSessionManager mediaSessionManager = null;
  private ComponentName phoneMusicListenerComponent = null;
  private MediaController phoneMusicController = null;
  private MediaController.Callback phoneMusicControllerCallback = null;
  private boolean phoneMusicSessionsListenerRegistered = false;
  private boolean lastOwnPlaying = false;
  private PhoneMusicListenerService.MediaMeta notificationMeta = null;
  private String cachedBtAppCandidates = null;
  private long cachedBtAppCandidatesAt = 0;
  private final MediaSessionManager.OnActiveSessionsChangedListener phoneMusicSessionsListener = new MediaSessionManager.OnActiveSessionsChangedListener() {
    @Override
    public void onActiveSessionsChanged(List<MediaController> controllers) {
      mainHandler.post(new Runnable() {
        @Override
        public void run() {
          handlePhoneMusicExternalChange();
        }
      });
    }
  };

  private ServerSocket remoteServerSocket = null;
  private Thread remoteServerThread = null;

  private static final int APK_SHARE_PORT = 8766;
  private ServerSocket apkShareServerSocket = null;
  private Thread apkShareServerThread = null;
  private DatagramSocket apkShareDiscoverySocket = null;
  private Thread apkShareDiscoveryThread = null;
  private WifiManager.MulticastLock apkShareMulticastLock = null;
  private WifiManager.WifiLock apkShareWifiLock = null;
  private boolean apkShareEnabled = false;
  private boolean apkReceiveEnabled = false;

  private TextToSpeech tts = null;
  private boolean ttsReady = false;
  private boolean ttsInitializing = false;
  private int ttsGeneration = 0;
  private long ttsRetryAfter = 0;
  private String pendingTtsText = null;
  private Promise pendingTtsPromise = null;
  private final Runnable ttsInitTimeoutRunnable = new Runnable() {
    @Override
    public void run() {
      if (ttsReady) return;
      ttsGeneration += 1;
      ttsInitializing = false;
      ttsRetryAfter = SystemClock.elapsedRealtime() + TTS_RETRY_INTERVAL;
      releaseTts();
      resolvePendingTts(false);
    }
  };

  CarModule(ReactApplicationContext reactContext) {
    super(reactContext);
    this.reactContext = reactContext;
    instance = this;
  }

  @Override
  public String getName() {
    return "CarModule";
  }

  @ReactMethod
  public void addListener(String eventName) {
    listenerCount += 1;
    if (listenerCount == 1) {
      registerA2dpReceiver();
      startPhoneMusicMonitoring();
    }
  }

  @ReactMethod
  public void removeListeners(Integer count) {
    listenerCount = Math.max(listenerCount - count, 0);
    if (listenerCount == 0) {
      unregisterA2dpReceiver();
      stopPhoneMusicMonitoring();
    }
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
   * 读取并清除「是否由开机广播拉起应用」标记，供 JS 层执行开机自动打开播放详情页与自动播放
   */
  @ReactMethod
  public void consumePendingBootLaunch(Promise promise) {
    try {
      SharedPreferences prefs = reactContext.getSharedPreferences(CAR_PREFS, Context.MODE_PRIVATE);
      boolean pending = prefs.getBoolean(KEY_PENDING_BOOT_LAUNCH, false);
      if (pending) prefs.edit().putBoolean(KEY_PENDING_BOOT_LAUNCH, false).apply();
      promise.resolve(pending);
    } catch (Exception e) {
      promise.resolve(false);
    }
  }

  /**
   * 开启局域网安装包分享：通过 HTTP 提供本应用当前安装包下载，同时监听 UDP 广播供同网设备发现
   */
  @ReactMethod
  public void startApkShare(Promise promise) {
    apkShareEnabled = true;
    startApkService(promise);
  }

  @ReactMethod
  public void stopApkShare(Promise promise) {
    apkShareEnabled = false;
    if (!apkReceiveEnabled) stopApkShareInternal();
    promise.resolve(true);
  }

  @ReactMethod
  public void startApkReceive(Promise promise) {
    apkReceiveEnabled = true;
    startApkService(promise);
  }

  @ReactMethod
  public void stopApkReceive(Promise promise) {
    apkReceiveEnabled = false;
    if (!apkShareEnabled) stopApkShareInternal();
    promise.resolve(true);
  }

  private void startApkService(Promise promise) {
    try {
      if (apkShareServerSocket != null && !apkShareServerSocket.isClosed()) {
        promise.resolve(APK_SHARE_PORT);
        return;
      }
      stopApkShareInternal();
      final ServerSocket serverSocket = new ServerSocket();
      serverSocket.setReuseAddress(true);
      serverSocket.bind(new InetSocketAddress(APK_SHARE_PORT));
      apkShareServerSocket = serverSocket;
      apkShareServerThread = new Thread(new Runnable() {
        @Override
        public void run() {
          while (!serverSocket.isClosed()) {
            Socket socket = null;
            try {
              socket = serverSocket.accept();
              handleApkShareClient(socket);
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
      apkShareServerThread.setDaemon(true);
      apkShareServerThread.start();

      // UDP 发现服务与 HTTP 共用端口号（TCP/UDP 端口相互独立）
      try {
        final DatagramSocket discoverySocket = new DatagramSocket(null);
        discoverySocket.setReuseAddress(true);
        discoverySocket.bind(new InetSocketAddress(APK_SHARE_PORT));
        apkShareDiscoverySocket = discoverySocket;
        apkShareDiscoveryThread = new Thread(new Runnable() {
          @Override
          public void run() {
            byte[] buffer = new byte[1024];
            while (!discoverySocket.isClosed()) {
              try {
                DatagramPacket packet = new DatagramPacket(buffer, buffer.length);
                discoverySocket.receive(packet);
                String message = new String(packet.getData(), packet.getOffset(), packet.getLength(), "UTF-8").trim();
                String reply = null;
                if (message.startsWith("LX_MUSIC_APK_DISCOVER")) {
                  if (!apkShareEnabled) continue;
                  reply = "LX_MUSIC_APK|" + APK_SHARE_PORT + "|" + getAppVersionName() + "|" + getAppVersionCode();
                } else if (message.startsWith("LX_MUSIC_CAR_RECEIVE_DISCOVER")) {
                  if (!apkReceiveEnabled) continue;
                  reply = "LX_MUSIC_CAR_RECEIVE|" + APK_SHARE_PORT + "|" + getAppVersionName() + "|" + getAppVersionCode();
                } else continue;
                byte[] data = reply.getBytes("UTF-8");
                DatagramPacket response = new DatagramPacket(data, data.length, packet.getAddress(), packet.getPort());
                discoverySocket.send(response);
              } catch (Exception e) {
                if (discoverySocket.isClosed()) break;
              }
            }
          }
        });
        apkShareDiscoveryThread.setDaemon(true);
        apkShareDiscoveryThread.start();
      } catch (Exception ignored) {
        // UDP 发现启动失败时仍保留 HTTP 下载服务
      }
      try {
        WifiManager wifiManager = getWifiManager();
        if (wifiManager != null) {
          apkShareMulticastLock = wifiManager.createMulticastLock("lx_music_apk_share");
          apkShareMulticastLock.setReferenceCounted(false);
          apkShareMulticastLock.acquire();
          apkShareWifiLock = wifiManager.createWifiLock(WifiManager.WIFI_MODE_FULL_HIGH_PERF, "lx_music_apk_share_wifi");
          apkShareWifiLock.setReferenceCounted(false);
          apkShareWifiLock.acquire();
        }
      } catch (Exception ignored) {
      }
      promise.resolve(APK_SHARE_PORT);
    } catch (Exception e) {
      apkShareEnabled = false;
      apkReceiveEnabled = false;
      stopApkShareInternal();
      promise.reject("CAR_APK_SHARE_ERROR", e);
    }
  }

  /**
   * 搜索同一局域网中开启了安装包分享的设备
   */
  @ReactMethod
  public void discoverApkShareServers(final Promise promise) {
    discoverApkServers("LX_MUSIC_APK_DISCOVER", "LX_MUSIC_APK|", promise);
  }

  /**
   * 搜索同一局域网中开启了安装包接收的设备
   */
  @ReactMethod
  public void discoverApkReceivers(final Promise promise) {
    discoverApkServers("LX_MUSIC_CAR_RECEIVE_DISCOVER", "LX_MUSIC_CAR_RECEIVE|", promise);
  }

  private void discoverApkServers(final String requestMessage, final String replyPrefix, final Promise promise) {
    new Thread(new Runnable() {
      @Override
      public void run() {
        DatagramSocket socket = null;
        try {
          final int timeoutMs = 1800;
          socket = new DatagramSocket();
          socket.setBroadcast(true);
          socket.setSoTimeout(250);
          byte[] requestData = requestMessage.getBytes("UTF-8");
          Set<String> ownIps = collectLocalIpv4Addresses();
          Set<String> broadcastAddresses = new LinkedHashSet<>();
          broadcastAddresses.add("255.255.255.255");
          try {
            Enumeration<NetworkInterface> interfaces = NetworkInterface.getNetworkInterfaces();
            while (interfaces != null && interfaces.hasMoreElements()) {
              NetworkInterface networkInterface = interfaces.nextElement();
              if (!networkInterface.isUp() || networkInterface.isLoopback()) continue;
              for (InterfaceAddress address : networkInterface.getInterfaceAddresses()) {
                InetAddress broadcast = address.getBroadcast();
                if (broadcast instanceof Inet4Address) {
                  broadcastAddresses.add(broadcast.getHostAddress());
                }
              }
            }
          } catch (Exception ignored) {
          }
          for (String address : broadcastAddresses) {
            try {
              DatagramPacket packet = new DatagramPacket(requestData, requestData.length, InetAddress.getByName(address), APK_SHARE_PORT);
              socket.send(packet);
            } catch (Exception ignored) {
            }
          }

          WritableArray servers = Arguments.createArray();
          Set<String> seen = new HashSet<>();
          long deadline = System.currentTimeMillis() + timeoutMs;
          byte[] buffer = new byte[1024];
          while (System.currentTimeMillis() < deadline) {
            try {
              DatagramPacket response = new DatagramPacket(buffer, buffer.length);
              socket.receive(response);
              String ip = response.getAddress().getHostAddress();
              if (ownIps.contains(ip)) continue;
              String message = new String(response.getData(), response.getOffset(), response.getLength(), "UTF-8").trim();
              if (!message.startsWith(replyPrefix)) continue;
              String[] fields = message.split("\\|");
              int port = fields.length > 1 ? parsePort(fields[1], APK_SHARE_PORT) : APK_SHARE_PORT;
              String version = fields.length > 2 ? fields[2] : "";
              long versionCode = 0;
              if (fields.length > 3) {
                try {
                  versionCode = Long.parseLong(fields[3]);
                } catch (Exception ignored) {
                }
              }
              String key = ip + ":" + port;
              if (!seen.add(key)) continue;
              WritableMap server = Arguments.createMap();
              server.putString("ip", ip);
              server.putInt("port", port);
              server.putString("version", version);
              server.putDouble("versionCode", (double) versionCode);
              servers.pushMap(server);
            } catch (SocketTimeoutException ignored) {
            } catch (Exception e) {
              break;
            }
          }
          promise.resolve(servers);
        } catch (Exception e) {
          try {
            promise.resolve(Arguments.createArray());
          } catch (Exception ignored) {
          }
        } finally {
          if (socket != null) {
            try {
              socket.close();
            } catch (Exception ignored) {
            }
          }
        }
      }
    }).start();
  }

  private void stopApkShareInternal() {
    if (apkShareServerSocket != null) {
      try {
        apkShareServerSocket.close();
      } catch (Exception ignored) {
      }
    }
    apkShareServerSocket = null;
    apkShareServerThread = null;
    if (apkShareDiscoverySocket != null) {
      try {
        apkShareDiscoverySocket.close();
      } catch (Exception ignored) {
      }
    }
    apkShareDiscoverySocket = null;
    apkShareDiscoveryThread = null;
    if (apkShareMulticastLock != null) {
      try {
        if (apkShareMulticastLock.isHeld()) apkShareMulticastLock.release();
      } catch (Exception ignored) {
      }
      apkShareMulticastLock = null;
    }
    if (apkShareWifiLock != null) {
      try {
        if (apkShareWifiLock.isHeld()) apkShareWifiLock.release();
      } catch (Exception ignored) {
      }
      apkShareWifiLock = null;
    }
  }

  private void handleApkShareClient(Socket socket) {
    try {
      socket.setSoTimeout(30000);
      InputStream input = socket.getInputStream();
      String requestLine = readHttpLine(input);
      if (requestLine == null) return;
      String[] parts = requestLine.split(" ");
      String method = parts.length > 0 ? parts[0] : "GET";
      String path = parts.length >= 2 ? parts[1] : "/";
      int queryIndex = path.indexOf('?');
      if (queryIndex >= 0) path = path.substring(0, queryIndex);
      long contentLength = 0;
      while (true) {
        String line = readHttpLine(input);
        if (line == null || line.isEmpty()) break;
        int colon = line.indexOf(':');
        if (colon > 0 && "content-length".equals(line.substring(0, colon).trim().toLowerCase(Locale.US))) {
          try {
            contentLength = Long.parseLong(line.substring(colon + 1).trim());
          } catch (Exception ignored) {
          }
        }
      }
      OutputStream out = socket.getOutputStream();

      if ("POST".equals(method) && "/upload-apk".equals(path)) {
        if (!apkReceiveEnabled) {
          writeHttpResponse(out, "403 Forbidden", "application/json; charset=utf-8", "{\"ok\":false,\"message\":\"receive disabled\"}".getBytes("UTF-8"));
          return;
        }
        handleApkUpload(input, out, contentLength);
        return;
      }

      if ("/info".equals(path)) {
        File apkFile = new File(reactContext.getApplicationInfo().sourceDir);
        String json = "{\"name\":\"lx-music-mobile\",\"version\":\"" + escapeJson(getAppVersionName()) +
          "\",\"versionCode\":" + getAppVersionCode() +
          ",\"size\":" + apkFile.length() +
          ",\"port\":" + APK_SHARE_PORT + "}";
        writeHttpResponse(out, "200 OK", "application/json; charset=utf-8", json.getBytes("UTF-8"));
        return;
      }

      if (apkShareEnabled && ("/app.apk".equals(path) || "/lx-music-mobile.apk".equals(path))) {
        serveApkFile(out, new File(reactContext.getApplicationInfo().sourceDir));
        return;
      }

      if (apkReceiveEnabled && ("/uploaded.apk".equals(path) || "/received.apk".equals(path))) {
        serveApkFile(out, new File(reactContext.getCacheDir(), "lx-music-mobile-received.apk"));
        return;
      }

      if ("/".equals(path)) {
        File receivedFile = new File(reactContext.getCacheDir(), "lx-music-mobile-received.apk");
        String shareLink = apkShareEnabled
          ? "<p><a href=\"/app.apk\">下载 lx-music-mobile.apk</a></p>"
          : "";
        String receivedLink = apkReceiveEnabled && receivedFile.exists()
          ? "<p><a href=\"/uploaded.apk\">下载手机推送的安装包</a></p>"
          : "";
        String html = "<!DOCTYPE html><html><head><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width,initial-scale=1\">" +
          "<title>LX Music APK</title></head><body style=\"font-family:sans-serif;padding:24px\">" +
          "<h2>LX Music 安装包分享</h2><p>版本：" + getAppVersionName() + "</p>" + shareLink + receivedLink + "</body></html>";
        writeHttpResponse(out, "200 OK", "text/html; charset=utf-8", html.getBytes("UTF-8"));
        return;
      }

      writeHttpResponse(out, "404 Not Found", "text/plain; charset=utf-8", "Not Found".getBytes("UTF-8"));
    } catch (Exception ignored) {
    } finally {
      try {
        socket.close();
      } catch (Exception ignored) {
      }
    }
  }

  private void serveApkFile(OutputStream out, File apkFile) throws Exception {
    if (!apkFile.exists()) {
      writeHttpResponse(out, "404 Not Found", "text/plain; charset=utf-8", "APK not found".getBytes("UTF-8"));
      return;
    }
    String header = "HTTP/1.1 200 OK\r\n" +
      "Content-Type: application/vnd.android.package-archive\r\n" +
      "Content-Length: " + apkFile.length() + "\r\n" +
      "Content-Disposition: attachment; filename=\"lx-music-mobile.apk\"\r\n" +
      "Cache-Control: no-store\r\n" +
      "Connection: close\r\n\r\n";
    out.write(header.getBytes("UTF-8"));
    FileInputStream in = new FileInputStream(apkFile);
    try {
      byte[] buffer = new byte[64 * 1024];
      int length;
      while ((length = in.read(buffer)) != -1) out.write(buffer, 0, length);
      out.flush();
    } finally {
      try {
        in.close();
      } catch (Exception ignored) {
      }
    }
  }

  private void handleApkUpload(InputStream input, OutputStream out, long contentLength) throws Exception {
    if (contentLength <= 0 || contentLength > 500L * 1024 * 1024) {
      writeHttpResponse(out, "400 Bad Request", "application/json; charset=utf-8", "{\"ok\":false,\"message\":\"invalid size\"}".getBytes("UTF-8"));
      return;
    }
    File tmpFile = new File(reactContext.getCacheDir(), "lx-music-mobile-received.tmp");
    File targetFile = new File(reactContext.getCacheDir(), "lx-music-mobile-received.apk");
    long remaining = contentLength;
    FileOutputStream fos = new FileOutputStream(tmpFile);
    try {
      byte[] buffer = new byte[64 * 1024];
      while (remaining > 0) {
        int toRead = (int) Math.min(buffer.length, remaining);
        int length = input.read(buffer, 0, toRead);
        if (length == -1) break;
        fos.write(buffer, 0, length);
        remaining -= length;
      }
      fos.flush();
    } finally {
      try {
        fos.close();
      } catch (Exception ignored) {
      }
    }
    if (remaining > 0) {
      try {
        tmpFile.delete();
      } catch (Exception ignored) {
      }
      writeHttpResponse(out, "400 Bad Request", "application/json; charset=utf-8", "{\"ok\":false,\"message\":\"incomplete\"}".getBytes("UTF-8"));
      return;
    }
    boolean validZip = false;
    try {
      FileInputStream check = new FileInputStream(tmpFile);
      try {
        byte[] magic = new byte[2];
        validZip = check.read(magic) == 2 && magic[0] == 'P' && magic[1] == 'K';
      } finally {
        try {
          check.close();
        } catch (Exception ignored) {
        }
      }
    } catch (Exception ignored) {
    }
    if (!validZip) {
      try {
        tmpFile.delete();
      } catch (Exception ignored) {
      }
      writeHttpResponse(out, "400 Bad Request", "application/json; charset=utf-8", "{\"ok\":false,\"message\":\"invalid apk\"}".getBytes("UTF-8"));
      return;
    }
    if (targetFile.exists()) targetFile.delete();
    if (!tmpFile.renameTo(targetFile)) {
      writeHttpResponse(out, "500 Internal Server Error", "application/json; charset=utf-8", "{\"ok\":false,\"message\":\"save failed\"}".getBytes("UTF-8"));
      return;
    }
    writeHttpResponse(out, "200 OK", "application/json; charset=utf-8", "{\"ok\":true}".getBytes("UTF-8"));
    emitApkReceived(targetFile.getAbsolutePath(), targetFile.length());
  }

  private static String readHttpLine(InputStream input) throws Exception {
    ByteArrayOutputStream buffer = new ByteArrayOutputStream();
    int value = -1;
    while ((value = input.read()) != -1) {
      if (value == '\n') break;
      if (value == '\r') continue;
      buffer.write(value);
      if (buffer.size() > 4096) break;
    }
    if (value == -1 && buffer.size() == 0) return null;
    return new String(buffer.toByteArray(), "UTF-8");
  }

  private void emitApkReceived(String path, long size) {
    try {
      WritableMap params = Arguments.createMap();
      params.putString("path", path);
      params.putDouble("size", (double) size);
      reactContext
        .getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter.class)
        .emit(EVENT_APK_RECEIVED, params);
    } catch (Exception ignored) {
    }
  }

  /**
   * 选择要推送到车机的安装包：优先使用已下载待安装的新版缓存包，没有则使用当前已安装的安装包
   */
  private File pickLatestApkForPush() {
    File installedFile = new File(reactContext.getApplicationInfo().sourceDir);
    File best = installedFile.exists() ? installedFile : null;
    long bestVersionCode = best != null ? getAppVersionCode() : -1;
    File[] candidates = new File[] {
      new File(reactContext.getCacheDir(), "lx-music-mobile.apk"),
    };
    PackageManager pm = reactContext.getPackageManager();
    String ownPackage = reactContext.getPackageName();
    for (File candidate : candidates) {
      if (candidate == null || !candidate.exists() || candidate.length() <= 0) continue;
      if (best != null && candidate.getAbsolutePath().equals(best.getAbsolutePath())) continue;
      try {
        PackageInfo info = pm.getPackageArchiveInfo(candidate.getAbsolutePath(), 0);
        if (info == null || info.packageName == null || !info.packageName.equals(ownPackage)) continue;
        long versionCode = Build.VERSION.SDK_INT >= Build.VERSION_CODES.P ? info.getLongVersionCode() : info.versionCode;
        if (best == null || versionCode > bestVersionCode) {
          best = candidate;
          bestVersionCode = versionCode;
        }
      } catch (Exception ignored) {
      }
    }
    return best;
  }

  private WritableMap buildPushApkInfo(File apkFile) {
    WritableMap map = Arguments.createMap();
    String versionName = "";
    long versionCode = 0;
    try {
      PackageInfo installed = reactContext.getPackageManager().getPackageInfo(reactContext.getPackageName(), 0);
      versionName = installed.versionName == null ? "" : installed.versionName;
      versionCode = Build.VERSION.SDK_INT >= Build.VERSION_CODES.P ? installed.getLongVersionCode() : installed.versionCode;
      File installedFile = new File(reactContext.getApplicationInfo().sourceDir);
      if (!apkFile.getAbsolutePath().equals(installedFile.getAbsolutePath())) {
        PackageInfo archive = reactContext.getPackageManager().getPackageArchiveInfo(apkFile.getAbsolutePath(), 0);
        if (archive != null) {
          if (archive.versionName != null) versionName = archive.versionName;
          versionCode = Build.VERSION.SDK_INT >= Build.VERSION_CODES.P ? archive.getLongVersionCode() : archive.versionCode;
        }
      }
    } catch (Exception ignored) {
    }
    map.putString("versionName", versionName);
    map.putDouble("versionCode", (double) versionCode);
    map.putDouble("size", (double) apkFile.length());
    return map;
  }

  /**
   * 获取将推送到车机的安装包版本信息（用于界面展示与推送结果提示）
   */
  @ReactMethod
  public void getPushApkInfo(Promise promise) {
    try {
      File apkFile = pickLatestApkForPush();
      if (apkFile == null) {
        promise.resolve(null);
        return;
      }
      promise.resolve(buildPushApkInfo(apkFile));
    } catch (Exception e) {
      promise.resolve(null);
    }
  }

  /**
   * 手机端主动推送安装包到车机
   */
  @ReactMethod
  public void uploadApkToCar(final String host, final int port, final Promise promise) {
    new Thread(new Runnable() {
      @Override
      public void run() {
        HttpURLConnection connection = null;
        try {
          File apkFile = pickLatestApkForPush();
          if (apkFile == null || !apkFile.exists()) {
            promise.reject("CAR_APK_UPLOAD_ERROR", "APK not found");
            return;
          }
          WritableMap pushInfo = buildPushApkInfo(apkFile);
          String versionName = pushInfo.getString("versionName");
          URL url = new URL("http://" + host + ":" + port + "/upload-apk");
          connection = (HttpURLConnection) url.openConnection();
          connection.setRequestMethod("POST");
          connection.setConnectTimeout(6000);
          connection.setReadTimeout(120000);
          connection.setDoOutput(true);
          connection.setFixedLengthStreamingMode(apkFile.length());
          connection.setRequestProperty("Content-Type", "application/vnd.android.package-archive");
          connection.setRequestProperty("X-Lx-Version", versionName == null ? "" : versionName);
          FileInputStream in = new FileInputStream(apkFile);
          OutputStream out = connection.getOutputStream();
          try {
            byte[] buffer = new byte[64 * 1024];
            int length;
            while ((length = in.read(buffer)) != -1) out.write(buffer, 0, length);
            out.flush();
          } finally {
            try {
              in.close();
            } catch (Exception ignored) {
            }
            try {
              out.close();
            } catch (Exception ignored) {
            }
          }
          int code = connection.getResponseCode();
          if (code >= 200 && code < 300) promise.resolve(pushInfo);
          else promise.reject("CAR_APK_UPLOAD_ERROR", "HTTP " + code);
        } catch (Exception e) {
          try {
            promise.reject("CAR_APK_UPLOAD_ERROR", e.getMessage() == null ? "upload failed" : e.getMessage());
          } catch (Exception ignored) {
          }
        } finally {
          if (connection != null) connection.disconnect();
        }
      }
    }).start();
  }

  private void writeHttpResponse(OutputStream out, String status, String contentType, byte[] body) throws Exception {
    String header = "HTTP/1.1 " + status + "\r\n" +
      "Content-Type: " + contentType + "\r\n" +
      "Content-Length: " + body.length + "\r\n" +
      "Cache-Control: no-store\r\n" +
      "Connection: close\r\n\r\n";
    out.write(header.getBytes("UTF-8"));
    out.write(body);
    out.flush();
  }

  private String getAppVersionName() {
    try {
      PackageInfo info = reactContext.getPackageManager().getPackageInfo(reactContext.getPackageName(), 0);
      return info.versionName == null ? "" : info.versionName;
    } catch (Exception e) {
      return "";
    }
  }

  private long getAppVersionCode() {
    try {
      PackageInfo info = reactContext.getPackageManager().getPackageInfo(reactContext.getPackageName(), 0);
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) return info.getLongVersionCode();
      return info.versionCode;
    } catch (Exception e) {
      return 0;
    }
  }

  private Set<String> collectLocalIpv4Addresses() {
    Set<String> ips = new HashSet<>();
    try {
      Enumeration<NetworkInterface> interfaces = NetworkInterface.getNetworkInterfaces();
      while (interfaces != null && interfaces.hasMoreElements()) {
        NetworkInterface networkInterface = interfaces.nextElement();
        if (!networkInterface.isUp() || networkInterface.isLoopback()) continue;
        Enumeration<InetAddress> addresses = networkInterface.getInetAddresses();
        while (addresses.hasMoreElements()) {
          InetAddress address = addresses.nextElement();
          if (address instanceof Inet4Address) ips.add(address.getHostAddress());
        }
      }
    } catch (Exception ignored) {
    }
    return ips;
  }

  private static int parsePort(String value, int fallback) {
    try {
      return Integer.parseInt(value);
    } catch (Exception e) {
      return fallback;
    }
  }

  private static String escapeJson(String value) {
    if (value == null) return "";
    return value.replace("\\", "\\\\").replace("\"", "\\\"");
  }

  /**
   * 获取蓝牙连接状态、手机音乐播放状态、元数据（歌名/歌手/时长/进度）与通知使用权状态。
   * ownPlaying 表示本播放器当前是否正在播放，用于在统计活跃媒体播放器时排除本应用自身。
   */
  @ReactMethod
  public void getBluetoothMusicState(final boolean ownPlaying, final Promise promise) {
    mainHandler.post(new Runnable() {
      @Override
      public void run() {
        try {
          lastOwnPlaying = ownPlaying;
          refreshNotificationMeta();
          updatePhoneMusicController();
          promise.resolve(buildPhoneMusicState(ownPlaying));
        } catch (Exception e) {
          promise.reject("CAR_BT_MUSIC_STATE_ERROR", e);
        }
      }
    });
  }

  /**
   * 控制手机侧音乐播放（通过媒体会话或系统媒体按键），供车机界面与方向盘按键使用
   */
  @ReactMethod
  public void sendPhoneMusicCommand(final String command, final Promise promise) {
    mainHandler.post(new Runnable() {
      @Override
      public void run() {
        boolean handled = false;
        try {
          updatePhoneMusicController();
          MediaController controller = phoneMusicController;
          if (controller != null) {
            MediaController.TransportControls controls = controller.getTransportControls();
            if (controls != null) handled = dispatchPhoneControllerCommand(controller, controls, command);
          }
          if (!handled) handled = dispatchPhoneMediaKey(command);
          promise.resolve(handled);
        } catch (Exception e) {
          promise.resolve(false);
        }
      }
    });
  }

  /**
   * 是否已开启通知使用权（用于读取手机音乐歌名/歌词并控制手机播放）
   */
  @ReactMethod
  public void isPhoneMusicAccessEnabled(Promise promise) {
    try {
      promise.resolve(isPhoneMusicListenerEnabled());
    } catch (Exception e) {
      promise.resolve(false);
    }
  }

  /**
   * 打开系统通知使用权设置页，引导用户授予本应用通知使用权
   */
  @ReactMethod
  public void openPhoneMusicAccessSettings(Promise promise) {
    try {
      Intent intent = new Intent();
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP_MR1) {
        intent.setAction(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS);
      } else {
        intent.setAction("android.settings.ACTION_NOTIFICATION_LISTENER_SETTINGS");
      }
      if (startSettingsActivity(intent)) {
        promise.resolve(true);
        return;
      }
      promise.resolve(startSettingsActivity(new Intent(Settings.ACTION_SETTINGS)));
    } catch (Exception e) {
      promise.resolve(false);
    }
  }

  /**
   * 打开车机上的蓝牙音乐应用（用户在播放页点击打开蓝牙音乐按钮时调用），打开后停留在该应用，不自动切回本应用。
   * preferredPackage 非空时优先打开用户自选的车机蓝牙音乐应用，
   * preferredActivity 非空时优先打开该应用内用户选定的页面。
   * 返回被打开的蓝牙音乐应用包名，找不到可启动的应用时返回空字符串。
   */
  @ReactMethod
  public void openBluetoothMusicApp(final String preferredPackage, final String preferredActivity, final Promise promise) {
    mainHandler.post(new Runnable() {
      @Override
      public void run() {
        try {
          String preferred = preferredPackage == null ? "" : preferredPackage.trim();
          String preferredPage = preferredActivity == null ? "" : preferredActivity.trim();
          AppTarget target = preferred.isEmpty() ? null : resolveBluetoothMusicPackageByName(preferred, preferredPage);
          if (target == null) target = resolveBluetoothMusicPackage();
          if (target == null || !launchPackage(target)) {
            promise.resolve("");
            return;
          }
          promise.resolve(target.packageName);
        } catch (Exception e) {
          promise.resolve("");
        }
      }
    });
  }

  /**
   * 获取当前应用版本信息（版本名、版本号、安装包大小、更新时间），供自定义更新地址比较同版本名的新构建包
   */
  @ReactMethod
  public void getAppVersionInfo(Promise promise) {
    try {
      PackageInfo info = reactContext.getPackageManager().getPackageInfo(reactContext.getPackageName(), 0);
      long apkSize = 0;
      try {
        if (info.applicationInfo != null && info.applicationInfo.sourceDir != null) {
          File apkFile = new File(info.applicationInfo.sourceDir);
          if (apkFile.exists()) apkSize = apkFile.length();
        }
      } catch (Exception ignored) {
      }
      WritableMap map = Arguments.createMap();
      map.putString("versionName", info.versionName == null ? "" : info.versionName);
      map.putDouble("versionCode", (double) getAppVersionCode());
      map.putDouble("apkSize", (double) apkSize);
      map.putDouble("lastUpdateTime", (double) info.lastUpdateTime);
      promise.resolve(map);
    } catch (Exception e) {
      promise.resolve(null);
    }
  }

  /**
   * 获取已安装应用列表，供用户在设置中选择车机蓝牙音乐应用
   */
  @ReactMethod
  public void getInstalledApps(final Promise promise) {
    mainHandler.post(new Runnable() {
      @Override
      public void run() {
        try {
          promise.resolve(listInstalledApps());
        } catch (Exception e) {
          promise.resolve(Arguments.createArray());
        }
      }
    });
  }

  /**
   * 获取指定应用内可单独启动的页面（Activity）列表，供用户选择蓝牙音乐页面
   */
  @ReactMethod
  public void getAppActivities(final String packageName, final Promise promise) {
    mainHandler.post(new Runnable() {
      @Override
      public void run() {
        try {
          promise.resolve(listPackageActivities(packageName));
        } catch (Exception e) {
          promise.resolve(Arguments.createArray());
        }
      }
    });
  }

  private WritableArray listPackageActivities(String packageName) {
    WritableArray result = Arguments.createArray();
    if (packageName == null || packageName.isEmpty()) return result;
    PackageManager pm = reactContext.getPackageManager();
    try {
      PackageInfo pkgInfo = pm.getPackageInfo(packageName, PackageManager.GET_ACTIVITIES);
      if (pkgInfo == null || pkgInfo.activities == null) return result;
      String launchActivity = getLaunchActivityName(pm, packageName);
      ActivitySummary summary = summarizePackageActivities(pkgInfo.activities, launchActivity);
      Map<String, ActivityInfo> infoMap = new LinkedHashMap<>();
      for (ActivityInfo activity : pkgInfo.activities) {
        if (activity == null || activity.name == null || !activity.enabled) continue;
        // 仅列出可从外部启动的页面，避免选择后无法打开
        if (!activity.exported && !activity.name.equals(launchActivity)) continue;
        infoMap.put(activity.name, activity);
      }
      LinkedHashSet<String> ordered = new LinkedHashSet<>();
      for (String name : summary.orderedNames) {
        if (infoMap.containsKey(name)) ordered.add(name);
      }
      if (launchActivity != null && infoMap.containsKey(launchActivity)) ordered.add(launchActivity);
      List<String> rest = new ArrayList<>();
      for (String name : infoMap.keySet()) {
        if (!ordered.contains(name)) rest.add(name);
      }
      Collections.sort(rest);
      ordered.addAll(rest);
      String appLabel = getAppLabel(pm, pkgInfo);
      for (String name : ordered) {
        ActivityInfo activity = infoMap.get(name);
        String label = "";
        try {
          CharSequence text = activity.loadLabel(pm);
          label = text == null ? "" : text.toString().trim();
        } catch (Exception ignored) {
        }
        if (label.isEmpty() || label.equals(packageName) || (!appLabel.isEmpty() && label.equals(appLabel))) {
          label = name.contains(".") ? name.substring(name.lastIndexOf('.') + 1) : name;
        }
        WritableMap item = Arguments.createMap();
        item.putString("name", name);
        item.putString("label", label);
        result.pushMap(item);
      }
    } catch (Exception ignored) {
    }
    return result;
  }

  private static class AppTarget {
    final String packageName;
    final List<String> activityNames;

    AppTarget(String packageName, List<String> activityNames) {
      this.packageName = packageName;
      this.activityNames = activityNames == null ? new ArrayList<String>() : activityNames;
    }
  }

  private static class ActivitySummary {
    final List<String> orderedNames = new ArrayList<>();
    boolean hasMusic = false;
    boolean hasBt = false;
    boolean hasExported = false;
  }

  private static class InstalledApp {
    final String packageName;
    final String label;
    final String activityName;
    final int score;

    InstalledApp(String packageName, String label, String activityName, int score) {
      this.packageName = packageName;
      this.label = label;
      this.activityName = activityName == null ? "" : activityName;
      this.score = score;
    }
  }

  private static boolean containsAny(String text, String... keywords) {
    if (text == null || text.isEmpty()) return false;
    for (String keyword : keywords) {
      if (text.contains(keyword)) return true;
    }
    return false;
  }

  private static void addIfAbsent(List<String> list, String value) {
    if (value == null || value.isEmpty() || list.contains(value)) return;
    list.add(value);
  }

  private static String getAppLabel(PackageManager pm, PackageInfo pkgInfo) {
    try {
      CharSequence text = pkgInfo.applicationInfo == null ? null : pkgInfo.applicationInfo.loadLabel(pm);
      return text == null ? "" : text.toString().trim();
    } catch (Exception e) {
      return "";
    }
  }

  private String getLaunchActivityName(PackageManager pm, String pkg) {
    try {
      Intent launchIntent = pm.getLaunchIntentForPackage(pkg);
      if (launchIntent != null && launchIntent.getComponent() != null) {
        return launchIntent.getComponent().getClassName();
      }
    } catch (Exception ignored) {
    }
    return "";
  }

  /**
   * 按「音乐+蓝牙界面 → 音乐界面 → 蓝牙界面 → 默认入口 → 其它可用 Activity」排序包内 Activity，
   * 避免直接启动包默认入口打开通话记录/拨号等非音乐界面
   */
  private ActivitySummary summarizePackageActivities(ActivityInfo[] activities, String launchActivity) {
    ActivitySummary summary = new ActivitySummary();
    List<String> musicBtActivities = new ArrayList<>();
    List<String> musicActivities = new ArrayList<>();
    List<String> btActivities = new ArrayList<>();
    List<String> exportedActivities = new ArrayList<>();
    List<String> allActivities = new ArrayList<>();
    if (activities != null) {
      for (ActivityInfo activity : activities) {
        if (activity == null || activity.name == null || !activity.enabled) continue;
        String nameLower = activity.name.toLowerCase(Locale.US);
        boolean nameHasMusic = containsAny(nameLower, "music", "player", "a2dp", "avrcp", "media", "audio");
        boolean nameHasBt = isBluetoothPackage(nameLower) || containsAny(nameLower, "bluetooth", "blue");
        if (nameHasMusic) summary.hasMusic = true;
        if (nameHasBt) summary.hasBt = true;
        allActivities.add(activity.name);
        if (activity.exported) {
          summary.hasExported = true;
          exportedActivities.add(activity.name);
        }
        if (nameHasMusic && nameHasBt) musicBtActivities.add(activity.name);
        else if (nameHasMusic) musicActivities.add(activity.name);
        else if (nameHasBt) btActivities.add(activity.name);
      }
    }
    try {
      for (String name : musicBtActivities) addIfAbsent(summary.orderedNames, name);
      for (String name : musicActivities) addIfAbsent(summary.orderedNames, name);
      for (String name : btActivities) addIfAbsent(summary.orderedNames, name);
      addIfAbsent(summary.orderedNames, launchActivity);
      for (String name : exportedActivities) addIfAbsent(summary.orderedNames, name);
      for (String name : allActivities) addIfAbsent(summary.orderedNames, name);
    } catch (Exception ignored) {
    }
    return summary;
  }

  /**
   * 按用户自选包名解析车机蓝牙音乐应用；preferredActivity 非空时将其排在页面列表首位
   */
  private AppTarget resolveBluetoothMusicPackageByName(String packageName, String preferredActivity) {
    if (packageName == null || packageName.isEmpty()) return null;
    PackageManager pm = reactContext.getPackageManager();
    try {
      PackageInfo pkgInfo = pm.getPackageInfo(packageName, PackageManager.GET_ACTIVITIES);
      if (pkgInfo == null) return null;
      if (pkgInfo.applicationInfo != null && !pkgInfo.applicationInfo.enabled) return null;
      String launchActivity = getLaunchActivityName(pm, packageName);
      ActivitySummary summary = summarizePackageActivities(pkgInfo.activities, launchActivity);
      if (!summary.hasExported && launchActivity.isEmpty()) return null;
      List<String> orderedNames = new ArrayList<>();
      addIfAbsent(orderedNames, preferredActivity);
      for (String name : summary.orderedNames) addIfAbsent(orderedNames, name);
      return new AppTarget(packageName, orderedNames);
    } catch (Exception e) {
      return null;
    }
  }

  /**
   * 列出可启动的已安装应用（蓝牙/音乐相关应用优先），供设置页选择
   */
  private WritableArray listInstalledApps() {
    WritableArray result = Arguments.createArray();
    PackageManager pm = reactContext.getPackageManager();
    String ownPackage = reactContext.getPackageName();
    List<PackageInfo> packages = null;
    try {
      packages = pm.getInstalledPackages(PackageManager.GET_ACTIVITIES);
    } catch (Exception ignored) {
    }
    if (packages == null) return result;
    List<InstalledApp> apps = new ArrayList<>();
    for (PackageInfo pkgInfo : packages) {
      if (pkgInfo == null || pkgInfo.packageName == null) continue;
      if (pkgInfo.applicationInfo != null && !pkgInfo.applicationInfo.enabled) continue;
      String pkg = pkgInfo.packageName;
      if (ownPackage.equals(pkg)) continue;
      String launchActivity = getLaunchActivityName(pm, pkg);
      ActivitySummary summary = summarizePackageActivities(pkgInfo.activities, launchActivity);
      if (!summary.hasExported && launchActivity.isEmpty()) continue;
      String label = getAppLabel(pm, pkgInfo);
      String labelLower = label.toLowerCase(Locale.US);
      String pkgLower = pkg.toLowerCase(Locale.US);
      boolean btHint = isBluetoothPackage(pkg) || containsAny(labelLower, "蓝牙", "蓝芽", "bluetooth") || summary.hasBt;
      boolean musicHint = containsAny(labelLower, "音乐", "音樂", "music", "播放", "音频", "音讯", "音訊", "audio", "player", "媒体", "媒體") ||
        containsAny(pkgLower, "music", "player", "audio", "media") || summary.hasMusic;
      int score = 0;
      if (btHint && musicHint) score += 30;
      else if (btHint) score += 15;
      else if (musicHint) score += 5;
      if (!launchActivity.isEmpty()) score += 3;
      apps.add(new InstalledApp(pkg, label.isEmpty() ? pkg : label, summary.orderedNames.get(0), score));
    }
    Collections.sort(apps, new Comparator<InstalledApp>() {
      @Override
      public int compare(InstalledApp first, InstalledApp second) {
        if (first.score != second.score) return second.score - first.score;
        return first.label.toLowerCase(Locale.US).compareTo(second.label.toLowerCase(Locale.US));
      }
    });
    for (InstalledApp app : apps) {
      WritableMap item = Arguments.createMap();
      item.putString("packageName", app.packageName);
      item.putString("label", app.label);
      item.putString("activityName", app.activityName);
      result.pushMap(item);
    }
    return result;
  }

  /**
   * 查找车机上用于播放手机蓝牙音乐的应用：优先使用蓝牙媒体会话/通知所属包名，
   * 其次扫描全部已安装应用（含桌面无图标的应用）按包名、应用名称与 Activity 名称中的蓝牙/音乐关键词匹配，
   * 并排除电话/通话记录/联系人/设置等非音乐应用
   */
  private AppTarget resolveBluetoothMusicPackage() {
    LinkedHashSet<String> bluetoothPackages = new LinkedHashSet<>();
    try {
      updatePhoneMusicController();
    } catch (Exception ignored) {
    }
    MediaController controller = phoneMusicController;
    if (controller != null) {
      try {
        String pkg = controller.getPackageName();
        if (pkg != null && isBluetoothPackage(pkg)) bluetoothPackages.add(pkg);
      } catch (Exception ignored) {
      }
    }
    if (notificationMeta != null && isBluetoothPackage(notificationMeta.packageName)) {
      bluetoothPackages.add(notificationMeta.packageName);
    }
    List<MediaController> sessions = getPhoneMusicSessions();
    if (sessions != null) {
      for (MediaController session : sessions) {
        if (session == null) continue;
        try {
          String pkg = session.getPackageName();
          if (pkg != null && isBluetoothPackage(pkg)) bluetoothPackages.add(pkg);
        } catch (Exception ignored) {
        }
      }
    }

    PackageManager pm = reactContext.getPackageManager();
    String ownPackage = reactContext.getPackageName();
    AppTarget bestTarget = null;
    int bestScore = 0;
    List<PackageInfo> packages = null;
    try {
      packages = pm.getInstalledPackages(PackageManager.GET_ACTIVITIES);
    } catch (Exception ignored) {
    }
    if (packages != null) {
      for (PackageInfo pkgInfo : packages) {
        if (pkgInfo == null || pkgInfo.packageName == null) continue;
        if (pkgInfo.applicationInfo != null && !pkgInfo.applicationInfo.enabled) continue;
        String pkg = pkgInfo.packageName;
        if (ownPackage.equals(pkg)) continue;
        String pkgLower = pkg.toLowerCase(Locale.US);
        String label = getAppLabel(pm, pkgInfo).toLowerCase(Locale.US);
        String launchActivity = getLaunchActivityName(pm, pkg);
        ActivitySummary summary = summarizePackageActivities(pkgInfo.activities, launchActivity);

        boolean fromBluetoothMedia = bluetoothPackages.contains(pkg);
        boolean btPackage = isBluetoothPackage(pkg);
        boolean labelHasBt = containsAny(label, "蓝牙", "蓝芽", "bluetooth", "bt");
        boolean labelHasMusic = containsAny(label, "音乐", "音樂", "music", "播放", "音频", "音讯", "音訊", "audio", "player", "媒体", "媒體", "media");
        boolean pkgHasMusic = containsAny(pkgLower, "music", "player", "audio", "media");
        // 排除通话/联系人/拨号/设置等非音乐类应用，避免把蓝牙电话或通话记录应用当成蓝牙音乐应用
        boolean labelIsNonMusic = containsAny(label, "电话", "電話", "通话", "通話", "拨号", "撥號", "联系人", "聯絡人", "通讯录", "通訊錄", "短信", "信息", "phone", "call", "dial", "contact", "sms", "message", "设置", "設定", "setting");
        boolean pkgIsNonMusic = containsAny(pkgLower, "phone", "dial", "contact", "call", "telecom", "sms", "setting", "incallui");

        boolean hasMusicHint = labelHasMusic || pkgHasMusic || summary.hasMusic;
        boolean hasBtHint = btPackage || labelHasBt || summary.hasBt || fromBluetoothMedia;
        if ((labelIsNonMusic || pkgIsNonMusic) && !labelHasMusic && !summary.hasMusic) continue;
        // 系统蓝牙服务包没有音乐界面，仅在确实存在音乐入口时才考虑
        if ("com.android.bluetooth".equals(pkg) && !hasMusicHint) continue;
        boolean strongCandidate = fromBluetoothMedia || (hasBtHint && hasMusicHint);
        // 兜底：包名明确为蓝牙应用（如 com.xxx.bt）但无任何音乐关键词时，仍尝试打开它
        boolean weakCandidate = btPackage;
        if (!strongCandidate && !weakCandidate) continue;
        if (summary.orderedNames.isEmpty()) continue;

        int score = 0;
        if (fromBluetoothMedia) score += 100;
        if (labelHasBt && labelHasMusic) score += 40;
        if (btPackage && hasMusicHint) score += 30;
        else if (hasBtHint && hasMusicHint) score += 20;
        if (labelHasMusic) score += 8;
        if (pkgHasMusic) score += 8;
        if (summary.hasMusic) score += 8;
        if (btPackage) score += 6;
        if (labelHasBt) score += 6;
        if (weakCandidate && !strongCandidate) score += 2;
        if (score > bestScore) {
          bestScore = score;
          bestTarget = new AppTarget(pkg, summary.orderedNames);
        }
      }
    }
    if (bestTarget != null) return bestTarget;
    for (String pkg : bluetoothPackages) {
      if (pm.getLaunchIntentForPackage(pkg) != null) return new AppTarget(pkg, null);
    }
    return null;
  }

  private boolean launchPackage(AppTarget target) {
    // 部分车机把蓝牙电话、通话记录与蓝牙音乐放在同一应用包的不同入口 Activity，
    // 直接按包名启动会打开默认主入口（通话记录），需按解析到的音乐入口依次尝试
    for (String activityName : target.activityNames) {
      if (activityName == null || activityName.isEmpty()) continue;
      try {
        Intent intent = new Intent();
        intent.setClassName(target.packageName, activityName);
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_RESET_TASK_IF_NEEDED);
        reactContext.startActivity(intent);
        return true;
      } catch (Exception ignored) {
      }
    }
    try {
      PackageManager pm = reactContext.getPackageManager();
      Intent intent = pm.getLaunchIntentForPackage(target.packageName);
      if (intent == null) return false;
      intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_RESET_TASK_IF_NEEDED);
      reactContext.startActivity(intent);
      return true;
    } catch (Exception e) {
      return false;
    }
  }

  /**
   * 列出车机上蓝牙/音乐相关的应用，供诊断检测不到蓝牙音乐应用时参考
   */
  private String describeBluetoothAppCandidates() {
    long now = SystemClock.elapsedRealtime();
    if (cachedBtAppCandidates != null && now - cachedBtAppCandidatesAt < 30000) {
      return cachedBtAppCandidates;
    }
    PackageManager pm = reactContext.getPackageManager();
    String ownPackage = reactContext.getPackageName();
    List<String> items = new ArrayList<>();
    try {
      List<PackageInfo> packages = pm.getInstalledPackages(0);
      if (packages != null) {
        for (PackageInfo pkgInfo : packages) {
          if (pkgInfo == null || pkgInfo.packageName == null) continue;
          if (pkgInfo.applicationInfo != null && !pkgInfo.applicationInfo.enabled) continue;
          String pkg = pkgInfo.packageName;
          if (ownPackage.equals(pkg)) continue;
          String label = "";
          try {
            CharSequence text = pkgInfo.applicationInfo == null ? null : pkgInfo.applicationInfo.loadLabel(pm);
            label = text == null ? "" : text.toString().trim();
          } catch (Exception ignored) {
          }
          String labelLower = label.toLowerCase(Locale.US);
          String pkgLower = pkg.toLowerCase(Locale.US);
          boolean btRelated = isBluetoothPackage(pkg) || containsAny(labelLower, "蓝牙", "蓝芽", "bluetooth");
          boolean musicRelated = containsAny(pkgLower, "music", "player", "audio", "media") ||
            containsAny(labelLower, "音乐", "音樂", "music", "播放", "音频", "音讯", "音訊", "audio", "player", "媒体", "媒體");
          if (!btRelated && !musicRelated) continue;
          items.add(label.isEmpty() ? pkg : label + "(" + pkg + ")");
          if (items.size() >= 8) break;
        }
      }
    } catch (Exception ignored) {
    }
    StringBuilder builder = new StringBuilder();
    for (String item : items) {
      if (builder.length() > 0) builder.append("、");
      builder.append(item);
    }
    cachedBtAppCandidates = builder.toString();
    cachedBtAppCandidatesAt = now;
    return cachedBtAppCandidates;
  }

  public static void notifyPhoneMusicChanged() {
    final CarModule module = instance;
    if (module == null) return;
    module.mainHandler.post(new Runnable() {
      @Override
      public void run() {
        module.handlePhoneMusicExternalChange();
      }
    });
  }

  private void handlePhoneMusicExternalChange() {
    if (listenerCount <= 0) return;
    refreshNotificationMeta();
    updatePhoneMusicController();
    emitPhoneMusicState();
  }

  private void startPhoneMusicMonitoring() {
    mainHandler.post(new Runnable() {
      @Override
      public void run() {
        ensurePhoneMusicSessionManager();
        registerPhoneMusicSessionsListenerIfPossible();
        refreshNotificationMeta();
        updatePhoneMusicController();
      }
    });
  }

  private void stopPhoneMusicMonitoring() {
    mainHandler.post(new Runnable() {
      @Override
      public void run() {
        unregisterPhoneMusicSessionsListener();
        releasePhoneMusicController();
        notificationMeta = null;
      }
    });
  }

  private void ensurePhoneMusicSessionManager() {
    if (mediaSessionManager == null) {
      try {
        mediaSessionManager = (MediaSessionManager) reactContext.getSystemService(Context.MEDIA_SESSION_SERVICE);
      } catch (Exception ignored) {
      }
    }
    if (phoneMusicListenerComponent == null) {
      try {
        phoneMusicListenerComponent = new ComponentName(reactContext, PhoneMusicListenerService.class);
      } catch (Exception ignored) {
      }
    }
  }

  private boolean isPhoneMusicListenerEnabled() {
    if (PhoneMusicListenerService.getInstance() != null) return true;
    ensurePhoneMusicSessionManager();
    try {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O_MR1 && phoneMusicListenerComponent != null) {
        NotificationManager notificationManager = (NotificationManager) reactContext.getSystemService(Context.NOTIFICATION_SERVICE);
        if (notificationManager != null && notificationManager.isNotificationListenerAccessGranted(phoneMusicListenerComponent)) {
          return true;
        }
      }
    } catch (Exception ignored) {
    }
    try {
      String enabled = Settings.Secure.getString(reactContext.getContentResolver(), "enabled_notification_listeners");
      if (enabled != null && !enabled.isEmpty()) {
        String ownPackage = reactContext.getPackageName();
        for (String name : enabled.split(":")) {
          ComponentName componentName = ComponentName.unflattenFromString(name);
          if (componentName != null && ownPackage.equals(componentName.getPackageName())) return true;
        }
      }
    } catch (Exception ignored) {
    }
    return false;
  }

  private void registerPhoneMusicSessionsListenerIfPossible() {
    if (phoneMusicSessionsListenerRegistered) return;
    ensurePhoneMusicSessionManager();
    if (mediaSessionManager == null || phoneMusicListenerComponent == null) return;
    if (!isPhoneMusicListenerEnabled()) return;
    try {
      mediaSessionManager.addOnActiveSessionsChangedListener(phoneMusicSessionsListener, phoneMusicListenerComponent);
      phoneMusicSessionsListenerRegistered = true;
    } catch (Exception ignored) {
    }
  }

  private void unregisterPhoneMusicSessionsListener() {
    if (!phoneMusicSessionsListenerRegistered) return;
    phoneMusicSessionsListenerRegistered = false;
    try {
      if (mediaSessionManager != null) mediaSessionManager.removeOnActiveSessionsChangedListener(phoneMusicSessionsListener);
    } catch (Exception ignored) {
    }
  }

  private void updatePhoneMusicController() {
    ensurePhoneMusicSessionManager();
    registerPhoneMusicSessionsListenerIfPossible();
    MediaController selected = pickPhoneMusicController(getPhoneMusicSessions());
    MediaController current = phoneMusicController;
    if (selected != null && current != null && sameSession(current, selected)) return;
    releasePhoneMusicController();
    if (selected == null) return;
    phoneMusicController = selected;
    phoneMusicControllerCallback = new MediaController.Callback() {
      @Override
      public void onPlaybackStateChanged(PlaybackState state) {
        mainHandler.post(new Runnable() {
          @Override
          public void run() {
            emitPhoneMusicState();
          }
        });
      }

      @Override
      public void onMetadataChanged(MediaMetadata metadata) {
        mainHandler.post(new Runnable() {
          @Override
          public void run() {
            emitPhoneMusicState();
          }
        });
      }

      @Override
      public void onSessionDestroyed() {
        mainHandler.post(new Runnable() {
          @Override
          public void run() {
            handlePhoneMusicExternalChange();
          }
        });
      }
    };
    try {
      selected.registerCallback(phoneMusicControllerCallback);
    } catch (Exception ignored) {
    }
  }

  private void releasePhoneMusicController() {
    if (phoneMusicController != null && phoneMusicControllerCallback != null) {
      try {
        phoneMusicController.unregisterCallback(phoneMusicControllerCallback);
      } catch (Exception ignored) {
      }
    }
    phoneMusicController = null;
    phoneMusicControllerCallback = null;
  }

  private List<MediaController> getPhoneMusicSessions() {
    if (mediaSessionManager == null || phoneMusicListenerComponent == null) return null;
    if (!isPhoneMusicListenerEnabled()) return null;
    try {
      return mediaSessionManager.getActiveSessions(phoneMusicListenerComponent);
    } catch (Exception e) {
      return null;
    }
  }

  private MediaController pickPhoneMusicController(List<MediaController> sessions) {
    if (sessions == null) return null;
    String ownPackage = reactContext.getPackageName();
    MediaController bluetoothPlaying = null;
    boolean bluetoothPlayingHasMeta = false;
    MediaController bluetoothOther = null;
    boolean bluetoothOtherHasMeta = false;
    MediaController otherPlaying = null;
    boolean otherPlayingHasMeta = false;
    MediaController otherPausedWithMeta = null;
    for (MediaController controller : sessions) {
      if (controller == null) continue;
      String packageName;
      try {
        packageName = controller.getPackageName();
      } catch (Exception e) {
        continue;
      }
      if (packageName == null || ownPackage.equals(packageName)) continue;
      boolean playing = isPlayingState(safePlaybackState(controller));
      boolean hasMeta = controllerHasMetadata(controller);
      if (isBluetoothPackage(packageName)) {
        if (playing) {
          if (bluetoothPlaying == null || (hasMeta && !bluetoothPlayingHasMeta)) {
            bluetoothPlaying = controller;
            bluetoothPlayingHasMeta = hasMeta;
          }
        } else if (bluetoothOther == null || (hasMeta && !bluetoothOtherHasMeta)) {
          bluetoothOther = controller;
          bluetoothOtherHasMeta = hasMeta;
        }
      } else if (playing) {
        if (otherPlaying == null || (hasMeta && !otherPlayingHasMeta)) {
          otherPlaying = controller;
          otherPlayingHasMeta = hasMeta;
        }
      } else if (hasMeta && otherPausedWithMeta == null) {
        // 车机蓝牙音乐页面的会话可能未上报播放状态，但仍携带歌名等元数据，需要作为兜底选中
        otherPausedWithMeta = controller;
      }
    }
    if (bluetoothPlaying != null) return bluetoothPlaying;
    if (bluetoothOther != null) return bluetoothOther;
    if (otherPlaying != null) return otherPlaying;
    return otherPausedWithMeta;
  }

  private static String safeMetadataString(MediaMetadata metadata, String key) {
    if (metadata == null) return "";
    try {
      Object value = metadata.getText(key);
      if (value instanceof CharSequence) {
        String text = value.toString().trim();
        if (!text.isEmpty()) return text;
      }
    } catch (Exception ignored) {
    }
    try {
      String value = metadata.getString(key);
      return value == null ? "" : value.trim();
    } catch (Exception ignored) {
      return "";
    }
  }

  private static boolean controllerHasMetadata(MediaController controller) {
    if (controller == null) return false;
    try {
      MediaMetadata metadata = controller.getMetadata();
      return !safeMetadataString(metadata, MediaMetadata.METADATA_KEY_TITLE).isEmpty();
    } catch (Exception e) {
      return false;
    }
  }

  private boolean sameSession(MediaController first, MediaController second) {
    try {
      return first.getSessionToken().equals(second.getSessionToken());
    } catch (Exception e) {
      return false;
    }
  }

  private static PlaybackState safePlaybackState(MediaController controller) {
    try {
      return controller.getPlaybackState();
    } catch (Exception e) {
      return null;
    }
  }

  private static boolean isPlayingState(PlaybackState playbackState) {
    if (playbackState == null) return false;
    int state = playbackState.getState();
    return state == PlaybackState.STATE_PLAYING ||
      state == PlaybackState.STATE_BUFFERING ||
      state == PlaybackState.STATE_CONNECTING ||
      state == PlaybackState.STATE_FAST_FORWARDING ||
      state == PlaybackState.STATE_REWINDING;
  }

  private boolean dispatchPhoneControllerCommand(MediaController controller, MediaController.TransportControls controls, String command) {
    if (command == null) return false;
    switch (command) {
      case "play":
        controls.play();
        return true;
      case "pause":
        controls.pause();
        return true;
      case "toggle":
        if (isPlayingState(safePlaybackState(controller))) controls.pause();
        else controls.play();
        return true;
      case "next":
        controls.skipToNext();
        return true;
      case "prev":
        controls.skipToPrevious();
        return true;
      default:
        return false;
    }
  }

  private boolean dispatchPhoneMediaKey(String command) {
    if (command == null) return false;
    int keyCode;
    switch (command) {
      case "play":
        keyCode = KeyEvent.KEYCODE_MEDIA_PLAY;
        break;
      case "pause":
        keyCode = KeyEvent.KEYCODE_MEDIA_PAUSE;
        break;
      case "toggle":
        keyCode = KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE;
        break;
      case "next":
        keyCode = KeyEvent.KEYCODE_MEDIA_NEXT;
        break;
      case "prev":
        keyCode = KeyEvent.KEYCODE_MEDIA_PREVIOUS;
        break;
      default:
        return false;
    }
    try {
      AudioManager audioManager = (AudioManager) reactContext.getSystemService(Context.AUDIO_SERVICE);
      if (audioManager == null) return false;
      long now = SystemClock.uptimeMillis();
      audioManager.dispatchMediaKeyEvent(new KeyEvent(now, now, KeyEvent.ACTION_DOWN, keyCode, 0));
      audioManager.dispatchMediaKeyEvent(new KeyEvent(now, now, KeyEvent.ACTION_UP, keyCode, 0));
      return true;
    } catch (Exception e) {
      return false;
    }
  }

  private void refreshNotificationMeta() {
    try {
      notificationMeta = PhoneMusicListenerService.readLatestMediaMeta(reactContext.getPackageName());
    } catch (Exception ignored) {
      notificationMeta = null;
    }
  }

  private WritableMap buildPhoneMusicState(boolean ownPlaying) {
    WritableMap state = Arguments.createMap();
    boolean listenerEnabled = isPhoneMusicListenerEnabled();
    state.putBoolean("listenerEnabled", listenerEnabled);

    MediaController controller = phoneMusicController;
    PlaybackState playbackState = null;
    MediaMetadata metadata = null;
    if (controller != null) {
      playbackState = safePlaybackState(controller);
      try {
        metadata = controller.getMetadata();
      } catch (Exception ignored) {
      }
    }
    boolean hasSession = controller != null;
    boolean sessionPlaying = isPlayingState(playbackState);
    String sessionPackage = "";
    if (controller != null) {
      try {
        sessionPackage = controller.getPackageName();
      } catch (Exception ignored) {
      }
    }
    PhoneMusicListenerService.MediaMeta meta = notificationMeta;
    // 部分车机不作为标准 A2DP Sink 上报连接状态，但蓝牙媒体会话/通知存在时说明手机已通过蓝牙连接
    boolean bluetoothMediaLinked = hasSession && isBluetoothPackage(sessionPackage);
    bluetoothMediaLinked = bluetoothMediaLinked || (meta != null && isBluetoothPackage(meta.packageName));
    boolean explicitBluetoothMedia = a2dpSinkPlaying || bluetoothMediaLinked || hasSession || meta != null;
    boolean connected = isA2dpConnected() || explicitBluetoothMedia;
    boolean adapterEnabled = isBluetoothAdapterEnabled();
    // 部分车机（厂商定制蓝牙芯片）只上报 ACL 连接，不暴露 A2DP/AVRCP Profile，也不产生媒体会话/通知，
    // 但手机音乐经车机蓝牙通道播放时系统媒体流会处于活跃状态；本应用未播放时据此兜底判定手机蓝牙音乐
    boolean otherMusicPlaying = isOtherMusicPlaying(ownPlaying);
    boolean audioFallback = !explicitBluetoothMedia && adapterEnabled && otherMusicPlaying;
    if (!connected && audioFallback) connected = true;
    state.putBoolean("connected", connected);

    boolean phonePlaying;
    if (hasSession) {
      if (playbackState == null || playbackState.getState() == PlaybackState.STATE_NONE) {
        phonePlaying = connected && otherMusicPlaying;
      } else {
        phonePlaying = connected && sessionPlaying;
      }
    } else {
      phonePlaying = connected && otherMusicPlaying;
    }

    String title = "";
    String artist = "";
    String album = "";
    long duration = 0;
    if (metadata != null) {
      title = safeMetadataString(metadata, MediaMetadata.METADATA_KEY_TITLE);
      artist = safeMetadataString(metadata, MediaMetadata.METADATA_KEY_ARTIST);
      album = safeMetadataString(metadata, MediaMetadata.METADATA_KEY_ALBUM);
      try {
        duration = metadata.getLong(MediaMetadata.METADATA_KEY_DURATION);
      } catch (Exception ignored) {
      }
    }
    // 选中的会话没有歌名时，尝试从其它活跃媒体会话（含非播放状态的蓝牙音乐页面）读取元数据
    if (title.isEmpty()) {
      List<MediaController> sessions = getPhoneMusicSessions();
      if (sessions != null) {
        String ownPackage = reactContext.getPackageName();
        for (MediaController session : sessions) {
          if (session == null) continue;
          try {
            String pkg = session.getPackageName();
            if (pkg == null || ownPackage.equals(pkg)) continue;
            MediaMetadata other = session.getMetadata();
            String otherTitle = safeMetadataString(other, MediaMetadata.METADATA_KEY_TITLE);
            if (otherTitle.isEmpty()) continue;
            title = otherTitle;
            String otherArtist = safeMetadataString(other, MediaMetadata.METADATA_KEY_ARTIST);
            String otherAlbum = safeMetadataString(other, MediaMetadata.METADATA_KEY_ALBUM);
            if (artist.isEmpty()) artist = otherArtist;
            if (album.isEmpty()) album = otherAlbum;
            if (duration <= 0) {
              try {
                duration = other.getLong(MediaMetadata.METADATA_KEY_DURATION);
              } catch (Exception ignored) {
              }
            }
            break;
          } catch (Exception ignored) {
          }
        }
      }
    }
    if (meta != null) {
      if (title.isEmpty()) title = safeString(meta.title);
      if (artist.isEmpty()) artist = safeString(meta.artist);
      if (album.isEmpty()) album = safeString(meta.album);
      if (duration <= 0) duration = Math.max(meta.duration, 0);
    }
    long position = 0;
    if (playbackState != null) {
      position = Math.max(playbackState.getPosition(), 0);
      if (sessionPlaying) {
        long updateTime = playbackState.getLastPositionUpdateTime();
        float speed = playbackState.getPlaybackSpeed();
        if (updateTime > 0 && speed > 0) {
          long elapsed = SystemClock.elapsedRealtime() - updateTime;
          if (elapsed > 0) position += (long) (elapsed * speed);
        }
      }
    }
    if (duration > 0 && position > duration) position = duration;

    state.putBoolean("phonePlaying", phonePlaying);
    state.putBoolean("playing", phonePlaying);
    state.putString("title", title);
    state.putString("artist", artist);
    state.putString("album", album);
    state.putDouble("duration", (double) Math.max(duration, 0));
    state.putDouble("position", (double) position);
    state.putString("packageName", sessionPackage == null ? "" : sessionPackage);
    String source = "";
    if (hasSession) source = "session";
    else if (phonePlaying) source = meta != null ? "notification" : "audio";
    state.putString("source", source);
    // 诊断字段，供车机设置页排查手机蓝牙音乐检测问题
    state.putBoolean("btEnabled", adapterEnabled);
    state.putString("btProfiles", describeConnectedBluetoothProfiles());
    state.putInt("sdkInt", Build.VERSION.SDK_INT);
    state.putInt("btBonded", countBondedBluetoothDevices());
    state.putBoolean("audioFallback", audioFallback);
    state.putBoolean("sinkPlaying", a2dpSinkPlaying);
    state.putBoolean("hasSession", hasSession);
    state.putBoolean("sessionPlaying", sessionPlaying);
    state.putString("sessionPackage", sessionPackage == null ? "" : sessionPackage);
    state.putBoolean("hasNotification", meta != null);
    state.putString("notificationPackage", meta != null && meta.packageName != null ? meta.packageName : "");
    state.putBoolean("musicActive", safeIsMusicActive());
    state.putInt("activeMediaCount", countActiveMediaPlaybacks());
    state.putString("btCandidates", describeBluetoothAppCandidates());
    return state;
  }

  private void emitPhoneMusicState() {
    try {
      WritableMap state = buildPhoneMusicState(lastOwnPlaying);
      reactContext
        .getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter.class)
        .emit(EVENT_PHONE_MUSIC_STATE_CHANGED, state);
    } catch (Exception ignored) {
    }
  }

  private static String safeString(String value) {
    return value == null ? "" : value.trim();
  }

  static boolean isBluetoothPackage(String packageName) {
    if (packageName == null) return false;
    String lower = packageName.toLowerCase(Locale.US);
    for (String part : lower.split("\\.")) {
      if (part.equals("bt") || part.startsWith("bt") || part.endsWith("bt") || part.contains("bluetooth") ||
        part.contains("avrcp") || part.contains("a2dp")) {
        return true;
      }
    }
    return false;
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
   * 优先通过反射调用旧版 WifiManager#setWifiApEnabled（Android 9 及以下 / 部分定制 ROM 可用），
   * 其次通过 Shizuku 执行 cmd wifi start-softap，再在 Android 11+ 尝试 TetheringManager#startTethering，
   * 低版本反射调用 ConnectivityManager#startTethering。
   * 返回结果：enabled / already_enabled / disabled / noop / need_permission（需授予「修改系统设置」权限）/
   * manual（需手动开启）/ failed / shizuku_not_installed / shizuku_not_running / shizuku_need_permission /
   * shizuku_not_supported。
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
        String result = enableHotspot();
        if ("enabled".equals(result)) {
          prefs.edit().putBoolean(KEY_HOTSPOT_OWNED, true).apply();
          promise.resolve("enabled");
        } else {
          promise.resolve(result);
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
   * 打开系统热点设置或权限授权页面：
   * requestWriteSettings 为 true 且尚未授予「修改系统设置」权限时优先打开该权限授权页，
   * 否则打开系统热点设置页供用户手动开启热点。
   * 返回打开后的页面类型：write_settings / hotspot_settings / failed
   */
  @ReactMethod
  public void openHotspotSettings(boolean requestWriteSettings, Promise promise) {
    try {
      if (requestWriteSettings && Build.VERSION.SDK_INT >= Build.VERSION_CODES.M && !canWriteSystemSettings()) {
        Intent writeSettingsIntent = new Intent(Settings.ACTION_MANAGE_WRITE_SETTINGS,
          Uri.parse("package:" + reactContext.getPackageName()));
        if (startSettingsActivity(writeSettingsIntent)) {
          promise.resolve("write_settings");
          return;
        }
      }
      Intent[] candidates = new Intent[] {
        new Intent("android.settings.WIFI_TETHER_SETTINGS"),
        new Intent().setComponent(new ComponentName("com.android.settings", "com.android.settings.TetherSettings")),
        new Intent().setComponent(new ComponentName("com.android.settings", "com.android.settings.WifiTetherSettings")),
        new Intent().setComponent(new ComponentName("com.android.settings", "com.android.settings.wifi.tether.WifiTetherSettings")),
        new Intent(Settings.ACTION_WIRELESS_SETTINGS),
        new Intent(Settings.ACTION_SETTINGS)
      };
      for (Intent intent : candidates) {
        if (startSettingsActivity(intent)) {
          promise.resolve("hotspot_settings");
          return;
        }
      }
      promise.resolve("failed");
    } catch (Exception e) {
      promise.resolve("failed");
    }
  }

  /**
   * 获取 Shizuku 状态：authorized / shizuku_need_permission / shizuku_not_installed /
   * shizuku_not_running / shizuku_not_supported
   */
  @ReactMethod
  public void getShizukuStatus(Promise promise) {
    promise.resolve(getShizukuStatusInternal());
  }

  /**
   * 申请 Shizuku 权限，返回是否已授权
   */
  @ReactMethod
  public void requestShizukuPermission(Promise promise) {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.N) {
      promise.resolve(false);
      return;
    }
    try {
      ShizukuHotspot.requestPermission(promise);
    } catch (Throwable e) {
      promise.resolve(false);
    }
  }

  /**
   * 安装内置的 Shizuku APK（未安装时自动调起系统安装界面）
   * 返回 installer_opened / already_installed / failed
   */
  @ReactMethod
  public void installBundledShizuku(Promise promise) {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.N) {
      promise.resolve("failed");
      return;
    }
    try {
      if (ShizukuHotspot.isInstalled(reactContext)) {
        promise.resolve("already_installed");
        return;
      }
      File cacheDir = new File(reactContext.getCacheDir(), "shizuku");
      if (!cacheDir.exists() && !cacheDir.mkdirs()) {
        promise.resolve("failed");
        return;
      }
      File apkFile = new File(cacheDir, "shizuku.apk");
      copyAssetToFile(SHIZUKU_APK_ASSET, apkFile);
      Uri contentUri = FileProvider.getUriForFile(reactContext, reactContext.getPackageName() + ".provider", apkFile);
      Intent installIntent = new Intent(Intent.ACTION_INSTALL_PACKAGE);
      installIntent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
      installIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
      installIntent.setData(contentUri);
      installIntent.putExtra(Intent.EXTRA_INSTALLER_PACKAGE_NAME, reactContext.getPackageName());
      reactContext.startActivity(installIntent);
      promise.resolve("installer_opened");
    } catch (Throwable e) {
      promise.resolve("failed");
    }
  }

  /**
   * 尝试自动启动 Shizuku：已 root 时通过 su 执行 Shizuku 自带启动程序；
   * 无 root 时普通应用无法直接拉起 Shizuku 服务，改为打开 Shizuku 应用界面。
   * 返回 started / launched / not_installed / failed
   */
  @ReactMethod
  public void tryStartShizuku(Promise promise) {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.N) {
      promise.resolve("failed");
      return;
    }
    try {
      if (!ShizukuHotspot.isInstalled(reactContext)) {
        promise.resolve("not_installed");
        return;
      }
      if (ShizukuHotspot.isRunning()) {
        promise.resolve("started");
        return;
      }
      if (startShizukuWithRoot() && waitForShizukuBinder(2000)) {
        promise.resolve("started");
        return;
      }
      boolean opened = openShizukuApp();
      if (waitForShizukuBinder(800)) {
        promise.resolve("started");
        return;
      }
      promise.resolve(opened ? "launched" : "failed");
    } catch (Throwable e) {
      promise.resolve("failed");
    }
  }

  private void copyAssetToFile(String assetPath, File targetFile) throws Exception {
    InputStream in = null;
    OutputStream out = null;
    try {
      in = reactContext.getAssets().open(assetPath);
      out = new FileOutputStream(targetFile);
      byte[] buffer = new byte[8192];
      int len;
      while ((len = in.read(buffer)) != -1) out.write(buffer, 0, len);
      out.flush();
    } finally {
      if (in != null) {
        try {
          in.close();
        } catch (Exception ignored) {
        }
      }
      if (out != null) {
        try {
          out.close();
        } catch (Exception ignored) {
        }
      }
    }
  }

  /**
   * 已 root 设备通过 su 执行 Shizuku 自带启动程序，普通设备会快速失败
   */
  private boolean startShizukuWithRoot() {
    try {
      PackageInfo info = reactContext.getPackageManager().getPackageInfo(ShizukuHotspot.PACKAGE_NAME, 0);
      String nativeLibraryDir = info.applicationInfo.nativeLibraryDir;
      String sourceDir = info.applicationInfo.sourceDir;
      if (nativeLibraryDir == null || sourceDir == null) return false;
      File starter = new File(nativeLibraryDir, "libshizuku.so");
      if (!starter.exists()) return false;
      String command = shellQuote(starter.getAbsolutePath()) + " --apk=" + shellQuote(sourceDir);
      Process process = new ProcessBuilder("su", "-c", command).redirectErrorStream(true).start();
      long deadline = SystemClock.elapsedRealtime() + 2000;
      while (true) {
        try {
          return process.exitValue() == 0;
        } catch (IllegalThreadStateException e) {
          if (SystemClock.elapsedRealtime() >= deadline) {
            try {
              process.destroy();
            } catch (Exception ignored) {
            }
            return false;
          }
          try {
            Thread.sleep(50);
          } catch (InterruptedException ie) {
            Thread.currentThread().interrupt();
            try {
              process.destroy();
            } catch (Exception ignored) {
            }
            return false;
          }
        }
      }
    } catch (Throwable e) {
      return false;
    }
  }

  private boolean openShizukuApp() {
    try {
      Intent intent = reactContext.getPackageManager().getLaunchIntentForPackage(ShizukuHotspot.PACKAGE_NAME);
      if (intent == null) return false;
      intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
      reactContext.startActivity(intent);
      return true;
    } catch (Throwable e) {
      return false;
    }
  }

  private boolean waitForShizukuBinder(long timeoutMs) {
    long deadline = SystemClock.elapsedRealtime() + timeoutMs;
    while (true) {
      if (ShizukuHotspot.isRunning()) return true;
      if (SystemClock.elapsedRealtime() >= deadline) return false;
      try {
        Thread.sleep(100);
      } catch (InterruptedException e) {
        Thread.currentThread().interrupt();
        return ShizukuHotspot.isRunning();
      }
    }
  }

  private String getShizukuStatusInternal() {
    // Shizuku 依赖最低 API 24
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.N) return "shizuku_not_supported";
    try {
      return ShizukuHotspot.getStatus(reactContext);
    } catch (Throwable e) {
      return "shizuku_not_running";
    }
  }

  private boolean startSettingsActivity(Intent intent) {
    try {
      intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
      if (intent.resolveActivity(reactContext.getPackageManager()) == null) return false;
      reactContext.startActivity(intent);
      return true;
    } catch (Exception e) {
      return false;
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
   * TextToSpeech 初始化是异步的，未就绪时先暂存文本，初始化完成后再播报
   */
  @ReactMethod
  public void speak(final String text, final Promise promise) {
    mainHandler.post(new Runnable() {
      @Override
      public void run() {
        handleSpeak(text, promise);
      }
    });
  }

  private void handleSpeak(String text, Promise promise) {
    try {
      String content = text == null ? null : text.trim();
      if (content == null || content.isEmpty()) {
        promise.resolve(false);
        return;
      }
      if (ttsReady && tts != null) {
        promise.resolve(speakNow(content));
        return;
      }
      if (ttsInitializing) {
        // 初始化期间连续切歌时只保留最新的播报内容
        if (pendingTtsPromise != null && pendingTtsPromise != promise) pendingTtsPromise.resolve(false);
        pendingTtsText = content;
        pendingTtsPromise = promise;
        return;
      }
      if (SystemClock.elapsedRealtime() < ttsRetryAfter) {
        promise.resolve(false);
        return;
      }
      if (pendingTtsPromise != null && pendingTtsPromise != promise) pendingTtsPromise.resolve(false);
      pendingTtsText = content;
      pendingTtsPromise = promise;
      initTts();
    } catch (Exception e) {
      promise.resolve(false);
    }
  }

  private boolean speakNow(String text) {
    if (!ttsReady || tts == null) return false;
    try {
      applyTtsLanguage(text);
      int result = tts.speak(text, TextToSpeech.QUEUE_FLUSH, null, "lx_car_tts");
      return result == TextToSpeech.SUCCESS;
    } catch (Exception e) {
      return false;
    }
  }

  private void applyTtsLanguage(String text) {
    if (tts == null) return;
    Locale locale = chooseTtsLocale(text);
    if (setTtsLanguage(locale)) return;
    if (!Locale.SIMPLIFIED_CHINESE.equals(locale) && setTtsLanguage(Locale.SIMPLIFIED_CHINESE)) return;
    Locale defaultLocale = Locale.getDefault();
    if (!defaultLocale.equals(locale) && !defaultLocale.equals(Locale.SIMPLIFIED_CHINESE)) {
      setTtsLanguage(defaultLocale);
    }
  }

  private boolean setTtsLanguage(Locale locale) {
    if (tts == null || locale == null) return false;
    try {
      int result = tts.setLanguage(locale);
      return result != TextToSpeech.LANG_MISSING_DATA && result != TextToSpeech.LANG_NOT_SUPPORTED;
    } catch (Exception e) {
      return false;
    }
  }

  private Locale chooseTtsLocale(String text) {
    Locale defaultLocale = Locale.getDefault();
    if (!"zh".equals(defaultLocale.getLanguage()) && containsChinese(text)) return Locale.SIMPLIFIED_CHINESE;
    return defaultLocale;
  }

  private boolean containsChinese(String text) {
    for (int i = 0; i < text.length(); i++) {
      char c = text.charAt(i);
      if (c >= 0x4E00 && c <= 0x9FFF) return true;
    }
    return false;
  }

  private void releaseTts() {
    TextToSpeech oldTts = tts;
    tts = null;
    ttsReady = false;
    if (oldTts != null) {
      try {
        oldTts.shutdown();
      } catch (Exception ignored) {
      }
    }
  }

  private void resolvePendingTts(boolean success) {
    pendingTtsText = null;
    Promise promise = pendingTtsPromise;
    pendingTtsPromise = null;
    if (promise != null) promise.resolve(success);
  }

  private WifiManager getWifiManager() {
    return (WifiManager) reactContext.getApplicationContext().getSystemService(Context.WIFI_SERVICE);
  }

  private boolean isHotspotEnabled() {
    try {
      WifiManager wifiManager = getWifiManager();
      if (wifiManager != null) {
        Method isWifiApEnabled = WifiManager.class.getMethod("isWifiApEnabled");
        Object result = isWifiApEnabled.invoke(wifiManager);
        if (result instanceof Boolean) return (Boolean) result;
      }
    } catch (Exception ignored) {
    }
    try {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
        Object tetheringManager = reactContext.getSystemService(Context.TETHERING_SERVICE);
        if (tetheringManager != null) {
          Method getTetheredIfaces = tetheringManager.getClass().getMethod("getTetheredIfaces");
          Object result = getTetheredIfaces.invoke(tetheringManager);
          if (result instanceof List && !((List<?>) result).isEmpty()) return true;
        }
      }
    } catch (Exception ignored) {
    }
    return false;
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

  private String enableHotspot() {
    // 方案一：反射调用旧版隐藏接口 WifiManager#setWifiApEnabled（Android 9 及以下 / 部分定制 ROM 可用）
    WifiManager wifiManager = getWifiManager();
    if (wifiManager != null) {
      try {
        WifiConfiguration config = getHotspotConfig(wifiManager);
        Method setWifiApEnabled = WifiManager.class.getMethod("setWifiApEnabled", WifiConfiguration.class, boolean.class);
        Object result = setWifiApEnabled.invoke(wifiManager, config, true);
        if (!(result instanceof Boolean) || (Boolean) result) return "enabled";
      } catch (Exception ignored) {
      }
    }
    // 方案二：通过 Shizuku 以 ADB shell 权限执行 cmd wifi start-softap
    String shizukuResult = enableHotspotWithShizuku();
    if ("enabled".equals(shizukuResult)) return "enabled";
    boolean shizukuBlocked = shizukuResult.startsWith("shizuku_") && !"shizuku_not_supported".equals(shizukuResult);
    // 方案三：Android 11+ 公开接口 TetheringManager（系统要求系统签名权限或「修改系统设置」特殊权限）
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
      String result = startTetheringManager();
      if ("enabled".equals(result)) return "enabled";
      if ("permission".equals(result) && !canWriteSystemSettings()) return "need_permission";
      if (shizukuBlocked) return shizukuResult;
      return "manual";
    }
    // 方案四：Android 10 及以下反射调用 ConnectivityManager#startTethering（一般需系统签名权限）
    if ("enabled".equals(startTethering())) return "enabled";
    if (shizukuBlocked) return shizukuResult;
    return "manual";
  }

  /**
   * 通过 Shizuku 执行 cmd wifi start-softap 开启热点，热点名称与密码沿用系统已保存的热点配置
   * 返回 enabled / failed / shizuku_* 状态
   */
  private String enableHotspotWithShizuku() {
    String status = getShizukuStatusInternal();
    if (!"authorized".equals(status)) return status;
    WifiManager wifiManager = getWifiManager();
    WifiConfiguration config = wifiManager != null ? getHotspotConfig(wifiManager) : null;
    String ssid = normalizeHotspotConfigValue(config != null ? config.SSID : null);
    if (ssid == null || ssid.isEmpty()) ssid = "LX-Music-Car";
    String password = normalizeHotspotConfigValue(config != null ? config.preSharedKey : null);
    boolean hasPassword = password != null && !password.isEmpty() && !"*".equals(password);
    List<String> commands = new ArrayList<>();
    if (hasPassword) {
      // Android 12+：start-softap <ssid> <security> <passphrase>
      commands.add("cmd wifi start-softap " + shellQuote(ssid) + " wpa2 " + shellQuote(password));
      // Android 11 及部分定制系统：start-softap <ssid> <passphrase>
      commands.add("cmd wifi start-softap " + shellQuote(ssid) + " " + shellQuote(password));
    } else {
      commands.add("cmd wifi start-softap " + shellQuote(ssid) + " open " + shellQuote(""));
      commands.add("cmd wifi start-softap " + shellQuote(ssid) + " " + shellQuote(""));
    }
    for (String command : commands) {
      ShizukuHotspot.CommandResult result = ShizukuHotspot.runCommand(command);
      if (isShizukuCommandSucceeded(result)) {
        waitForHotspotEnabled(3000);
        return "enabled";
      }
      if (waitForHotspotEnabled(500)) return "enabled";
    }
    return isHotspotEnabled() ? "enabled" : "failed";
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
    // 通过 Shizuku 执行 cmd wifi stop-softap
    if (disableHotspotWithShizuku()) return true;
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
      try {
        Object tetheringManager = reactContext.getSystemService(Context.TETHERING_SERVICE);
        if (tetheringManager != null) {
          Method stopTethering = tetheringManager.getClass().getMethod("stopTethering", int.class);
          stopTethering.invoke(tetheringManager, getTetheringWifiType());
          return true;
        }
      } catch (Exception ignored) {
      }
    }
    return stopTethering();
  }

  private boolean disableHotspotWithShizuku() {
    if (!"authorized".equals(getShizukuStatusInternal())) return false;
    ShizukuHotspot.runCommand("cmd wifi stop-softap");
    long deadline = SystemClock.elapsedRealtime() + 2000;
    while (true) {
      if (!isHotspotEnabled()) return true;
      if (SystemClock.elapsedRealtime() >= deadline) return false;
      try {
        Thread.sleep(150);
      } catch (InterruptedException e) {
        Thread.currentThread().interrupt();
        return !isHotspotEnabled();
      }
    }
  }

  private boolean waitForHotspotEnabled(long timeoutMs) {
    long deadline = SystemClock.elapsedRealtime() + timeoutMs;
    while (true) {
      if (isHotspotEnabled()) return true;
      if (SystemClock.elapsedRealtime() >= deadline) return false;
      try {
        Thread.sleep(150);
      } catch (InterruptedException e) {
        Thread.currentThread().interrupt();
        return isHotspotEnabled();
      }
    }
  }

  private boolean isShizukuCommandSucceeded(ShizukuHotspot.CommandResult result) {
    if (result == null || result.exitCode != 0) return false;
    String output = result.output == null ? "" : result.output.toLowerCase(Locale.US);
    return !output.contains("false") &&
      !output.contains("unknown") &&
      !output.contains("exception") &&
      !output.contains("permission") &&
      !output.contains("denied") &&
      !output.contains("not allowed") &&
      !output.contains("usage") &&
      !output.contains("failed") &&
      !output.contains("error") &&
      !output.contains("not found") &&
      !output.contains("can't find") &&
      !output.contains("cannot");
  }

  private static String normalizeHotspotConfigValue(String value) {
    if (value == null) return null;
    String result = value.trim();
    if (result.length() >= 2 && result.startsWith("\"") && result.endsWith("\"")) {
      result = result.substring(1, result.length() - 1);
    }
    return result;
  }

  private static String shellQuote(String value) {
    if (value == null) return "''";
    return "'" + value.replace("'", "'\\''") + "'";
  }

  private int getTetheringWifiType() {
    try {
      Field field = ConnectivityManager.class.getField("TETHERING_WIFI");
      return field.getInt(null);
    } catch (Exception e) {
      return 0;
    }
  }

  /**
   * Android 11+ 通过 TetheringManager#startTethering 开启热点并等待系统回调结果
   * 返回 enabled / permission / failed / unsupported
   */
  private String startTetheringManager() {
    try {
      final Object tetheringManager = reactContext.getSystemService(Context.TETHERING_SERVICE);
      if (tetheringManager == null) return "unsupported";
      Class<?> callbackClass = Class.forName("android.net.TetheringManager$StartTetheringCallback");
      final CountDownLatch latch = new CountDownLatch(1);
      final boolean[] started = { false };
      Object callback = Proxy.newProxyInstance(callbackClass.getClassLoader(), new Class<?>[] { callbackClass }, new InvocationHandler() {
        @Override
        public Object invoke(Object proxy, Method method, Object[] args) {
          String name = method.getName();
          if ("onTetheringStarted".equals(name)) {
            started[0] = true;
            latch.countDown();
          } else if ("onTetheringFailed".equals(name)) {
            latch.countDown();
          }
          return null;
        }
      });
      Method startTethering = null;
      for (Method method : tetheringManager.getClass().getMethods()) {
        Class<?>[] types = method.getParameterTypes();
        if ("startTethering".equals(method.getName()) && types.length == 3 && types[0] == int.class) {
          startTethering = method;
          break;
        }
      }
      if (startTethering == null) return "unsupported";
      Executor executor = new Executor() {
        @Override
        public void execute(Runnable command) {
          new Thread(command).start();
        }
      };
      startTethering.invoke(tetheringManager, getTetheringWifiType(), executor, callback);
      if (latch.await(2000, TimeUnit.MILLISECONDS)) {
        return started[0] ? "enabled" : "failed";
      }
      // 部分系统回调较慢，超时后按已发起开启处理
      return "enabled";
    } catch (Exception e) {
      return isPermissionException(e) ? "permission" : "unsupported";
    }
  }

  /**
   * Android 10 及以下反射调用 ConnectivityManager#startTethering
   */
  private String startTethering() {
    try {
      ConnectivityManager connectivityManager = (ConnectivityManager) reactContext.getSystemService(Context.CONNECTIVITY_SERVICE);
      if (connectivityManager == null) return "unsupported";
      Class<?> callbackClass = Class.forName("android.net.ConnectivityManager$OnStartTetheringCallback");
      Object callback = Proxy.newProxyInstance(callbackClass.getClassLoader(), new Class<?>[] { callbackClass }, new InvocationHandler() {
        @Override
        public Object invoke(Object proxy, Method method, Object[] args) {
          return null;
        }
      });
      Method startTethering = ConnectivityManager.class.getMethod("startTethering", int.class, boolean.class, callbackClass, Handler.class);
      startTethering.invoke(connectivityManager, getTetheringWifiType(), false, callback, new Handler(Looper.getMainLooper()));
      return "enabled";
    } catch (Exception e) {
      return isPermissionException(e) ? "permission" : "unsupported";
    }
  }

  private boolean canWriteSystemSettings() {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M) return true;
    try {
      return Settings.System.canWrite(reactContext);
    } catch (Exception e) {
      return false;
    }
  }

  private static boolean isPermissionException(Throwable e) {
    Throwable cause = e;
    int depth = 0;
    while (cause != null && depth < 5) {
      if (cause instanceof SecurityException) return true;
      cause = cause.getCause();
      depth++;
    }
    return false;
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

      if (action == null || action.isEmpty()) {
        if ("/".equals(path) || "/index.html".equals(path) || "/remote".equals(path) || "/remote/".equals(path) || "/remote.html".equals(path)) {
          String localIp = null;
          try {
            localIp = findLocalIpv4Address();
          } catch (Exception ignored) {
          }
          if (localIp != null && !localIp.isEmpty()) {
            String location = "http://" + localIp + ":8767/remote";
            String header = "HTTP/1.1 302 Found\r\n" +
              "Location: " + location + "\r\n" +
              "Content-Length: 0\r\n" +
              "Cache-Control: no-store\r\n" +
              "Connection: close\r\n\r\n";
            OutputStream out = socket.getOutputStream();
            out.write(header.getBytes("UTF-8"));
            out.flush();
            return;
          }
        }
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
    emitCommand(reactContext, command);
  }

  /**
   * 向 JS 层发送播放控制指令，供局域网遥控与车机方向盘/媒体按键共用
   */
  public static void emitCommand(ReactContext reactContext, String command) {
    if (reactContext == null) return;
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
    if (ttsReady || ttsInitializing) return;
    ttsInitializing = true;
    final int generation = ++ttsGeneration;
    mainHandler.removeCallbacks(ttsInitTimeoutRunnable);
    mainHandler.postDelayed(ttsInitTimeoutRunnable, TTS_INIT_TIMEOUT);
    try {
      tts = new TextToSpeech(reactContext.getApplicationContext(), new TextToSpeech.OnInitListener() {
        @Override
        public void onInit(int status) {
          if (generation != ttsGeneration) return;
          mainHandler.removeCallbacks(ttsInitTimeoutRunnable);
          ttsInitializing = false;
          if (status != TextToSpeech.SUCCESS || tts == null) {
            ttsRetryAfter = SystemClock.elapsedRealtime() + TTS_RETRY_INTERVAL;
            releaseTts();
            resolvePendingTts(false);
            return;
          }
          ttsReady = true;
          try {
            // 使用导航语音用途，播报时系统会自动压低音乐音量，避免被音乐盖住
            tts.setAudioAttributes(new AudioAttributes.Builder()
                .setUsage(AudioAttributes.USAGE_ASSISTANCE_NAVIGATION_GUIDANCE)
                .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                .build());
          } catch (Exception ignored) {
          }
          String text = pendingTtsText;
          pendingTtsText = null;
          Promise promise = pendingTtsPromise;
          pendingTtsPromise = null;
          if (text != null) {
            boolean success = speakNow(text);
            if (promise != null) promise.resolve(success);
          } else if (promise != null) {
            promise.resolve(true);
          }
        }
      });
    } catch (Exception e) {
      mainHandler.removeCallbacks(ttsInitTimeoutRunnable);
      ttsInitializing = false;
      ttsRetryAfter = SystemClock.elapsedRealtime() + TTS_RETRY_INTERVAL;
      releaseTts();
      resolvePendingTts(false);
    }
  }

  private boolean isA2dpConnected() {
    BluetoothManager bluetoothManager = null;
    BluetoothAdapter adapter = null;
    try {
      bluetoothManager = (BluetoothManager) reactContext.getSystemService(Context.BLUETOOTH_SERVICE);
      if (bluetoothManager != null) adapter = bluetoothManager.getAdapter();
    } catch (Exception ignored) {
    }
    boolean adapterEnabled = false;
    try {
      adapterEnabled = adapter != null && adapter.isEnabled();
    } catch (Exception ignored) {
    }
    if (adapterEnabled) {
      // 逐个 Profile 独立捕获异常，避免某个隐藏 Profile 不支持时中断后续判定
      for (int profile : CAR_BLUETOOTH_PROFILES) {
        try {
          if (adapter.getProfileConnectionState(profile) == BluetoothProfile.STATE_CONNECTED) return true;
        } catch (Exception ignored) {
        }
      }
      // 部分车机的蓝牙协议栈不响应隐藏 Profile 编号，退化为遍历各 Profile 的已连接设备
      if (bluetoothManager != null) {
        for (int profile : CAR_BLUETOOTH_PROFILES) {
          try {
            List<BluetoothDevice> devices = bluetoothManager.getConnectedDevices(profile);
            if (devices != null && !devices.isEmpty()) return true;
          } catch (Exception ignored) {
          }
        }
      }
      if (hasAclConnectedBondedDevice(adapter)) return true;
    }
    return a2dpConnectedFromBroadcast || a2dpSinkPlaying || aclConnectedFromBroadcast;
  }

  /**
   * 查询已配对设备中是否存在 ACL 已连接的设备（隐藏接口，部分车机可通过该方式拿到连接状态）
   */
  private boolean hasAclConnectedBondedDevice(BluetoothAdapter adapter) {
    if (adapter == null) return false;
    try {
      Set<BluetoothDevice> bondedDevices = adapter.getBondedDevices();
      if (bondedDevices == null || bondedDevices.isEmpty()) return false;
      Method isConnectedMethod = null;
      try {
        isConnectedMethod = BluetoothDevice.class.getMethod("isConnected");
      } catch (Exception ignored) {
      }
      if (isConnectedMethod == null) return false;
      for (BluetoothDevice device : bondedDevices) {
        if (device == null) continue;
        try {
          Object result = isConnectedMethod.invoke(device);
          if (Boolean.TRUE.equals(result)) return true;
        } catch (Exception ignored) {
        }
      }
    } catch (Exception ignored) {
    }
    return false;
  }

  private int countBondedBluetoothDevices() {
    try {
      BluetoothManager bluetoothManager = (BluetoothManager) reactContext.getSystemService(Context.BLUETOOTH_SERVICE);
      if (bluetoothManager == null) return 0;
      BluetoothAdapter adapter = bluetoothManager.getAdapter();
      if (adapter == null) return 0;
      Set<BluetoothDevice> bondedDevices = adapter.getBondedDevices();
      return bondedDevices == null ? 0 : bondedDevices.size();
    } catch (Exception e) {
      return 0;
    }
  }

  private boolean isBluetoothAdapterEnabled() {
    try {
      BluetoothManager bluetoothManager = (BluetoothManager) reactContext.getSystemService(Context.BLUETOOTH_SERVICE);
      if (bluetoothManager == null) return false;
      BluetoothAdapter adapter = bluetoothManager.getAdapter();
      return adapter != null && adapter.isEnabled();
    } catch (Exception e) {
      return false;
    }
  }

  private String describeConnectedBluetoothProfiles() {
    StringBuilder result = new StringBuilder();
    String[] profileNames = { "A2DP", "A2DP_SINK", "AVRCP_CTRL", "HEADSET_CLIENT", "HEADSET" };
    try {
      BluetoothManager bluetoothManager = (BluetoothManager) reactContext.getSystemService(Context.BLUETOOTH_SERVICE);
      if (bluetoothManager == null) return "";
      BluetoothAdapter adapter = bluetoothManager.getAdapter();
      if (adapter == null || !adapter.isEnabled()) return "";
      for (int i = 0; i < CAR_BLUETOOTH_PROFILES.length && i < profileNames.length; i++) {
        int profile = CAR_BLUETOOTH_PROFILES[i];
        boolean connected = false;
        try {
          connected = adapter.getProfileConnectionState(profile) == BluetoothProfile.STATE_CONNECTED;
        } catch (Exception ignored) {
        }
        if (!connected) {
          try {
            List<BluetoothDevice> devices = bluetoothManager.getConnectedDevices(profile);
            connected = devices != null && !devices.isEmpty();
          } catch (Exception ignored) {
          }
        }
        if (connected) {
          if (result.length() > 0) result.append(',');
          result.append(profileNames[i]);
        }
      }
      if (aclConnectedFromBroadcast || hasAclConnectedBondedDevice(adapter)) {
        if (result.length() > 0) result.append(',');
        result.append("ACL");
      }
    } catch (Exception ignored) {
    }
    return result.toString();
  }

  private boolean safeIsMusicActive() {
    try {
      AudioManager audioManager = (AudioManager) reactContext.getSystemService(Context.AUDIO_SERVICE);
      return audioManager != null && audioManager.isMusicActive();
    } catch (Exception e) {
      return false;
    }
  }

  private int countActiveMediaPlaybacks() {
    try {
      if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return 0;
      AudioManager audioManager = (AudioManager) reactContext.getSystemService(Context.AUDIO_SERVICE);
      if (audioManager == null) return 0;
      List<AudioPlaybackConfiguration> configs = audioManager.getActivePlaybackConfigurations();
      if (configs == null) return 0;
      int activeMediaCount = 0;
      for (AudioPlaybackConfiguration config : configs) {
        if (config == null) continue;
        AudioAttributes attrs = config.getAudioAttributes();
        if (attrs == null || attrs.getUsage() != AudioAttributes.USAGE_MEDIA) continue;
        activeMediaCount++;
      }
      return activeMediaCount;
    } catch (Exception e) {
      return 0;
    }
  }

  /**
   * 判断手机侧（或其它媒体应用）是否正在播放音乐。
   * - 车机 A2DP Sink 收到播放状态广播且正在播放时直接视为播放中；
   * - Android 8+ 通过系统活跃播放器列表统计媒体播放器数量，ownPlaying 时排除本播放器自身；
   * - Android 5~7 无活跃播放器列表接口，退化为 isMusicActive()（仅在自身未播放时可用）。
   */
  private boolean isOtherMusicPlaying(boolean ownPlaying) {
    if (a2dpSinkPlaying) return true;
    AudioManager audioManager = (AudioManager) reactContext.getSystemService(Context.AUDIO_SERVICE);
    if (audioManager == null) return false;
    try {
      boolean musicActive = audioManager.isMusicActive();
      // 手机未在播放时，暂停中的播放器配置可能仍留在活跃列表中，避免误判导致车机音乐不必要地暂停
      if (!ownPlaying && !musicActive) return false;
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
        int activeMediaCount = countActiveMediaPlaybacks();
        if (ownPlaying) return activeMediaCount > 1;
        // 部分车机蓝牙音频不进入活跃播放器列表，但 isMusicActive() 为真，仍视为有外部媒体在播放
        return activeMediaCount > 0 || musicActive;
      }
      return !ownPlaying && musicActive;
    } catch (Exception e) {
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
          String action = intent.getAction();
          if (BluetoothDevice.ACTION_ACL_CONNECTED.equals(action)) {
            aclConnectedFromBroadcast = true;
            notifyPhoneMusicChanged();
            return;
          }
          if (BluetoothDevice.ACTION_ACL_DISCONNECTED.equals(action)) {
            aclConnectedFromBroadcast = false;
            notifyPhoneMusicChanged();
            return;
          }
          if (ACTION_A2DP_SINK_PLAYING_STATE_CHANGED.equals(action)) {
            int state = intent.getIntExtra(BluetoothProfile.EXTRA_STATE, BluetoothProfile.STATE_DISCONNECTED);
            a2dpSinkPlaying = state == A2DP_SINK_STATE_PLAYING;
            if (a2dpSinkPlaying) a2dpConnectedFromBroadcast = true;
            notifyPhoneMusicChanged();
            return;
          }
          int state = intent.getIntExtra(BluetoothProfile.EXTRA_STATE, BluetoothProfile.STATE_DISCONNECTED);
          if (state == BluetoothProfile.STATE_CONNECTED) {
            a2dpConnectedFromBroadcast = true;
            emitA2dpState(true, state);
            notifyPhoneMusicChanged();
          } else if (state == BluetoothProfile.STATE_DISCONNECTED) {
            a2dpConnectedFromBroadcast = false;
            a2dpSinkPlaying = false;
            emitA2dpState(false, state);
            notifyPhoneMusicChanged();
          }
        }
      };
      IntentFilter filter = new IntentFilter();
      filter.addAction(BluetoothA2dp.ACTION_CONNECTION_STATE_CHANGED);
      filter.addAction(ACTION_A2DP_SINK_CONNECTION_STATE_CHANGED);
      filter.addAction(ACTION_A2DP_SINK_PLAYING_STATE_CHANGED);
      filter.addAction(BluetoothDevice.ACTION_ACL_CONNECTED);
      filter.addAction(BluetoothDevice.ACTION_ACL_DISCONNECTED);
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
