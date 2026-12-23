import { memo, useMemo } from 'react'

import { StyleSheet, View } from 'react-native'

import SubTitle from '../../components/SubTitle'
import CheckBox from '@/components/common/CheckBox'
import Text from '@/components/common/Text'
import { useSettingValue } from '@/store/setting/hook'
import { useTheme } from '@/store/theme/hook'
import { useI18n } from '@/lang'
import { updateSetting } from '@/core/common'
import { refreshTheme } from '@/core/theme'
import { getCarInfoCache, isCarEnvironment, isTvEnvironmentDetected } from '@/core/car'
import { getTvInfoCache } from '@/core/tv'

type ModeType = LX.AppSetting['car.mode']

const LIST = [
  {
    id: 'auto',
    name: 'setting_car_mode_auto',
  },
  {
    id: 'on',
    name: 'setting_car_mode_on',
  },
  {
    id: 'off',
    name: 'setting_car_mode_off',
  },
] as const

const useActive = (id: ModeType) => {
  const mode = useSettingValue('car.mode')
  return useMemo(() => mode == id, [mode, id])
}

const Item = ({ id, label }: {
  id: ModeType
  label: string
}) => {
  const isActive = useActive(id)
  return <CheckBox marginRight={8} check={isActive} label={label} onChange={() => {
    updateSetting({ 'car.mode': id })
    void refreshTheme()
  }} need />
}

export default memo(() => {
  const t = useI18n()
  const theme = useTheme()
  const isCar = isCarEnvironment()
  const isTv = isTvEnvironmentDetected()
  const detected = isCar || isTv
  const info = isTv ? getTvInfoCache() : getCarInfoCache()

  return (
    <SubTitle title={t('setting_car_mode')}>
      <View style={styles.list}>
        {
          LIST.map(({ id, name }) => <Item key={id} id={id} label={t(name)} />)
        }
      </View>
      <View style={styles.tip}>
        <Text size={13} color={theme['c-font-label']}>
          {detected ? t('setting_car_mode_detected') : t('setting_car_mode_undetected')}
          {info ? ` (${info.widthPx}x${info.heightPx}, Android ${info.sdkInt})` : ''}
        </Text>
      </View>
    </SubTitle>
  )
})

const styles = StyleSheet.create({
  list: {
    flexDirection: 'row',
    flexWrap: 'wrap',
  },
  tip: {
    marginTop: 8,
  },
})
