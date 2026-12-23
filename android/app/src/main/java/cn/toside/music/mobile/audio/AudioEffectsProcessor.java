package cn.toside.music.mobile.audio;

import androidx.media3.common.C;
import androidx.media3.common.audio.AudioProcessor;
import androidx.media3.common.audio.BaseAudioProcessor;
import androidx.media3.common.util.UnstableApi;

import java.nio.ByteBuffer;
import java.util.Arrays;

/**
 * 音效处理器：虚拟低音/低音增强、声场校正/座舱环绕、人声清晰度增强。
 * 通过 Media3 AudioProcessor 接入 ExoPlayer 音频处理链路，基于 PCM 浮点采样实时处理。
 */
@UnstableApi
public class AudioEffectsProcessor extends BaseAudioProcessor {

  private static volatile boolean bassBoostEnabled = false;
  private static volatile boolean surroundSoundEnabled = false;
  private static volatile boolean vocalClarityEnabled = false;

  // 虚拟低音/低音增强参数
  private static final float BASS_CUTOFF_HZ = 120f;
  private static final float BASS_HARMONIC_CUTOFF_HZ = 160f;
  private static final float BASS_DRIVE = 3.2f;
  private static final float BASS_BOOST_GAIN = 0.5f;
  private static final float BASS_HARMONIC_GAIN = 0.32f;

  // 人声清晰度增强参数（提升人声主要频段）
  private static final float VOCAL_LOW_CENTER_HZ = 1700f;
  private static final float VOCAL_LOW_GAIN_DB = 2.0f;
  private static final float VOCAL_HIGH_CENTER_HZ = 3400f;
  private static final float VOCAL_HIGH_GAIN_DB = 3.0f;

  // 声场校正/座舱环绕参数
  private static final float SURROUND_SIDE_WIDEN = 1.35f;
  private static final float SURROUND_DELAY_SECONDS = 0.011f;
  private static final float SURROUND_HIGHPASS_HZ = 320f;
  private static final float SURROUND_AMBIENCE_GAIN = 0.22f;

  private static final float LIMIT_THRESHOLD = 0.92f;

  private int sampleRate = 44100;
  private int channelCount = 2;
  private int encoding = C.ENCODING_PCM_16BIT;

  private final Biquad[] vocalPeakLow = {new Biquad(), new Biquad()};
  private final Biquad[] vocalPeakHigh = {new Biquad(), new Biquad()};
  private final Biquad[] bassLowpass = {new Biquad(), new Biquad()};
  private final Biquad[] bassHighpass = {new Biquad(), new Biquad()};
  private final Biquad[] surroundHighpass = {new Biquad(), new Biquad()};

  private float[] delayLeft = new float[1];
  private float[] delayRight = new float[1];
  private int delayIndex = 0;

  private boolean lastBassBoost = false;
  private boolean lastSurroundSound = false;
  private boolean lastVocalClarity = false;

  public static void setConfig(boolean bassBoost, boolean surroundSound, boolean vocalClarity) {
    bassBoostEnabled = bassBoost;
    surroundSoundEnabled = surroundSound;
    vocalClarityEnabled = vocalClarity;
  }

  public static boolean hasActiveEffect() {
    return bassBoostEnabled || surroundSoundEnabled || vocalClarityEnabled;
  }

  @Override
  protected AudioProcessor.AudioFormat onConfigure(AudioProcessor.AudioFormat inputAudioFormat) throws AudioProcessor.UnhandledAudioFormatException {
    int inputEncoding = inputAudioFormat.encoding;
    if ((inputEncoding != C.ENCODING_PCM_16BIT && inputEncoding != C.ENCODING_PCM_FLOAT)
        || (inputAudioFormat.channelCount != 1 && inputAudioFormat.channelCount != 2)) {
      return AudioProcessor.AudioFormat.NOT_SET;
    }
    sampleRate = inputAudioFormat.sampleRate;
    channelCount = inputAudioFormat.channelCount;
    encoding = inputEncoding;
    updateCoefficients();
    int delaySize = Math.max(1, Math.round(sampleRate * SURROUND_DELAY_SECONDS));
    if (delayLeft.length != delaySize) {
      delayLeft = new float[delaySize];
      delayRight = new float[delaySize];
    }
    resetDspState();
    lastBassBoost = false;
    lastSurroundSound = false;
    lastVocalClarity = false;
    return inputAudioFormat;
  }

  @Override
  protected void onFlush() {
    resetDspState();
    lastBassBoost = false;
    lastSurroundSound = false;
    lastVocalClarity = false;
  }

  @Override
  protected void onReset() {
    resetDspState();
    lastBassBoost = false;
    lastSurroundSound = false;
    lastVocalClarity = false;
  }

  @Override
  public void queueInput(ByteBuffer input) {
    if (!input.hasRemaining()) return;

    int bytesPerSample = encoding == C.ENCODING_PCM_FLOAT ? 4 : 2;
    int frameBytes = bytesPerSample * channelCount;
    int frames = input.remaining() / frameBytes;
    if (frames <= 0) {
      input.position(input.limit());
      return;
    }

    ByteBuffer output = replaceOutputBuffer(frames * frameBytes);

    boolean bassBoost = bassBoostEnabled;
    boolean surround = surroundSoundEnabled && channelCount == 2;
    boolean vocal = vocalClarityEnabled;
    if (bassBoost != lastBassBoost || surround != lastSurroundSound || vocal != lastVocalClarity) {
      resetDspState();
      lastBassBoost = bassBoost;
      lastSurroundSound = surround;
      lastVocalClarity = vocal;
    }

    if (!bassBoost && !surround && !vocal) {
      int inputLimit = input.limit();
      input.limit(input.position() + frames * frameBytes);
      output.put(input);
      input.limit(inputLimit);
      input.position(inputLimit);
      output.flip();
      return;
    }

    boolean stereo = channelCount == 2;
    boolean floatOutput = bytesPerSample == 4;
    int inputBase = input.position();

    for (int frame = 0; frame < frames; frame++) {
      int inPos = inputBase + frame * frameBytes;
      int outPos = frame * frameBytes;

      float left;
      float right;
      if (floatOutput) {
        left = input.getFloat(inPos);
        right = stereo ? input.getFloat(inPos + 4) : left;
      } else {
        left = input.getShort(inPos) * (1.0f / 32768f);
        right = stereo ? input.getShort(inPos + 2) * (1.0f / 32768f) : left;
      }

      if (vocal) {
        left = processVocal(left, 0);
        if (stereo) right = processVocal(right, 1);
      }

      if (surround) {
        float mid = (left + right) * 0.5f;
        float side = (left - right) * 0.5f * SURROUND_SIDE_WIDEN;
        float surroundLeft = mid + side;
        float surroundRight = mid - side;

        float delayedLeft = delayLeft[delayIndex];
        float delayedRight = delayRight[delayIndex];
        delayLeft[delayIndex] = left;
        delayRight[delayIndex] = right;
        delayIndex++;
        if (delayIndex >= delayLeft.length) delayIndex = 0;

        float ambienceLeft = surroundHighpass[0].process(delayedLeft);
        float ambienceRight = surroundHighpass[1].process(delayedRight);
        left = surroundLeft - ambienceRight * SURROUND_AMBIENCE_GAIN;
        right = surroundRight - ambienceLeft * SURROUND_AMBIENCE_GAIN;
      }

      if (bassBoost) {
        left = processBass(left, 0);
        if (stereo) right = processBass(right, 1);
      }

      left = limitSample(left);
      if (stereo) right = limitSample(right);

      if (floatOutput) {
        output.putFloat(outPos, left);
        if (stereo) output.putFloat(outPos + 4, right);
      } else {
        output.putShort(outPos, toPcm16(left));
        if (stereo) output.putShort(outPos + 2, toPcm16(right));
      }
    }

    input.position(input.limit());
    output.position(frames * frameBytes);
    output.flip();
  }

  private float processVocal(float sample, int channel) {
    sample = vocalPeakLow[channel].process(sample);
    return vocalPeakHigh[channel].process(sample);
  }

  private float processBass(float sample, int channel) {
    float low = bassLowpass[channel].process(sample);
    float harmonics = bassHighpass[channel].process(softClip(low * BASS_DRIVE));
    return sample + low * BASS_BOOST_GAIN + harmonics * BASS_HARMONIC_GAIN;
  }

  private void updateCoefficients() {
    float fs = sampleRate;
    for (int ch = 0; ch < 2; ch++) {
      bassLowpass[ch].setLowPass(fs, clampFrequency(BASS_CUTOFF_HZ), 0.7071f);
      bassHighpass[ch].setHighPass(fs, clampFrequency(BASS_HARMONIC_CUTOFF_HZ), 0.7071f);
      vocalPeakLow[ch].setPeaking(fs, clampFrequency(VOCAL_LOW_CENTER_HZ), 0.9f, VOCAL_LOW_GAIN_DB);
      vocalPeakHigh[ch].setPeaking(fs, clampFrequency(VOCAL_HIGH_CENTER_HZ), 1.0f, VOCAL_HIGH_GAIN_DB);
      surroundHighpass[ch].setHighPass(fs, clampFrequency(SURROUND_HIGHPASS_HZ), 0.7071f);
    }
  }

  private float clampFrequency(float frequency) {
    float max = sampleRate * 0.45f;
    return Math.min(frequency, max);
  }

  private void resetDspState() {
    for (int ch = 0; ch < 2; ch++) {
      vocalPeakLow[ch].reset();
      vocalPeakHigh[ch].reset();
      bassLowpass[ch].reset();
      bassHighpass[ch].reset();
      surroundHighpass[ch].reset();
    }
    Arrays.fill(delayLeft, 0f);
    Arrays.fill(delayRight, 0f);
    delayIndex = 0;
  }

  private static float limitSample(float sample) {
    if (sample >= -LIMIT_THRESHOLD && sample <= LIMIT_THRESHOLD) return sample;
    float abs = Math.abs(sample);
    float softened = LIMIT_THRESHOLD + (1f - LIMIT_THRESHOLD) * softClip((abs - LIMIT_THRESHOLD) / (1f - LIMIT_THRESHOLD));
    return sample < 0f ? -softened : softened;
  }

  // 软饱和近似 tanh，用于产生谐波与限幅
  private static float softClip(float x) {
    if (x > 3f) return 1f;
    if (x < -3f) return -1f;
    float x2 = x * x;
    return x * (27f + x2) / (27f + 9f * x2);
  }

  private static short toPcm16(float sample) {
    if (sample > 1f) sample = 1f;
    else if (sample < -1f) sample = -1f;
    int value = Math.round(sample * 32767f);
    if (value > 32767) value = 32767;
    else if (value < -32768) value = -32768;
    return (short) value;
  }

  private static final class Biquad {
    private float b0 = 1f;
    private float b1 = 0f;
    private float b2 = 0f;
    private float a1 = 0f;
    private float a2 = 0f;
    private float z1 = 0f;
    private float z2 = 0f;

    float process(float sample) {
      float output = b0 * sample + z1;
      z1 = b1 * sample - a1 * output + z2;
      z2 = b2 * sample - a2 * output;
      return output;
    }

    void reset() {
      z1 = 0f;
      z2 = 0f;
    }

    void setLowPass(float sampleRate, float frequency, float q) {
      double w0 = 2.0 * Math.PI * frequency / sampleRate;
      double cosW0 = Math.cos(w0);
      double alpha = Math.sin(w0) / (2.0 * q);
      double a0 = 1.0 + alpha;
      b0 = (float) ((1.0 - cosW0) * 0.5 / a0);
      b1 = (float) ((1.0 - cosW0) / a0);
      b2 = b0;
      a1 = (float) (-2.0 * cosW0 / a0);
      a2 = (float) ((1.0 - alpha) / a0);
    }

    void setHighPass(float sampleRate, float frequency, float q) {
      double w0 = 2.0 * Math.PI * frequency / sampleRate;
      double cosW0 = Math.cos(w0);
      double alpha = Math.sin(w0) / (2.0 * q);
      double a0 = 1.0 + alpha;
      b0 = (float) ((1.0 + cosW0) * 0.5 / a0);
      b1 = (float) (-(1.0 + cosW0) / a0);
      b2 = b0;
      a1 = (float) (-2.0 * cosW0 / a0);
      a2 = (float) ((1.0 - alpha) / a0);
    }

    void setPeaking(float sampleRate, float frequency, float q, float gainDb) {
      double a = Math.pow(10.0, gainDb / 40.0);
      double w0 = 2.0 * Math.PI * frequency / sampleRate;
      double cosW0 = Math.cos(w0);
      double alpha = Math.sin(w0) / (2.0 * q);
      double a0 = 1.0 + alpha / a;
      b0 = (float) ((1.0 + alpha * a) / a0);
      b1 = (float) (-2.0 * cosW0 / a0);
      b2 = (float) ((1.0 - alpha * a) / a0);
      a1 = (float) (-2.0 * cosW0 / a0);
      a2 = (float) ((1.0 - alpha / a) / a0);
    }
  }
}
