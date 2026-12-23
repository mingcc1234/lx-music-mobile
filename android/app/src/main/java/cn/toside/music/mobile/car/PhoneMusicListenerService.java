package cn.toside.music.mobile.car;

import android.app.Notification;
import android.os.Build;
import android.os.Bundle;
import android.service.notification.NotificationListenerService;
import android.service.notification.StatusBarNotification;

/**
 * 监听系统通知，用于在车机上获取手机蓝牙音乐/其它媒体应用的通知标题信息，
 * 作为媒体会话元数据的兜底来源；同时在通知变化时通知 CarModule 刷新手机音乐状态。
 */
public class PhoneMusicListenerService extends NotificationListenerService {
  private static volatile PhoneMusicListenerService instance;
  // Android 5.x 没有 getActiveNotifications，退化为缓存最近一条媒体通知的元数据
  private volatile MediaMeta cachedMeta = null;

  public static class MediaMeta {
    public String title = "";
    public String artist = "";
    public String album = "";
    public long duration = 0;
    public String packageName = "";
    public long postTime = 0;
  }

  public static PhoneMusicListenerService getInstance() {
    return instance;
  }

  @Override
  public void onListenerConnected() {
    super.onListenerConnected();
    instance = this;
    CarModule.notifyPhoneMusicChanged();
  }

  @Override
  public void onListenerDisconnected() {
    super.onListenerDisconnected();
    if (instance == this) instance = null;
    CarModule.notifyPhoneMusicChanged();
  }

  @Override
  public void onNotificationPosted(StatusBarNotification sbn) {
    if (sbn == null) return;
    try {
      String ownPackage = getPackageName();
      if (sbn.getPackageName() != null && !ownPackage.equals(sbn.getPackageName())) {
        MediaMeta meta = extractMeta(sbn);
        if (meta != null) {
          MediaMeta cached = cachedMeta;
          if (cached == null || !meta.title.equals(cached.title) || !meta.artist.equals(cached.artist)) {
            cachedMeta = meta;
          } else {
            meta.postTime = sbn.getPostTime();
            cachedMeta = meta;
          }
        }
      }
    } catch (Exception ignored) {
    }
    CarModule.notifyPhoneMusicChanged();
  }

  @Override
  public void onNotificationRemoved(StatusBarNotification sbn) {
    if (sbn == null) return;
    try {
      MediaMeta cached = cachedMeta;
      if (cached != null && sbn.getPackageName() != null && sbn.getPackageName().equals(cached.packageName)) {
        MediaMeta removed = extractMeta(sbn);
        if (removed != null && removed.title.equals(cached.title) && removed.artist.equals(cached.artist)) {
          cachedMeta = null;
        }
      }
    } catch (Exception ignored) {
    }
    CarModule.notifyPhoneMusicChanged();
  }

  /**
   * 读取当前最新的媒体通知元数据（优先手机蓝牙相关应用的通知）
   */
  public static MediaMeta readLatestMediaMeta(String ownPackage) {
    PhoneMusicListenerService service = instance;
    if (service == null) return null;
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
      try {
        StatusBarNotification[] activeNotifications = service.getActiveNotifications();
        if (activeNotifications != null) {
          MediaMeta bestBluetooth = null;
          MediaMeta bestOther = null;
          for (StatusBarNotification sbn : activeNotifications) {
            if (sbn == null || sbn.getPackageName() == null) continue;
            if (ownPackage.equals(sbn.getPackageName())) continue;
            MediaMeta meta = extractMeta(sbn);
            if (meta == null) continue;
            if (CarModule.isBluetoothPackage(sbn.getPackageName())) {
              if (bestBluetooth == null || meta.postTime >= bestBluetooth.postTime) bestBluetooth = meta;
            } else if (bestOther == null || meta.postTime >= bestOther.postTime) {
              bestOther = meta;
            }
          }
          if (bestBluetooth != null) return bestBluetooth;
          if (bestOther != null) return bestOther;
        }
      } catch (Exception ignored) {
      }
    }
    return service.cachedMeta;
  }

  private static MediaMeta extractMeta(StatusBarNotification sbn) {
    try {
      Notification notification = sbn.getNotification();
      if (notification == null) return null;
      Bundle extras = notification.extras;
      if (extras == null) return null;
      boolean bluetoothPackage = CarModule.isBluetoothPackage(sbn.getPackageName());
      boolean mediaLike = notification.category != null && Notification.CATEGORY_TRANSPORT.equals(notification.category);
      if (!mediaLike) mediaLike = bluetoothPackage;
      if (!mediaLike) {
        mediaLike = extras.containsKey("android.media.metadata.TITLE") ||
          extras.containsKey("android.media.metadata.ARTIST");
      }
      if (!mediaLike) return null;

      CharSequence title = firstCharSequence(extras,
        "android.media.metadata.TITLE",
        Notification.EXTRA_TITLE,
        Notification.EXTRA_TITLE_BIG);
      if (title == null || title.toString().trim().isEmpty()) return null;
      CharSequence artist = firstCharSequence(extras,
        "android.media.metadata.ARTIST",
        Notification.EXTRA_TEXT,
        Notification.EXTRA_SUB_TEXT,
        Notification.EXTRA_BIG_TEXT);
      CharSequence album = firstCharSequence(extras,
        "android.media.metadata.ALBUM",
        Notification.EXTRA_INFO_TEXT);

      MediaMeta meta = new MediaMeta();
      meta.title = title.toString().trim();
      meta.artist = artist == null ? "" : artist.toString().trim();
      meta.album = album == null ? "" : album.toString().trim();
      meta.packageName = sbn.getPackageName() == null ? "" : sbn.getPackageName();
      meta.postTime = sbn.getPostTime();
      try {
        Object duration = extras.get("android.media.metadata.DURATION");
        if (duration instanceof Number) meta.duration = ((Number) duration).longValue();
      } catch (Exception ignored) {
      }
      return meta;
    } catch (Exception e) {
      return null;
    }
  }

  private static CharSequence firstCharSequence(Bundle extras, String... keys) {
    for (String key : keys) {
      try {
        Object value = extras.get(key);
        if (value instanceof CharSequence) {
          String text = value.toString().trim();
          if (!text.isEmpty()) return text;
        }
      } catch (Exception ignored) {
      }
    }
    return null;
  }
}
