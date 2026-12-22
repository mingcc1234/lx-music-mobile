import { memo, useCallback, useEffect, useState } from 'react'

import { AppState, View } from 'react-native'
import SubTitle from '../../components/SubTitle'
import Button from '@/components/common/Button'
import Text from '@/components/common/Text'
import { createStyle } from '@/utils/tools'
import { useTheme } from '@/store/theme/hook'
import { useI18n } from '@/lang'
import { isPhoneMusicAccessEnabled, openPhoneMusicAccessSettings } from '@/utils/nativeModules/car'

export default memo(() => {
  const t = useI18n()
  const theme = useTheme()
  const [enabled, setEnabled] = useState(false)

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
  },
  btn: {
    paddingHorizontal: 16,
    paddingVertical: 9,
    borderRadius: 6,
    alignItems: 'center',
    justifyContent: 'center',
  },
})
