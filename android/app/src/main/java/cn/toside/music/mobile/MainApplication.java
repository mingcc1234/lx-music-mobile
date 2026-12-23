package cn.toside.music.mobile;

import android.content.Context;

import androidx.media3.common.audio.AudioProcessor;
import androidx.media3.common.util.UnstableApi;

import com.facebook.react.PackageList;
import com.facebook.react.flipper.ReactNativeFlipper;
import com.reactnativenavigation.NavigationApplication;
import com.facebook.react.ReactNativeHost;
import com.facebook.react.ReactPackage;
import com.facebook.react.defaults.DefaultNewArchitectureEntryPoint;
import com.reactnativenavigation.react.NavigationReactNativeHost;
import java.util.List;

import cn.toside.music.mobile.audio.AudioEffectsPackage;
import cn.toside.music.mobile.audio.AudioEffectsProcessor;
import cn.toside.music.mobile.cache.CachePackage;
import cn.toside.music.mobile.car.CarPackage;
import cn.toside.music.mobile.crypto.CryptoPackage;
import cn.toside.music.mobile.tv.TvPackage;
import cn.toside.music.mobile.lyric.LyricPackage;
import cn.toside.music.mobile.userApi.UserApiPackage;
import cn.toside.music.mobile.utils.UtilsPackage;

import com.guichaguri.trackplayer.service.MusicManager;

public class MainApplication extends NavigationApplication {

  private final ReactNativeHost mReactNativeHost =
      new NavigationReactNativeHost(this) {
        @Override
        public boolean getUseDeveloperSupport() {
          return BuildConfig.DEBUG;
        }

        @Override
        protected List<ReactPackage> getPackages() {
          @SuppressWarnings("UnnecessaryLocalVariable")
          List<ReactPackage> packages = new PackageList(this).getPackages();
          // Packages that cannot be autolinked yet can be added manually here, for example:
          // packages.add(new MyReactNativePackage());
          packages.add(new AudioEffectsPackage());
          packages.add(new CachePackage());
          packages.add(new CarPackage());
          packages.add(new TvPackage());
          packages.add(new LyricPackage());
          packages.add(new UtilsPackage());
          packages.add(new CryptoPackage());
          packages.add(new UserApiPackage());
          return packages;
        }

        @Override
        protected String getJSMainModuleName() {
          return "index";
        }

        @Override
        protected boolean isNewArchEnabled() {
          return BuildConfig.IS_NEW_ARCHITECTURE_ENABLED;
        }

        @Override
        protected Boolean isHermesEnabled() {
          return BuildConfig.IS_HERMES_ENABLED;
        }
      };

  @Override
  public ReactNativeHost getReactNativeHost() {
    return mReactNativeHost;
  }

  @UnstableApi
  @Override
  public void onCreate() {
    super.onCreate();

    MusicManager.audioProcessorFactory = new MusicManager.AudioProcessorFactory() {
      @Override
      public AudioProcessor[] createAudioProcessors(Context context) {
        return new AudioProcessor[] { new AudioEffectsProcessor() };
      }

      @Override
      public boolean shouldDisableOffload(Context context) {
        return AudioEffectsProcessor.hasActiveEffect();
      }
    };

    if (BuildConfig.IS_NEW_ARCHITECTURE_ENABLED) {
      // If you opted-in for the New Architecture, we load the native entry point for this app.
      DefaultNewArchitectureEntryPoint.load();
    }
    ReactNativeFlipper.initializeFlipper(this, getReactNativeHost().getReactInstanceManager());
  }
}
