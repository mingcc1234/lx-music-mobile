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
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.content.res.Configuration;
import android.media.AudioAttributes;
import android.media.AudioManager;
import android.media.AudioPlaybackConfiguration;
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
import java.util.Enumeration;
import java.util.HashSet;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;

public class CarModule extends ReactContextBaseJavaModule {
  private static final String CAR_PREFS = "car_prefs";
  private static final String KEY_AUTO_START = "autoStart";
  private static final String KEY_HOTSPOT_OWNED = "hotspotOwned";
  private static final String KEY_PENDING_BOOT_LAUNCH = "pendingBootLaunch";
  private static final String EVENT_A2DP_STATE_CHANGED = "carA2dpStateChanged";
  private static final String EVENT_REMOTE_COMMAND = "carRemoteCommand";
  private static final String EVENT_APK_RECEIVED = "carApkReceived";
  // 车机作为蓝牙音频接收端（A2DP Sink）时的连接与播放状态广播
  private static final int PROFILE_A2DP_SINK = 11;
  private static final String ACTION_A2DP_SINK_CONNECTION_STATE_CHANGED = "android.bluetooth.a2dp-sink.profile.action.CONNECTION_STATE_CHANGED";
  private static final String ACTION_A2DP_SINK_PLAYING_STATE_CHANGED = "android.bluetooth.a2dp-sink.profile.action.PLAYING_STATE_CHANGED";
  private static final int A2DP_SINK_STATE_PLAYING = 10;

  private final ReactApplicationContext reactContext;

  private int listenerCount = 0;
  private BroadcastReceiver a2dpReceiver = null;
  private boolean a2dpSinkPlaying = false;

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
   * 手机端主动推送安装包到车机
   */
  @ReactMethod
  public void uploadApkToCar(final String host, final int port, final Promise promise) {
    new Thread(new Runnable() {
      @Override
      public void run() {
        HttpURLConnection connection = null;
        try {
          File apkFile = new File(reactContext.getApplicationInfo().sourceDir);
          if (!apkFile.exists()) {
            promise.reject("CAR_APK_UPLOAD_ERROR", "APK not found");
            return;
          }
          URL url = new URL("http://" + host + ":" + port + "/upload-apk");
          connection = (HttpURLConnection) url.openConnection();
          connection.setRequestMethod("POST");
          connection.setConnectTimeout(6000);
          connection.setReadTimeout(120000);
          connection.setDoOutput(true);
          connection.setFixedLengthStreamingMode(apkFile.length());
          connection.setRequestProperty("Content-Type", "application/vnd.android.package-archive");
          connection.setRequestProperty("X-Lx-Version", getAppVersionName());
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
          if (code >= 200 && code < 300) promise.resolve(true);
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
   * 获取蓝牙连接状态以及手机侧（或其它媒体应用）是否正在播放音乐。
   * ownPlaying 表示本播放器当前是否正在播放，用于在统计活跃媒体播放器时排除本应用自身。
   */
  @ReactMethod
  public void getBluetoothMusicState(boolean ownPlaying, Promise promise) {
    try {
      boolean connected = isA2dpConnected();
      WritableMap state = Arguments.createMap();
      state.putBoolean("connected", connected);
      state.putBoolean("phonePlaying", connected && isOtherMusicPlaying(ownPlaying));
      promise.resolve(state);
    } catch (Exception e) {
      promise.reject("CAR_BT_MUSIC_STATE_ERROR", e);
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
      if (adapter.getProfileConnectionState(BluetoothProfile.A2DP) == BluetoothProfile.STATE_CONNECTED) return true;
      // 车机通常作为 A2DP Sink 接收手机音频，需要同时检查 Sink 连接状态
      return adapter.getProfileConnectionState(PROFILE_A2DP_SINK) == BluetoothProfile.STATE_CONNECTED;
    } catch (Exception e) {
      // Android 12+ 未授予蓝牙权限或设备蓝牙异常时，视为未连接
      return false;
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
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
        List<AudioPlaybackConfiguration> configs = audioManager.getActivePlaybackConfigurations();
        int activeMediaCount = 0;
        for (AudioPlaybackConfiguration config : configs) {
          AudioAttributes attrs = config.getAudioAttributes();
          if (attrs == null || attrs.getUsage() != AudioAttributes.USAGE_MEDIA) continue;
          activeMediaCount++;
        }
        return ownPlaying ? activeMediaCount > 1 : activeMediaCount > 0;
      }
      return !ownPlaying && audioManager.isMusicActive();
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
          if (ACTION_A2DP_SINK_PLAYING_STATE_CHANGED.equals(action)) {
            int state = intent.getIntExtra(BluetoothProfile.EXTRA_STATE, BluetoothProfile.STATE_DISCONNECTED);
            a2dpSinkPlaying = state == A2DP_SINK_STATE_PLAYING;
            return;
          }
          int state = intent.getIntExtra(BluetoothProfile.EXTRA_STATE, BluetoothProfile.STATE_DISCONNECTED);
          boolean connected = state == BluetoothProfile.STATE_CONNECTED;
          if (!connected) a2dpSinkPlaying = false;
          emitA2dpState(connected, state);
        }
      };
      IntentFilter filter = new IntentFilter();
      filter.addAction(BluetoothA2dp.ACTION_CONNECTION_STATE_CHANGED);
      filter.addAction(ACTION_A2DP_SINK_CONNECTION_STATE_CHANGED);
      filter.addAction(ACTION_A2DP_SINK_PLAYING_STATE_CHANGED);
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
