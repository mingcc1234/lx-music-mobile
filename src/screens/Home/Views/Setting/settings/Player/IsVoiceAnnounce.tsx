import { memo } from 'react'

import { View } from 'react-native'
import { createStyle } from '@/utils/tools'
import { useSettingValue } from '@/store/setting/hook'
import { useI18n } from '@/lang'
import { updateSetting } from '@/core/common'

import CheckBoxItem from '../../components/CheckBoxItem'

export default memo(() => {
  const t = useI18n()
  const voiceAnnounce = useSettingValue('player.voiceAnnounce')
  const setVoiceAnnounce = (voiceAnnounce: boolean) => {
    updateSetting({ 'player.voiceAnnounce': voiceAnnounce })
  }

  return (
    <View style={styles.content}>
      <CheckBoxItem check={voiceAnnounce} label={t('setting_play_voice_announce')} onChange={setVoiceAnnounce} />
    </View>
  )
})

const styles = createStyle({
  content: {
    marginTop: 5,
  },
})
