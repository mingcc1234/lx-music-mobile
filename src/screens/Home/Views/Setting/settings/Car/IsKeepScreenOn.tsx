import { memo } from 'react'

import { View } from 'react-native'
import { createStyle } from '@/utils/tools'
import { useSettingValue } from '@/store/setting/hook'
import { useI18n } from '@/lang'
import { updateSetting } from '@/core/common'

import CheckBoxItem from '../../components/CheckBoxItem'

export default memo(() => {
  const t = useI18n()
  const keepScreenOn = useSettingValue('car.keepScreenOn')
  const setKeepScreenOn = (keepScreenOn: boolean) => {
    updateSetting({ 'car.keepScreenOn': keepScreenOn })
  }

  return (
    <View style={styles.content}>
      <CheckBoxItem check={keepScreenOn} label={t('setting_car_keep_screen_on')} onChange={setKeepScreenOn} />
    </View>
  )
})

const styles = createStyle({
  content: {
    marginTop: 5,
  },
})
