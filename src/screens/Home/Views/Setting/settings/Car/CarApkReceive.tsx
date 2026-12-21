import { memo, useEffect, useState } from 'react'

import { View } from 'react-native'
import { createStyle } from '@/utils/tools'
import { useSettingValue } from '@/store/setting/hook'
import { useTheme } from '@/store/theme/hook'
import { useI18n } from '@/lang'
import { updateSetting } from '@/core/common'
import { getLocalIpAddress, startApkReceive, stopApkReceive } from '@/utils/nativeModules/car'
import { getWIFIIPV4Address } from '@/utils/nativeModules/utils'
import Text from '@/components/common/Text'
import CheckBoxItem from '../../components/CheckBoxItem'

const APK_RECEIVE_PORT = 8766

export default memo(() => {
  const t = useI18n()
  const theme = useTheme()
  const receiveApk = useSettingValue('car.receiveApk')
  const [address, setAddress] = useState('')
  const [failed, setFailed] = useState(false)

  const handleToggle = async(enabled: boolean) => {
    updateSetting({ 'car.receiveApk': enabled })
    if (!enabled) {
      setFailed(false)
      await stopApkReceive()
      return
    }
    const port = await startApkReceive()
    setFailed(port <= 0)
  }

  useEffect(() => {
    if (!receiveApk) {
      setAddress('')
      return
    }
    let isUnmounted = false
    const loadAddress = async() => {
      const port = await startApkReceive()
      if (isUnmounted) return
      setFailed(port <= 0)
      let ip = await getLocalIpAddress()
      if (!ip) {
        ip = await getWIFIIPV4Address().catch(() => null)
        if (ip == '0.0.0.0') ip = null
      }
      if (isUnmounted) return
      setAddress(ip ? `http://${ip}:${APK_RECEIVE_PORT}/received.apk` : '')
    }
    void loadAddress()
    return () => {
      isUnmounted = true
    }
  }, [receiveApk])

  return (
    <View style={styles.content}>
      <CheckBoxItem check={receiveApk} label={t('setting_car_apk_receive')} onChange={(enabled) => { void handleToggle(enabled) }} />
      {
        receiveApk
          ? (
              <Text size={13} color={failed ? theme['c-primary'] : theme['c-font-label']} style={styles.tip}>
                {failed ? t('setting_car_apk_receive_failed') : t('setting_car_apk_receive_desc', { address: address || '...' })}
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
