import { NativeModules } from 'react-native'

interface AudioEffectsNativeModule {
  setAudioEffects: (bassBoost: boolean, surroundSound: boolean, vocalClarity: boolean) => void
}

const AudioEffectsModule = NativeModules.AudioEffectsModule as AudioEffectsNativeModule | undefined

export const setAudioEffects = (bassBoost: boolean, surroundSound: boolean, vocalClarity: boolean) => {
  if (typeof AudioEffectsModule?.setAudioEffects != 'function') return
  try {
    AudioEffectsModule.setAudioEffects(bassBoost, surroundSound, vocalClarity)
  } catch {}
}
