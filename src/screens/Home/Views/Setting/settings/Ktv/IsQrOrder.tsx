import { memo } from 'react'

import { View } from 'react-native'
import { createStyle } from '@/utils/tools'
import Text from '@/components/common/Text'
import { useSettingValue } from '@/store/setting/hook'
import { useTheme } from '@/store/theme/hook'
import { useI18n } from '@/lang'
import { updateSetting } from '@/core/common'
import { useKtvServerUrl } from '@/core/ktv'

import CheckBoxItem from '../../components/CheckBoxItem'

export default memo(() => {
  const t = useI18n()
  const theme = useTheme()
  const qrOrder = useSettingValue('tv.qrOrder')
  const address = useKtvServerUrl()

  return (
    <View style={styles.content}>
      <CheckBoxItem check={qrOrder} label={t('setting_tv_qr_order')} onChange={(qrOrder) => { updateSetting({ 'tv.qrOrder': qrOrder }) }} />
      {
        qrOrder
          ? (
              <Text size={13} color={theme['c-font-label']} style={styles.tip}>
                {t('setting_tv_qr_order_desc', { address: address ?? '...' })}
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
