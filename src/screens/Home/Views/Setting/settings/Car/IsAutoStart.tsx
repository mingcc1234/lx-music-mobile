import { memo } from 'react'

import { View } from 'react-native'
import { createStyle } from '@/utils/tools'
import { useSettingValue } from '@/store/setting/hook'
import { useI18n } from '@/lang'
import { updateSetting } from '@/core/common'

import CheckBoxItem from '../../components/CheckBoxItem'

export default memo(() => {
  const t = useI18n()
  const autoStart = useSettingValue('car.autoStart')
  const setAutoStart = (autoStart: boolean) => {
    updateSetting({ 'car.autoStart': autoStart })
  }

  return (
    <View style={styles.content}>
      <CheckBoxItem check={autoStart} label={t('setting_car_auto_start')} onChange={setAutoStart} />
    </View>
  )
})

const styles = createStyle({
  content: {
    marginTop: 5,
  },
})
