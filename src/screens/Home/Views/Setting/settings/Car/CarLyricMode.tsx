import { memo, useMemo } from 'react'

import { StyleSheet, View } from 'react-native'

import SubTitle from '../../components/SubTitle'
import CheckBox from '@/components/common/CheckBox'
import { useSettingValue } from '@/store/setting/hook'
import { useI18n } from '@/lang'
import { updateSetting } from '@/core/common'

type LyricModeType = LX.AppSetting['car.lyricMode']

const LIST = [
  {
    id: 'full',
    name: 'setting_car_lyric_mode_full',
  },
  {
    id: 'single-line',
    name: 'setting_car_lyric_mode_single',
  },
  {
    id: 'off',
    name: 'setting_car_lyric_mode_off',
  },
] as const

const useActive = (id: LyricModeType) => {
  const lyricMode = useSettingValue('car.lyricMode')
  return useMemo(() => lyricMode == id, [lyricMode, id])
}

const Item = ({ id, label }: {
  id: LyricModeType
  label: string
}) => {
  const isActive = useActive(id)
  return <CheckBox marginRight={8} check={isActive} label={label} onChange={() => { updateSetting({ 'car.lyricMode': id }) }} need />
}

export default memo(() => {
  const t = useI18n()

  return (
    <SubTitle title={t('setting_car_lyric_mode')}>
      <View style={styles.list}>
        {
          LIST.map(({ id, name }) => <Item key={id} id={id} label={t(name)} />)
        }
      </View>
    </SubTitle>
  )
})

const styles = StyleSheet.create({
  list: {
    flexDirection: 'row',
    flexWrap: 'wrap',
  },
})
