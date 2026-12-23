import { memo } from 'react'

import { View } from 'react-native'
import { createStyle } from '@/utils/tools'
import Text from '@/components/common/Text'
import { useSettingValue } from '@/store/setting/hook'
import { useTheme } from '@/store/theme/hook'
import { useI18n } from '@/lang'
import { updateSetting } from '@/core/common'

import Section from '../../components/Section'
import CheckBoxItem from '../../components/CheckBoxItem'
import TvMode from './TvMode'
import IsKtvMode from './IsKtvMode'
import IsQrOrder from './IsQrOrder'

const KtvOneSong = () => {
  const t = useI18n()
  const theme = useTheme()
  const oneSong = useSettingValue('tv.ktvOneSong')

  return (
    <View style={styles.content}>
      <CheckBoxItem check={oneSong} label={t('setting_tv_ktv_one_song')} onChange={(oneSong) => { updateSetting({ 'tv.ktvOneSong': oneSong }) }} />
      <Text size={13} color={theme['c-font-label']} style={styles.tip}>{t('setting_tv_ktv_one_song_desc')}</Text>
    </View>
  )
}

const KtvShowTime = () => {
  const t = useI18n()
  const theme = useTheme()
  const showTime = useSettingValue('tv.ktvShowTime')

  return (
    <View style={styles.content}>
      <CheckBoxItem check={showTime} label={t('setting_tv_ktv_show_time')} onChange={(showTime) => { updateSetting({ 'tv.ktvShowTime': showTime }) }} />
      <Text size={13} color={theme['c-font-label']} style={styles.tip}>{t('setting_tv_ktv_show_time_desc')}</Text>
    </View>
  )
}

export default memo(() => {
  const t = useI18n()

  return (
    <Section title={t('setting_tv')}>
      <TvMode />
      <IsKtvMode />
      <IsQrOrder />
      <KtvOneSong />
      <KtvShowTime />
    </Section>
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
