import { memo } from 'react'

import { View } from 'react-native'
import { createStyle } from '@/utils/tools'
import { useSettingValue } from '@/store/setting/hook'
import { useTheme } from '@/store/theme/hook'
import { useI18n } from '@/lang'
import { updateSetting } from '@/core/common'
import Text from '@/components/common/Text'

import CheckBoxItem from '../../components/CheckBoxItem'

export default memo(() => {
  const t = useI18n()
  const theme = useTheme()
  const autoHotspot = useSettingValue('car.autoHotspot')
  const setAutoHotspot = (autoHotspot: boolean) => {
    updateSetting({ 'car.autoHotspot': autoHotspot })
  }

  return (
    <View style={styles.content}>
      <CheckBoxItem check={autoHotspot} label={t('setting_car_auto_hotspot')} onChange={setAutoHotspot} />
      {
        autoHotspot
          ? (
              <Text size={13} color={theme['c-font-label']} style={styles.tip}>
                {t('setting_car_auto_hotspot_tip')}
              </Text>
            )
          : null
      }
    </View>
  )
})

const styles = createStyle({
  content: {
    marginTop: 5,
  },
  tip: {
    marginTop: 4,
    paddingLeft: 25,
  },
})
