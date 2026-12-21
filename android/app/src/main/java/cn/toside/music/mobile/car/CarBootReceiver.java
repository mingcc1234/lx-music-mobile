package cn.toside.music.mobile.car;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;

/**
 * 车机开机自启：用户在车机模式设置中开启「开机自动启动」后，开机广播拉起应用
 */
public class CarBootReceiver extends BroadcastReceiver {
  @Override
  public void onReceive(Context context, Intent intent) {
    if (context == null || intent == null) return;
    String action = intent.getAction();
    if (!Intent.ACTION_BOOT_COMPLETED.equals(action) && !"android.intent.action.QUICKBOOT_POWERON".equals(action)) {
      return;
    }
    try {
      SharedPreferences prefs = context.getSharedPreferences("car_prefs", Context.MODE_PRIVATE);
      if (!prefs.getBoolean("autoStart", false)) return;
      Intent launchIntent = context.getPackageManager().getLaunchIntentForPackage(context.getPackageName());
      if (launchIntent == null) return;
      launchIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_RESET_TASK_IF_NEEDED);
      context.startActivity(launchIntent);
    } catch (Exception ignored) {
      // 某些系统限制后台启动 Activity，忽略即可，下次手动启动仍生效
    }
  }
}
