import { memo, useCallback, useEffect, useState } from 'react'
import { AppState, StyleSheet, View } from 'react-native'

import SubTitle from '../../components/SubTitle'
import Button from '../../components/Button'
import Text from '@/components/common/Text'
import { useI18n } from '@/lang'
import { toast } from '@/utils/tools'
import { useTheme } from '@/store/theme/hook'
import { isIgnoringBatteryOptimization, requestIgnoreBatteryOptimization } from '@/utils/nativeModules/utils'

/**
 * 后台播放保活：引导用户将应用加入系统电池优化白名单，
 * 减少锁屏/切后台后被系统清理导致整首播完不再切歌的情况
 */
export default memo(() => {
  const t = useI18n()
  const theme = useTheme()
  const [isIgnoring, setIsIgnoring] = useState<boolean | null>(null)
  const [requesting, setRequesting] = useState(false)

  const refreshStatus = useCallback(() => {
    void isIgnoringBatteryOptimization().then(setIsIgnoring).catch(() => {
      setIsIgnoring(false)
    })
  }, [])

  useEffect(() => {
    refreshStatus()
    const subscription = AppState.addEventListener('change', (state) => {
      if (state == 'active') refreshStatus()
    })
    return () => {
      subscription.remove()
    }
  }, [refreshStatus])

  const handleRequest = () => {
    if (requesting) return
    setRequesting(true)
    void requestIgnoreBatteryOptimization().then((ignoring) => {
      refreshStatus()
      if (!ignoring) toast(t('setting_other_background_keep_alive_failed'), 'long')
    }).finally(() => {
      setRequesting(false)
    })
  }

  let statusText = t('setting_other_cache_getting')
  if (isIgnoring === true) statusText = t('setting_other_background_keep_alive_on')
  else if (isIgnoring === false) statusText = t('setting_other_background_keep_alive_off')

  return (
    <SubTitle title={t('setting_other_background_keep_alive')}>
      <View style={styles.status}>
        <Text>{statusText}</Text>
      </View>
      <View style={styles.actions}>
        <Button disabled={requesting || isIgnoring === true} onPress={handleRequest}>
          {t('setting_other_background_keep_alive_btn')}
        </Button>
      </View>
      <View style={styles.tip}>
        <Text size={12} color={theme['c-font-label']}>{t('setting_other_background_keep_alive_tip')}</Text>
      </View>
    </SubTitle>
  )
})

const styles = StyleSheet.create({
  status: {
    marginBottom: 5,
  },
  actions: {
    flexDirection: 'row',
  },
  tip: {
    marginTop: 8,
    marginRight: 25,
  },
})
