package cn.toside.music.mobile.audio;

import com.facebook.react.bridge.ReactApplicationContext;
import com.facebook.react.bridge.ReactContextBaseJavaModule;
import com.facebook.react.bridge.ReactMethod;

public class AudioEffectsModule extends ReactContextBaseJavaModule {

  public AudioEffectsModule(ReactApplicationContext reactContext) {
    super(reactContext);
  }

  @Override
  public String getName() {
    return "AudioEffectsModule";
  }

  @ReactMethod
  public void setAudioEffects(boolean bassBoost, boolean surroundSound, boolean vocalClarity) {
    AudioEffectsProcessor.setConfig(bassBoost, surroundSound, vocalClarity);
  }
}
