import { memo } from 'react'

import { View } from 'react-native'
import { createStyle } from '@/utils/tools'
import { useSettingValue } from '@/store/setting/hook'
import { useI18n } from '@/lang'
import { updateSetting } from '@/core/common'

import CheckBoxItem from '../../components/CheckBoxItem'

export default memo(() => {
  const t = useI18n()
  const autoResumeOnBluetooth = useSettingValue('car.autoResumeOnBluetooth')
  const setAutoResumeOnBluetooth = (autoResumeOnBluetooth: boolean) => {
    updateSetting({ 'car.autoResumeOnBluetooth': autoResumeOnBluetooth })
  }

  return (
    <View style={styles.content}>
      <CheckBoxItem check={autoResumeOnBluetooth} label={t('setting_car_auto_resume_on_bluetooth')} onChange={setAutoResumeOnBluetooth} />
    </View>
  )
})

const styles = createStyle({
  content: {
    marginTop: 5,
  },
})
