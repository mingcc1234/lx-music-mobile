import { setAudioEffects } from '@/utils/nativeModules/audioEffects'
import settingState from '@/store/setting/state'
import { updateSetting } from '@/core/common'
import { toast } from '@/utils/tools'

const EFFECT_KEYS: Array<keyof LX.AppSetting> = [
  'player.bassBoost',
  'player.surroundSound',
  'player.vocalClarity',
]

export default () => {
  const apply = () => {
    setAudioEffects(
      settingState.setting['player.bassBoost'],
      settingState.setting['player.surroundSound'],
      settingState.setting['player.vocalClarity'],
    )
  }

  const handleConfigUpdated: typeof global.state_event.configUpdated = (keys) => {
    if (!keys.some(key => EFFECT_KEYS.includes(key))) return
    apply()
    const hasEffect = settingState.setting['player.bassBoost'] ||
      settingState.setting['player.surroundSound'] ||
      settingState.setting['player.vocalClarity']
    if (hasEffect && settingState.setting['player.isEnableAudioOffload']) {
      updateSetting({ 'player.isEnableAudioOffload': false })
      toast(global.i18n.t('setting_play_audio_effects_offload_tip'), 'long')
    }
  }

  apply()
  global.state_event.on('configUpdated', handleConfigUpdated)
}
