import { memo } from 'react'

import { View } from 'react-native'
import { createStyle } from '@/utils/tools'
import { useSettingValue } from '@/store/setting/hook'
import { useI18n } from '@/lang'
import { updateSetting } from '@/core/common'
import { refreshTheme } from '@/core/theme'

import CheckBoxItem from '../../components/CheckBoxItem'

export default memo(() => {
  const t = useI18n()
  const darkTheme = useSettingValue('car.darkTheme')
  const setDarkTheme = (darkTheme: boolean) => {
    updateSetting({ 'car.darkTheme': darkTheme })
    void refreshTheme()
  }

  return (
    <View style={styles.content}>
      <CheckBoxItem check={darkTheme} label={t('setting_car_dark_theme')} onChange={setDarkTheme} />
    </View>
  )
})

const styles = createStyle({
  content: {
    marginTop: 5,
  },
})
