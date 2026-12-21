package cn.toside.music.mobile.car;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;

/**
 * 车机开机自启：用户在车机模式设置中开启「开机自动启动」后，开机广播拉起应用，
 * 并标记本次启动为开机启动，供 JS 层自动打开播放详情页并续播
 */
public class CarBootReceiver extends BroadcastReceiver {
  private static final String CAR_PREFS = "car_prefs";
  private static final String KEY_AUTO_START = "autoStart";
  private static final String KEY_PENDING_BOOT_LAUNCH = "pendingBootLaunch";

  @Override
  public void onReceive(Context context, Intent intent) {
    if (context == null || intent == null) return;
    String action = intent.getAction();
    if (!Intent.ACTION_BOOT_COMPLETED.equals(action) && !"android.intent.action.QUICKBOOT_POWERON".equals(action)) {
      return;
    }
    SharedPreferences prefs = null;
    try {
      prefs = context.getSharedPreferences(CAR_PREFS, Context.MODE_PRIVATE);
      if (!prefs.getBoolean(KEY_AUTO_START, false)) return;
      Intent launchIntent = context.getPackageManager().getLaunchIntentForPackage(context.getPackageName());
      if (launchIntent == null) return;
      launchIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_RESET_TASK_IF_NEEDED);
      prefs.edit().putBoolean(KEY_PENDING_BOOT_LAUNCH, true).commit();
      context.startActivity(launchIntent);
    } catch (Exception ignored) {
      // 某些系统限制后台启动 Activity，忽略即可，下次手动启动仍生效
      if (prefs != null) {
        try {
          prefs.edit().putBoolean(KEY_PENDING_BOOT_LAUNCH, false).commit();
        } catch (Exception ignored2) {
        }
      }
    }
  }
}
