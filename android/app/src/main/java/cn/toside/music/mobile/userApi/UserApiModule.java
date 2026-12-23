package cn.toside.music.mobile.userApi;

import android.os.Bundle;
import android.os.Handler;
import android.os.Message;
import android.util.Log;
import com.facebook.react.bridge.Arguments;
import com.facebook.react.bridge.ReactApplicationContext;
import com.facebook.react.bridge.ReactContextBaseJavaModule;
import com.facebook.react.bridge.ReactMethod;
import com.facebook.react.bridge.ReadableMap;
import java.lang.Thread;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.Map;

public class UserApiModule extends ReactContextBaseJavaModule {
  // 同一时间可以加载多个音源脚本实例（用于并发匹配全部音源），每个实例对应一个独立的 JS 线程
  private final Map<String, JavaScriptThread> javaScriptThreads = new HashMap<>();
  private final ReactApplicationContext reactContext;
  private UtilsEvent utilsEvent;

  private int listenerCount = 0;

  UserApiModule(ReactApplicationContext reactContext) {
    super(reactContext);
    this.utilsEvent = null;
    this.reactContext = reactContext;
  }

  @Override
  public String getName() {
    return "UserApiModule";
  }

  @ReactMethod
  public void addListener(String eventName) {
    if (listenerCount == 0) {
      // Set up any upstream listeners or background tasks as necessary
    }

    listenerCount += 1;
  }

  @ReactMethod
  public void removeListeners(Integer count) {
    listenerCount -= count;
    if (listenerCount == 0) {
      // Remove upstream listeners, stop unnecessary background tasks
    }
  }

  private static String normalizeInstanceId(String instanceId) {
    if (instanceId == null || instanceId.isEmpty()) return "main";
    return instanceId;
  }

  private void loadScriptForInstance(String instanceId, ReadableMap data) {
    String targetId = normalizeInstanceId(instanceId);
    if (this.utilsEvent == null) this.utilsEvent = new UtilsEvent(this.reactContext);
    destroyThread(targetId);
    Bundle info = Arguments.toBundle(data);
    JavaScriptThread javaScriptThread = new JavaScriptThread(this.reactContext, info);
    javaScriptThread.prepareHandler(new JsHandler(this.reactContext.getMainLooper(), this.utilsEvent, targetId));
    javaScriptThread.getHandler().sendEmptyMessage(HandlerWhat.INIT);
    javaScriptThread.setUncaughtExceptionHandler((thread, ex) -> {
      Handler jsHandler = javaScriptThread.getHandler();
      if (jsHandler == null) return;
      Message message = jsHandler.obtainMessage();
      message.what = HandlerWhat.LOG;
      message.obj = new Object[]{"error", "Uncaught exception in JavaScriptThread: " + ex.getMessage()};
      jsHandler.sendMessage(message);
      Log.e("JavaScriptThread", "Uncaught exception in JavaScriptThread: " + ex.getMessage());
    });
    this.javaScriptThreads.put(targetId, javaScriptThread);
    Log.d("UserApi", "Module Thread id: " + Thread.currentThread().getId() + ", instance: " + targetId);
  }

  @ReactMethod
  public void loadScript(ReadableMap data) {
    loadScriptForInstance("main", data);
  }

  @ReactMethod
  public void loadInstanceScript(String instanceId, ReadableMap data) {
    loadScriptForInstance(instanceId, data);
  }

  private boolean sendActionToInstance(String instanceId, String action, String info) {
    JavaScriptThread javaScriptThread = this.javaScriptThreads.get(normalizeInstanceId(instanceId));
    if (javaScriptThread == null) return false;
    Handler jsHandler = javaScriptThread.getHandler();
    if (jsHandler == null) return false;
    Message message = jsHandler.obtainMessage();
    message.what = HandlerWhat.ACTION;
    message.obj = new Object[]{action, info};
    jsHandler.sendMessage(message);
    return true;
  }

  @ReactMethod
  public boolean sendAction(String action, String info) {
    return sendActionToInstance("main", action, info);
  }

  @ReactMethod
  public boolean sendInstanceAction(String instanceId, String action, String info) {
    return sendActionToInstance(instanceId, action, info);
  }

  private void destroyThread(String instanceId) {
    JavaScriptThread javaScriptThread = this.javaScriptThreads.remove(normalizeInstanceId(instanceId));
    if (javaScriptThread == null) return;
    Handler jsHandler = javaScriptThread.getHandler();
    if (jsHandler != null) jsHandler.sendEmptyMessage(HandlerWhat.DESTROY);
    javaScriptThread.stopThread();
  }

  @ReactMethod
  public void destroy() {
    destroyThread("main");
  }

  @ReactMethod
  public void destroyInstance(String instanceId) {
    destroyThread(instanceId);
  }

  @Override
  public void invalidate() {
    for (String instanceId : new ArrayList<>(this.javaScriptThreads.keySet())) {
      destroyThread(instanceId);
    }
    super.invalidate();
  }
}
