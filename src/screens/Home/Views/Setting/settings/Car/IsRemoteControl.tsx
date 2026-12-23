import { memo, useEffect, useState } from 'react'

import { View } from 'react-native'
import { createStyle } from '@/utils/tools'
import { useSettingValue } from '@/store/setting/hook'
import { useTheme } from '@/store/theme/hook'
import { useI18n } from '@/lang'
import { updateSetting } from '@/core/common'
import { getLocalIpAddress } from '@/utils/nativeModules/car'
import { getWIFIIPV4Address } from '@/utils/nativeModules/utils'
import Text from '@/components/common/Text'
import QrCode from '@/components/common/QrCode'
import CheckBoxItem from '../../components/CheckBoxItem'

const REMOTE_CONTROL_PORT = 8765

export default memo(() => {
  const t = useI18n()
  const theme = useTheme()
  const remoteControl = useSettingValue('car.remoteControl')
  const [address, setAddress] = useState('')

  useEffect(() => {
    if (!remoteControl) {
      setAddress('')
      return
    }
    let isUnmounted = false
    const loadAddress = async() => {
      let ip = await getLocalIpAddress()
      if (!ip) {
        ip = await getWIFIIPV4Address().catch(() => null)
        if (ip == '0.0.0.0') ip = null
      }
      if (isUnmounted) return
      setAddress(ip ? `http://${ip}:${REMOTE_CONTROL_PORT}` : '')
    }
    void loadAddress()
    return () => {
      isUnmounted = true
    }
  }, [remoteControl])

  return (
    <View style={styles.content}>
      <CheckBoxItem check={remoteControl} label={t('setting_car_remote_control')} onChange={(remoteControl) => { updateSetting({ 'car.remoteControl': remoteControl }) }} />
      {
        remoteControl
          ? (
              <>
                <Text size={13} color={theme['c-font-label']} style={styles.tip}>
                  {t('setting_car_remote_control_desc', { address: address || '...' })}
                </Text>
                {
                  address
                    ? (
                        <View style={styles.qrWrap}>
                          <QrCode value={address} size={160} quietZone={2} />
                        </View>
                      )
                    : null
                }
              </>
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
  qrWrap: {
    marginTop: 8,
    paddingLeft: 25,
    alignItems: 'flex-start',
  },
})
