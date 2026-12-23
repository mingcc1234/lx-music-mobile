import { memo } from 'react'

import { View } from 'react-native'
import { createStyle } from '@/utils/tools'
import { useSettingValue } from '@/store/setting/hook'
import { useI18n } from '@/lang'
import { updateSetting } from '@/core/common'

import CheckBoxItem from '../../components/CheckBoxItem'

export default memo(() => {
  const t = useI18n()
  const surroundSound = useSettingValue('player.surroundSound')
  const setSurroundSound = (surroundSound: boolean) => {
    updateSetting({ 'player.surroundSound': surroundSound })
  }

  return (
    <View style={styles.content}>
      <CheckBoxItem check={surroundSound} label={t('setting_play_surround_sound')} onChange={setSurroundSound} />
    </View>
  )
})

const styles = createStyle({
  content: {
    marginTop: 5,
  },
})
