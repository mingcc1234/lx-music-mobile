import { memo } from 'react'

import { View } from 'react-native'
import { createStyle } from '@/utils/tools'
import { useSettingValue } from '@/store/setting/hook'
import { useI18n } from '@/lang'
import { updateSetting } from '@/core/common'

import CheckBoxItem from '../../components/CheckBoxItem'

export default memo(() => {
  const t = useI18n()
  const vocalClarity = useSettingValue('player.vocalClarity')
  const setVocalClarity = (vocalClarity: boolean) => {
    updateSetting({ 'player.vocalClarity': vocalClarity })
  }

  return (
    <View style={styles.content}>
      <CheckBoxItem check={vocalClarity} label={t('setting_play_vocal_clarity')} onChange={setVocalClarity} />
    </View>
  )
})

const styles = createStyle({
  content: {
    marginTop: 5,
  },
})
