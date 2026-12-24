import { memo, useCallback, useEffect, useState } from 'react'

import { AppState, View } from 'react-native'
import SubTitle from '../../components/SubTitle'
import Button from '@/components/common/Button'
import Text from '@/components/common/Text'
import { createStyle, toast } from '@/utils/tools'
import { useTheme } from '@/store/theme/hook'
import { useI18n } from '@/lang'
import { useIsPlay } from '@/store/player/hook'
import { useSettingValue } from '@/store/setting/hook'
import {
  getBluetoothMusicState,
  isPhoneMusicAccessEnabled,
  openBluetoothMusicApp,
  openPhoneMusicAccessSettings,
  type BluetoothMusicState,
} from '@/utils/nativeModules/car'

const ANDROID_VERSION_MAP: Record<number, string> = {
  21: '5.0',
  22: '5.1',
  23: '6.0',
  24: '7.0',
  25: '7.1',
  26: '8.0',
  27: '8.1',
  28: '9',
  29: '10',
  30: '11',
  31: '12',
  32: '12L',
  33: '13',
  34: '14',
  35: '15',
  36: '16',
}

const formatAndroidVersion = (sdkInt: number) => {
  const version = ANDROID_VERSION_MAP[sdkInt]
  return version ? `${version} (API ${sdkInt})` : `API ${sdkInt}`
}

export default memo(() => {
  const t = useI18n()
  const theme = useTheme()
  const isPlay = useIsPlay()
  const bluetoothMusicApp = useSettingValue('car.bluetoothMusicApp')
  const bluetoothMusicActivity = useSettingValue('car.bluetoothMusicActivity')
  const [enabled, setEnabled] = useState(false)
  const [debugState, setDebugState] = useState<BluetoothMusicState | null>(null)

  const refresh = useCallback(() => {
    void isPhoneMusicAccessEnabled().then(setEnabled)
  }, [])

  useEffect(() => {
    refresh()
    const subscription = AppState.addEventListener('change', (state) => {
      if (state == 'active') refresh()
    })
    return () => {
      subscription.remove()
    }
  }, [refresh])

  useEffect(() => {
    let cancelled = false
    const refreshState = () => {
      void getBluetoothMusicState(isPlay).then((state) => {
        if (!cancelled) setDebugState(state)
      })
    }
    refreshState()
    const timer = setInterval(refreshState, 2000)
    return () => {
      cancelled = true
      clearInterval(timer)
    }
  }, [isPlay])

  const handleTestOpen = useCallback(() => {
    void openBluetoothMusicApp(bluetoothMusicApp, bluetoothMusicActivity).then((pkg) => {
      if (pkg) {
        toast(t('car_phone_music_debug_opened', { pkg }), 'long')
      } else {
        toast(t('car_phone_music_debug_not_found'), 'long')
      }
    })
  }, [t, bluetoothMusicApp, bluetoothMusicActivity])

  const yes = t('car_phone_music_debug_yes')
  const no = t('car_phone_music_debug_no')
  const none = t('car_phone_music_debug_none')

  return (
    <SubTitle title={t('setting_car_phone_music')}>
      <Text size={13} color={theme['c-font-label']} style={styles.desc}>{t('setting_car_phone_music_desc')}</Text>
      <Text size={13} color={enabled ? theme['c-primary'] : theme['c-font-label']} style={styles.status}>
        {t(enabled ? 'car_phone_music_access_granted' : 'car_phone_music_access_denied')}
      </Text>
      {
        enabled
          ? null
          : (
              <View style={styles.btnWrap}>
                <Button
                  style={{ ...styles.btn, backgroundColor: theme['c-primary-background'] }}
                  onPress={() => { void openPhoneMusicAccessSettings().then(refresh) }}
                >
                  <Text size={15} color={theme['c-primary-font']}>{t('car_phone_music_access_btn')}</Text>
                </Button>
              </View>
            )
      }
      {
        debugState
          ? (
              <View style={styles.debugWrap}>
                <Text size={12} color={theme['c-font-label']} style={styles.debugTitle}>{t('setting_car_phone_music_debug')}</Text>
                <Text size={12} color={theme['c-font-label']} style={styles.debugLine}>
                  {t('car_phone_music_debug_line1', {
                    adapter: debugState.btEnabled ? yes : no,
                    profiles: debugState.btProfiles || none,
                  })}
                </Text>
                <Text size={12} color={theme['c-font-label']} style={styles.debugLine}>
                  {t('car_phone_music_debug_line2', {
                    connected: debugState.connected ? yes : no,
                    sink: debugState.sinkPlaying ? yes : no,
                    listener: debugState.listenerEnabled ? yes : no,
                  })}
                </Text>
                <Text size={12} color={theme['c-font-label']} style={styles.debugLine}>
                  {t('car_phone_music_debug_line3', {
                    session: debugState.hasSession ? (debugState.sessionPackage || yes) : none,
                    notification: debugState.hasNotification ? (debugState.notificationPackage || yes) : none,
                  })}
                </Text>
                <Text size={12} color={theme['c-font-label']} style={styles.debugLine}>
                  {t('car_phone_music_debug_line4', {
                    musicActive: debugState.musicActive ? yes : no,
                    // Android 8 以下没有系统活跃媒体播放器列表接口
                    count: debugState.sdkInt >= 26 ? debugState.activeMediaCount : '-',
                    phonePlaying: debugState.phonePlaying ? yes : no,
                  })}
                </Text>
                <Text size={12} color={theme['c-font-label']} style={styles.debugLine}>
                  {t('car_phone_music_debug_line5', {
                    sdk: formatAndroidVersion(debugState.sdkInt),
                    bonded: debugState.btBonded,
                    audio: debugState.audioFallback ? yes : no,
                  })}
                </Text>
                <Text size={12} color={theme['c-font-label']} style={styles.debugLine}>
                  {t('car_phone_music_debug_line6', {
                    apps: debugState.btCandidates || none,
                  })}
                </Text>
              </View>
            )
          : null
      }
      <View style={styles.btnWrap}>
        <Button
          style={{ ...styles.btn, backgroundColor: theme['c-primary-background'] }}
          onPress={handleTestOpen}
        >
          <Text size={15} color={theme['c-primary-font']}>{t('car_phone_music_debug_open_btn')}</Text>
        </Button>
      </View>
    </SubTitle>
  )
})

const styles = createStyle({
  desc: {
    marginBottom: 8,
  },
  status: {
    marginBottom: 8,
  },
  btnWrap: {
    flexDirection: 'row',
    marginBottom: 8,
  },
  btn: {
    paddingHorizontal: 16,
    paddingVertical: 9,
    borderRadius: 6,
    alignItems: 'center',
    justifyContent: 'center',
  },
  debugWrap: {
    marginBottom: 8,
  },
  debugTitle: {
    marginBottom: 4,
  },
  debugLine: {
    marginBottom: 2,
  },
})
