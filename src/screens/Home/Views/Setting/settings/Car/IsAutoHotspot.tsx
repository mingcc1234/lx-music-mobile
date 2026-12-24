import { memo, useCallback, useEffect, useState } from 'react'

import { AppState, View } from 'react-native'
import { createStyle, toast } from '@/utils/tools'
import { useSettingValue } from '@/store/setting/hook'
import { useTheme } from '@/store/theme/hook'
import { useI18n } from '@/lang'
import { updateSetting } from '@/core/common'
import Button from '@/components/common/Button'
import Text from '@/components/common/Text'
import {
  getShizukuStatus,
  installBundledShizuku,
  requestShizukuPermission,
  tryStartShizuku,
  type ShizukuStatus,
} from '@/utils/nativeModules/car'

import CheckBoxItem from '../../components/CheckBoxItem'

export default memo(() => {
  const t = useI18n()
  const theme = useTheme()
  const autoHotspot = useSettingValue('car.autoHotspot')
  const [shizukuStatus, setShizukuStatus] = useState<ShizukuStatus>('shizuku_not_supported')
  const setAutoHotspot = (autoHotspot: boolean) => {
    updateSetting({ 'car.autoHotspot': autoHotspot })
  }

  const refreshShizukuStatus = useCallback(() => {
    void getShizukuStatus().then(setShizukuStatus)
  }, [])

  useEffect(() => {
    refreshShizukuStatus()
    const subscription = AppState.addEventListener('change', (state) => {
      if (state == 'active') refreshShizukuStatus()
    })
    return () => {
      subscription.remove()
    }
  }, [refreshShizukuStatus])

  const handleInstallShizuku = useCallback(() => {
    void installBundledShizuku().then((result) => {
      if (result == 'installer_opened') {
        toast(t('car_hotspot_shizuku_installing'), 'long')
      } else if (result == 'already_installed') {
        refreshShizukuStatus()
        toast(t('car_hotspot_shizuku_installed'), 'long')
      } else {
        toast(t('car_hotspot_shizuku_install_failed'), 'long')
      }
    })
  }, [t, refreshShizukuStatus])

  const handleStartShizuku = useCallback(() => {
    void tryStartShizuku().then((result) => {
      refreshShizukuStatus()
      if (result == 'started') {
        toast(t('car_hotspot_shizuku_started'), 'long')
      } else if (result == 'not_installed') {
        toast(t('car_hotspot_shizuku_not_installed'), 'long')
      } else {
        toast(t('car_hotspot_shizuku_start_guide'), 'long')
      }
    })
  }, [t, refreshShizukuStatus])

  const handleRequestPermission = useCallback(() => {
    void requestShizukuPermission().then((granted) => {
      refreshShizukuStatus()
      toast(t(granted ? 'car_hotspot_shizuku_permission_granted' : 'car_hotspot_shizuku_permission_denied'), 'long')
    })
  }, [t, refreshShizukuStatus])

  const shizukuStatusText = t(
    shizukuStatus == 'authorized'
      ? 'car_hotspot_shizuku_status_authorized'
      : shizukuStatus == 'shizuku_need_permission'
        ? 'car_hotspot_shizuku_status_need_permission'
        : shizukuStatus == 'shizuku_not_running'
          ? 'car_hotspot_shizuku_status_not_running'
          : shizukuStatus == 'shizuku_not_installed'
            ? 'car_hotspot_shizuku_status_not_installed'
            : 'car_hotspot_shizuku_status_not_supported',
  )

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
      <View style={styles.shizukuWrap}>
        <Text size={13} color={shizukuStatus == 'authorized' ? theme['c-primary'] : theme['c-font-label']} style={styles.status}>
          {t('car_hotspot_shizuku_status', { status: shizukuStatusText })}
        </Text>
        {
          shizukuStatus == 'shizuku_not_installed'
            ? (
                <View style={styles.btnWrap}>
                  <Button
                    style={{ ...styles.btn, backgroundColor: theme['c-primary-background'] }}
                    onPress={handleInstallShizuku}
                  >
                    <Text size={15} color={theme['c-primary-font']}>{t('car_hotspot_shizuku_install_btn')}</Text>
                  </Button>
                </View>
              )
            : null
        }
        {
          shizukuStatus == 'shizuku_not_running'
            ? (
                <View style={styles.btnWrap}>
                  <Button
                    style={{ ...styles.btn, backgroundColor: theme['c-primary-background'] }}
                    onPress={handleStartShizuku}
                  >
                    <Text size={15} color={theme['c-primary-font']}>{t('car_hotspot_shizuku_start_btn')}</Text>
                  </Button>
                </View>
              )
            : null
        }
        {
          shizukuStatus == 'shizuku_need_permission'
            ? (
                <View style={styles.btnWrap}>
                  <Button
                    style={{ ...styles.btn, backgroundColor: theme['c-primary-background'] }}
                    onPress={handleRequestPermission}
                  >
                    <Text size={15} color={theme['c-primary-font']}>{t('car_hotspot_shizuku_permission_btn')}</Text>
                  </Button>
                </View>
              )
            : null
        }
      </View>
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
  shizukuWrap: {
    marginTop: 6,
    paddingLeft: 25,
  },
  status: {
    marginBottom: 4,
  },
  btnWrap: {
    flexDirection: 'row',
    marginTop: 4,
  },
  btn: {
    paddingHorizontal: 16,
    paddingVertical: 9,
    borderRadius: 6,
    alignItems: 'center',
    justifyContent: 'center',
  },
})
