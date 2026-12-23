package cn.toside.music.mobile;

import android.content.Intent;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.view.KeyEvent;

import com.facebook.react.ReactApplication;
import com.facebook.react.ReactNativeHost;
import com.facebook.react.bridge.ReactContext;
import com.reactnativenavigation.NavigationActivity;

import cn.toside.music.mobile.car.CarModule;
import cn.toside.music.mobile.tv.TvModule;

public class MainActivity extends NavigationActivity {

  private static final long HEADSET_HOOK_CLICK_DELAY = 400;

  private final Handler mediaKeyHandler = new Handler(Looper.getMainLooper());
  private int headsetHookClickCount = 0;
  private final Runnable headsetHookClickRunnable = new Runnable() {
    @Override
    public void run() {
      int count = headsetHookClickCount;
      headsetHookClickCount = 0;
      if (count == 1) {
        emitMediaCommand("toggle");
      } else if (count == 2) {
        emitMediaCommand("next");
      } else if (count >= 3) {
        emitMediaCommand("prev");
      }
    }
  };

  @Override
  protected void onCreate(Bundle savedInstanceState) {
    super.onCreate(savedInstanceState);
    handleMediaButtonIntent(getIntent());
  }

  @Override
  public void onNewIntent(Intent intent) {
    super.onNewIntent(intent);
    handleMediaButtonIntent(intent);
  }

  @Override
  public boolean dispatchKeyEvent(KeyEvent event) {
    if (TvModule.handleRemoteKeyEvent(this, event)) return true;
    if (handleMediaKeyEvent(event)) return true;
    return super.dispatchKeyEvent(event);
  }

  @Override
  protected void onDestroy() {
    mediaKeyHandler.removeCallbacks(headsetHookClickRunnable);
    super.onDestroy();
  }

  /**
   * 部分车机方向盘按键不会经过 MediaSession，而是直接以 KeyEvent 发给前台 Activity，
   * 这里统一拦截并转发给 JS 播放器处理。
   */
  private boolean handleMediaKeyEvent(KeyEvent event) {
    if (event == null) return false;
    int keyCode = event.getKeyCode();
    int action = event.getAction();

    if (keyCode == KeyEvent.KEYCODE_HEADSETHOOK) {
      if (action == KeyEvent.ACTION_DOWN && event.getRepeatCount() == 0) {
        headsetHookClickCount++;
        mediaKeyHandler.removeCallbacks(headsetHookClickRunnable);
        if (headsetHookClickCount >= 3) {
          mediaKeyHandler.post(headsetHookClickRunnable);
        } else {
          mediaKeyHandler.postDelayed(headsetHookClickRunnable, HEADSET_HOOK_CLICK_DELAY);
        }
      }
      return true;
    }

    String command = mediaKeyToCommand(keyCode);
    if (command == null) return false;
    if (action == KeyEvent.ACTION_DOWN && event.getRepeatCount() == 0) {
      emitMediaCommand(command);
    }
    return true;
  }

  private void handleMediaButtonIntent(Intent intent) {
    if (intent == null || !Intent.ACTION_MEDIA_BUTTON.equals(intent.getAction())) return;
    KeyEvent event = intent.getParcelableExtra(Intent.EXTRA_KEY_EVENT);
    if (event == null || event.getAction() != KeyEvent.ACTION_DOWN || event.getRepeatCount() != 0) return;
    int keyCode = event.getKeyCode();
    if (keyCode == KeyEvent.KEYCODE_HEADSETHOOK) {
      emitMediaCommand("toggle");
      return;
    }
    String command = mediaKeyToCommand(keyCode);
    if (command != null) emitMediaCommand(command);
  }

  private static String mediaKeyToCommand(int keyCode) {
    switch (keyCode) {
      case KeyEvent.KEYCODE_MEDIA_PLAY:
        return "play";
      case KeyEvent.KEYCODE_MEDIA_PAUSE:
        return "pause";
      case KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE:
        return "toggle";
      case KeyEvent.KEYCODE_MEDIA_STOP:
        return "pause";
      case KeyEvent.KEYCODE_MEDIA_NEXT:
        return "next";
      case KeyEvent.KEYCODE_MEDIA_PREVIOUS:
        return "prev";
      case KeyEvent.KEYCODE_MEDIA_FAST_FORWARD:
        return "forward";
      case KeyEvent.KEYCODE_MEDIA_REWIND:
        return "rewind";
      default:
        return null;
    }
  }

  private void emitMediaCommand(String command) {
    try {
      ReactNativeHost host = ((ReactApplication) getApplication()).getReactNativeHost();
      ReactContext reactContext = host.getReactInstanceManager().getCurrentReactContext();
      CarModule.emitCommand(reactContext, command);
    } catch (Exception ignored) {
    }
  }
}
