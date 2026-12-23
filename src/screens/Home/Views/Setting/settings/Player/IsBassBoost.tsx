import { memo } from 'react'

import { View } from 'react-native'
import { createStyle } from '@/utils/tools'
import { useSettingValue } from '@/store/setting/hook'
import { useI18n } from '@/lang'
import { updateSetting } from '@/core/common'

import CheckBoxItem from '../../components/CheckBoxItem'

export default memo(() => {
  const t = useI18n()
  const bassBoost = useSettingValue('player.bassBoost')
  const setBassBoost = (bassBoost: boolean) => {
    updateSetting({ 'player.bassBoost': bassBoost })
  }

  return (
    <View style={styles.content}>
      <CheckBoxItem check={bassBoost} label={t('setting_play_bass_boost')} onChange={setBassBoost} />
    </View>
  )
})

const styles = createStyle({
  content: {
    marginTop: 5,
  },
})
