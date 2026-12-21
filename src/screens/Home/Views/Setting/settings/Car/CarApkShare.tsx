import { memo, useEffect, useState } from 'react'

import { View } from 'react-native'
import { createStyle } from '@/utils/tools'
import { useSettingValue } from '@/store/setting/hook'
import { useTheme } from '@/store/theme/hook'
import { useI18n } from '@/lang'
import { updateSetting } from '@/core/common'
import { getLocalIpAddress, startApkShare, stopApkShare } from '@/utils/nativeModules/car'
import { getWIFIIPV4Address } from '@/utils/nativeModules/utils'
import Text from '@/components/common/Text'
import CheckBoxItem from '../../components/CheckBoxItem'

const APK_SHARE_PORT = 8766

export default memo(() => {
  const t = useI18n()
  const theme = useTheme()
  const shareApk = useSettingValue('car.shareApk')
  const [address, setAddress] = useState('')
  const [failed, setFailed] = useState(false)

  const handleToggle = async(enabled: boolean) => {
    updateSetting({ 'car.shareApk': enabled })
    if (!enabled) {
      setFailed(false)
      await stopApkShare()
      return
    }
    const port = await startApkShare()
    setFailed(port <= 0)
  }

  useEffect(() => {
    if (!shareApk) {
      setAddress('')
      return
    }
    let isUnmounted = false
    const loadAddress = async() => {
      const port = await startApkShare()
      if (isUnmounted) return
      setFailed(port <= 0)
      let ip = await getLocalIpAddress()
      if (!ip) {
        ip = await getWIFIIPV4Address().catch(() => null)
        if (ip == '0.0.0.0') ip = null
      }
      if (isUnmounted) return
      setAddress(ip ? `http://${ip}:${APK_SHARE_PORT}` : '')
    }
    void loadAddress()
    return () => {
      isUnmounted = true
    }
  }, [shareApk])

  return (
    <View style={styles.content}>
      <CheckBoxItem check={shareApk} label={t('setting_car_apk_share')} onChange={(enabled) => { void handleToggle(enabled) }} />
      {
        shareApk
          ? (
              <Text size={13} color={failed ? theme['c-primary'] : theme['c-font-label']} style={styles.tip}>
                {failed ? t('setting_car_apk_share_failed') : t('setting_car_apk_share_desc', { address: address || '...' })}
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
