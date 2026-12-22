import { memo } from 'react'

import { View } from 'react-native'
import { createStyle } from '@/utils/tools'
import { useSettingValue } from '@/store/setting/hook'
import { useI18n } from '@/lang'
import { updateSetting } from '@/core/common'

import CheckBoxItem from '../../components/CheckBoxItem'

export default memo(() => {
  const t = useI18n()
  const volumeFade = useSettingValue('player.volumeFade')
  const setVolumeFade = (volumeFade: boolean) => {
    updateSetting({ 'player.volumeFade': volumeFade })
  }

  return (
    <View style={styles.content}>
      <CheckBoxItem check={volumeFade} label={t('setting_play_volume_fade')} onChange={setVolumeFade} />
    </View>
  )
})

const styles = createStyle({
  content: {
    marginTop: 5,
  },
})
