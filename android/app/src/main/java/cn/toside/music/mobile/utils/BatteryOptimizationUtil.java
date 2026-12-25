package cn.toside.music.mobile.utils;

import android.annotation.SuppressLint;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.pm.ResolveInfo;
import android.net.Uri;
import android.os.Build;
import android.os.PowerManager;
import android.provider.Settings;
import android.util.Log;

import java.util.List;

public class BatteryOptimizationUtil {

  public static boolean isIgnoringBatteryOptimization(Context context, String packageName) {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
      PowerManager pm = (PowerManager) context.getSystemService(Context.POWER_SERVICE);
      if (pm != null) {
        return pm.isIgnoringBatteryOptimizations(packageName);
      }
      return false;
    }
    return true; // Android 6.0 以下不需要
  }

  /**
   * 请求忽略电池优化
   * @return true: 已忽略或成功打开系统页面；false: 系统不支持或调用失败
   */
  public static boolean requestIgnoreBatteryOptimization(Context context, String packageName) {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M) {
      return true;
    }

    PowerManager pm = (PowerManager) context.getSystemService(Context.POWER_SERVICE);
    if (pm != null && pm.isIgnoringBatteryOptimizations(packageName)) {
      return true;
    }

    // 优先直接请求本应用加入电池优化白名单
    @SuppressLint("BatteryLife")
    Intent intent = new Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS);
    intent.setData(Uri.parse("package:" + packageName));
    intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
    if (startSettingsActivity(context, intent)) return true;

    // 部分系统/容器不支持直接请求，退化为打开电池优化列表或应用详情页让用户手动设置
    Intent listIntent = new Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS);
    listIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
    if (startSettingsActivity(context, listIntent)) return true;

    Intent detailIntent = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS);
    detailIntent.setData(Uri.parse("package:" + packageName));
    detailIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
    return startSettingsActivity(context, detailIntent);
  }

  private static boolean startSettingsActivity(Context context, Intent intent) {
    try {
      PackageManager pmgr = context.getPackageManager();
      List<ResolveInfo> resolveInfos = pmgr.queryIntentActivities(intent, PackageManager.MATCH_DEFAULT_ONLY);
      if (resolveInfos.isEmpty()) {
        Log.w("BatteryOptimizationUtil", "No Activity found to handle intent: " + intent.getAction());
        return false;
      }
      context.startActivity(intent);
      return true;
    } catch (Exception e) {
      Log.e("BatteryOptimizationUtil", "Failed to start settings intent: " + intent.getAction(), e);
      return false;
    }
  }
}
