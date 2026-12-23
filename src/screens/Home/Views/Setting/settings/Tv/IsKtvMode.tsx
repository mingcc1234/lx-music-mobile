import { memo } from 'react'

import { View } from 'react-native'
import { createStyle } from '@/utils/tools'
import Text from '@/components/common/Text'
import { useSettingValue } from '@/store/setting/hook'
import { useTheme } from '@/store/theme/hook'
import { useI18n } from '@/lang'
import { updateSetting } from '@/core/common'

import CheckBoxItem from '../../components/CheckBoxItem'

export default memo(() => {
  const t = useI18n()
  const theme = useTheme()
  const ktvMode = useSettingValue('tv.ktvMode')
  const setKtvMode = (ktvMode: boolean) => {
    updateSetting({ 'tv.ktvMode': ktvMode })
  }

  return (
    <View style={styles.content}>
      <CheckBoxItem check={ktvMode} label={t('setting_tv_ktv_mode')} onChange={setKtvMode} />
      <Text size={13} color={theme['c-font-label']} style={styles.tip}>{t('setting_tv_ktv_mode_desc')}</Text>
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
