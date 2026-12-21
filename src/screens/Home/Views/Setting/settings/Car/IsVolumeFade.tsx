import { memo } from 'react'

import { View } from 'react-native'
import { createStyle } from '@/utils/tools'
import { useSettingValue } from '@/store/setting/hook'
import { useI18n } from '@/lang'
import { updateSetting } from '@/core/common'

import CheckBoxItem from '../../components/CheckBoxItem'

export default memo(() => {
  const t = useI18n()
  const volumeFade = useSettingValue('car.volumeFade')
  const setVolumeFade = (volumeFade: boolean) => {
    updateSetting({ 'car.volumeFade': volumeFade })
  }

  return (
    <View style={styles.content}>
      <CheckBoxItem check={volumeFade} label={t('setting_car_volume_fade')} onChange={setVolumeFade} />
    </View>
  )
})

const styles = createStyle({
  content: {
    marginTop: 5,
  },
})
