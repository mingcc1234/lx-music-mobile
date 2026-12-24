package cn.toside.music.mobile.car;

import android.content.Context;
import android.content.pm.PackageManager;
import android.os.SystemClock;

import com.facebook.react.bridge.Promise;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.lang.reflect.Method;

import rikka.shizuku.Shizuku;

/**
 * 通过 Shizuku 以 ADB shell 身份执行命令控制 WiFi 热点。
 * Shizuku 依赖最低 API 24，调用前需由业务层判断系统版本。
 */
final class ShizukuHotspot {
  static final String PACKAGE_NAME = "moe.shizuku.privileged.api";
  private static final int PERMISSION_REQUEST_CODE = 32470;

  private static Promise pendingPermissionPromise = null;
  // Shizuku 13 将 newProcess 设为私有，通过反射调用以 ADB shell 身份执行命令
  private static Method newProcessMethod = null;
  private static final Shizuku.OnRequestPermissionResultListener PERMISSION_LISTENER = new Shizuku.OnRequestPermissionResultListener() {
    @Override
    public void onRequestPermissionResult(int requestCode, int grantResult) {
      if (requestCode != PERMISSION_REQUEST_CODE) return;
      try {
        Shizuku.removeRequestPermissionResultListener(this);
      } catch (Throwable ignored) {
      }
      Promise promise = pendingPermissionPromise;
      pendingPermissionPromise = null;
      if (promise != null) promise.resolve(grantResult == PackageManager.PERMISSION_GRANTED);
    }
  };

  static final class CommandResult {
    final int exitCode;
    final String output;

    CommandResult(int exitCode, String output) {
      this.exitCode = exitCode;
      this.output = output == null ? "" : output;
    }
  }

  private ShizukuHotspot() {}

  /**
   * 返回状态：authorized / shizuku_need_permission / shizuku_not_installed / shizuku_not_running
   */
  static String getStatus(Context context) {
    if (!isInstalled(context)) return "shizuku_not_installed";
    try {
      if (!Shizuku.pingBinder()) return "shizuku_not_running";
      if (Shizuku.isPreV11()) return "authorized";
      if (Shizuku.checkSelfPermission() == PackageManager.PERMISSION_GRANTED) return "authorized";
      return "shizuku_need_permission";
    } catch (Throwable e) {
      return "shizuku_not_running";
    }
  }

  static boolean isAuthorized(Context context) {
    return "authorized".equals(getStatus(context));
  }

  static boolean isRunning() {
    try {
      return Shizuku.pingBinder();
    } catch (Throwable e) {
      return false;
    }
  }

  static boolean isInstalled(Context context) {
    try {
      context.getPackageManager().getPackageInfo(PACKAGE_NAME, 0);
      return true;
    } catch (Throwable e) {
      return false;
    }
  }

  static void requestPermission(final Promise promise) {
    try {
      if (!Shizuku.pingBinder()) {
        promise.resolve(false);
        return;
      }
      if (Shizuku.isPreV11() || Shizuku.checkSelfPermission() == PackageManager.PERMISSION_GRANTED) {
        promise.resolve(true);
        return;
      }
      if (pendingPermissionPromise != null) {
        try {
          pendingPermissionPromise.resolve(false);
        } catch (Throwable ignored) {
        }
      }
      pendingPermissionPromise = promise;
      Shizuku.addRequestPermissionResultListener(PERMISSION_LISTENER);
      Shizuku.requestPermission(PERMISSION_REQUEST_CODE);
    } catch (Throwable e) {
      promise.resolve(false);
    }
  }

  static CommandResult runCommand(String command) {
    Process process = null;
    final ByteArrayOutputStream buffer = new ByteArrayOutputStream();
    int exitCode = -1;
    try {
      process = createShizukuProcess(new String[] { "sh", "-c", command }, null, null);
      final InputStream stdout = process.getInputStream();
      final InputStream stderr = process.getErrorStream();
      Thread reader = new Thread(new Runnable() {
        @Override
        public void run() {
          try {
            copyStream(stdout, buffer);
            copyStream(stderr, buffer);
          } catch (Throwable ignored) {
          }
        }
      });
      reader.setDaemon(true);
      reader.start();
      long deadline = SystemClock.elapsedRealtime() + 8000;
      while (true) {
        try {
          exitCode = process.exitValue();
          break;
        } catch (IllegalThreadStateException e) {
          if (SystemClock.elapsedRealtime() >= deadline) {
            try {
              process.destroy();
            } catch (Throwable ignored) {
            }
            exitCode = -1;
            break;
          }
          try {
            Thread.sleep(50);
          } catch (InterruptedException e2) {
            Thread.currentThread().interrupt();
            exitCode = -1;
            break;
          }
        }
      }
      try {
        reader.join(500);
      } catch (InterruptedException ignored) {
      }
      return new CommandResult(exitCode, new String(buffer.toByteArray(), "UTF-8"));
    } catch (Throwable e) {
      return new CommandResult(-1, e.toString());
    } finally {
      if (process != null) {
        try {
          process.destroy();
        } catch (Throwable ignored) {
        }
      }
    }
  }

  private static Process createShizukuProcess(String[] cmd, String[] env, String dir) throws Exception {
    Method method = newProcessMethod;
    if (method == null) {
      method = Shizuku.class.getDeclaredMethod("newProcess", String[].class, String[].class, String.class);
      method.setAccessible(true);
      newProcessMethod = method;
    }
    return (Process) method.invoke(null, cmd, env, dir);
  }

  private static void copyStream(InputStream in, OutputStream out) throws Exception {
    if (in == null) return;
    byte[] buf = new byte[1024];
    int len;
    while ((len = in.read(buf)) != -1) out.write(buf, 0, len);
  }
}
