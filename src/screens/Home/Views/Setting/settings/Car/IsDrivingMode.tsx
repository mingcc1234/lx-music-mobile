import { memo } from 'react'

import { View } from 'react-native'
import { createStyle } from '@/utils/tools'
import { useSettingValue } from '@/store/setting/hook'
import { useI18n } from '@/lang'
import { updateSetting } from '@/core/common'

import CheckBoxItem from '../../components/CheckBoxItem'

export default memo(() => {
  const t = useI18n()
  const drivingMode = useSettingValue('car.drivingMode')
  const setDrivingMode = (drivingMode: boolean) => {
    updateSetting({ 'car.drivingMode': drivingMode })
  }

  return (
    <View style={styles.content}>
      <CheckBoxItem check={drivingMode} label={t('setting_car_driving_mode')} onChange={setDrivingMode} />
    </View>
  )
})

const styles = createStyle({
  content: {
    marginTop: 5,
  },
})
