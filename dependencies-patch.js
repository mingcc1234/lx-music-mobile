// 修补依赖源码以使构建的依赖恢复正常工作

const fs = require('node:fs')
const path = require('node:path')

const rootPath = path.join(__dirname, './')

const trackPlayerMusicManager = path.join(rootPath, 'node_modules/react-native-track-player/android/src/main/java/com/guichaguri/trackplayer/service/MusicManager.java')

const patchs = [
  [
    trackPlayerMusicManager,
    `public class MusicManager {

    private final MusicService service;`,
    `public class MusicManager {

    public interface AudioProcessorFactory {
        androidx.media3.common.audio.AudioProcessor[] createAudioProcessors(Context context);
        boolean shouldDisableOffload(Context context);
    }

    public static volatile AudioProcessorFactory audioProcessorFactory = null;

    private final MusicService service;`,
  ],
  [
    trackPlayerMusicManager,
    `        DefaultRenderersFactory renderersFactory = new DefaultRenderersFactory(service);

        ExoPlayer player = new ExoPlayer.Builder(service, renderersFactory)`,
    `        final AudioProcessorFactory processorFactory = audioProcessorFactory;
        DefaultRenderersFactory renderersFactory = new DefaultRenderersFactory(service);
        if (processorFactory != null) {
            renderersFactory = new DefaultRenderersFactory(service) {
                @Override
                protected androidx.media3.exoplayer.audio.AudioSink buildAudioSink(Context context, boolean enableFloatOutput, boolean enableAudioTrackPlaybackParams) {
                    androidx.media3.common.audio.AudioProcessor[] processors = processorFactory.createAudioProcessors(context);
                    androidx.media3.exoplayer.audio.DefaultAudioSink.Builder builder = new androidx.media3.exoplayer.audio.DefaultAudioSink.Builder(context)
                            .setEnableFloatOutput(enableFloatOutput)
                            .setEnableAudioTrackPlaybackParams(enableAudioTrackPlaybackParams);
                    if (processors != null && processors.length > 0) {
                        builder.setAudioProcessors(processors);
                    }
                    return builder.build();
                }
            };
            if (processorFactory.shouldDisableOffload(service)) {
                shouldEnableAudioOffload = false;
            }
        }

        ExoPlayer player = new ExoPlayer.Builder(service, renderersFactory)`,
  ],
]

;(async() => {
  for (const [filePath, fromStr, toStr] of patchs) {
    try {
      const file = (await fs.promises.readFile(filePath)).toString()
      if (file.includes(toStr)) {
        console.log(`Patched ${filePath.replace(rootPath, '')}`)
        continue
      }
      if (!file.includes(fromStr)) {
        console.error(`Patch ${filePath.replace(rootPath, '')} failed: source not found`)
        continue
      }
      console.log(`Patching ${filePath.replace(rootPath, '')}`)
      await fs.promises.writeFile(filePath, file.replace(fromStr, toStr))
    } catch (err) {
      console.error(`Patch ${filePath.replace(rootPath, '')} failed: ${err.message}`)
    }
  }
  console.log('\nDependencies patch finished.\n')
})()
