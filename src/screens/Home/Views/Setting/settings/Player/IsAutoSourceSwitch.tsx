import { memo } from 'react'

import { View } from 'react-native'
import { createStyle } from '@/utils/tools'
import { useSettingValue } from '@/store/setting/hook'
import { useI18n } from '@/lang'
import { updateSetting } from '@/core/common'

import CheckBoxItem from '../../components/CheckBoxItem'

export default memo(() => {
  const t = useI18n()
  const autoSourceSwitch = useSettingValue('player.autoSourceSwitch')
  const setAutoSourceSwitch = (autoSourceSwitch: boolean) => {
    updateSetting({ 'player.autoSourceSwitch': autoSourceSwitch })
  }

  return (
    <View style={styles.content}>
      <CheckBoxItem check={autoSourceSwitch} label={t('setting_play_auto_source_switch')} onChange={setAutoSourceSwitch} />
    </View>
  )
})

const styles = createStyle({
  content: {
    marginTop: 5,
  },
})
