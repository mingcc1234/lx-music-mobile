import { memo } from 'react'

import { View } from 'react-native'
import { createStyle } from '@/utils/tools'
import Text from '@/components/common/Text'
import { useSettingValue } from '@/store/setting/hook'
import { useTheme } from '@/store/theme/hook'
import { useI18n } from '@/lang'
import { updateSetting } from '@/core/common'

import Section from '../../components/Section'
import SubTitle from '../../components/SubTitle'
import CheckBox from '@/components/common/CheckBox'
import CheckBoxItem from '../../components/CheckBoxItem'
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

const KtvLyricMode = () => {
  const t = useI18n()
  const theme = useTheme()
  const mode = useSettingValue('tv.ktvLyricMode')

  return (
    <View style={styles.content}>
      <SubTitle title={t('setting_tv_ktv_lyric_mode')}>
        <View style={styles.modeList}>
          {
            (['single-line', 'full'] as const).map(id => (
              <CheckBox
                key={id}
                marginRight={8}
                check={mode == id}
                label={t(id == 'single-line' ? 'ktv_lyric_single' : 'ktv_lyric_full')}
                onChange={() => { updateSetting({ 'tv.ktvLyricMode': id }) }}
                need
              />
            ))
          }
        </View>
        <Text size={13} color={theme['c-font-label']} style={styles.modeTip}>{t('setting_tv_ktv_lyric_mode_desc')}</Text>
      </SubTitle>
    </View>
  )
}

const KtvAutoInstrumental = () => {
  const t = useI18n()
  const theme = useTheme()
  const autoInstrumental = useSettingValue('tv.ktvAutoInstrumental')

  return (
    <View style={styles.content}>
      <CheckBoxItem check={autoInstrumental} label={t('setting_tv_ktv_auto_instrumental')} onChange={(autoInstrumental) => { updateSetting({ 'tv.ktvAutoInstrumental': autoInstrumental }) }} />
      <Text size={13} color={theme['c-font-label']} style={styles.tip}>{t('setting_tv_ktv_auto_instrumental_desc')}</Text>
    </View>
  )
}

const KtvSoundEffect = () => {
  const t = useI18n()
  const theme = useTheme()
  const soundEffect = useSettingValue('tv.ktvSoundEffect')

  return (
    <View style={styles.content}>
      <CheckBoxItem check={soundEffect} label={t('setting_tv_ktv_sound_effect')} onChange={(soundEffect) => { updateSetting({ 'tv.ktvSoundEffect': soundEffect }) }} />
      <Text size={13} color={theme['c-font-label']} style={styles.tip}>{t('setting_tv_ktv_sound_effect_desc')}</Text>
    </View>
  )
}

export default memo(() => {
  const t = useI18n()

  return (
    <Section title={t('setting_ktv')}>
      <IsKtvMode />
      <IsQrOrder />
      <KtvOneSong />
      <KtvAutoInstrumental />
      <KtvLyricMode />
      <KtvSoundEffect />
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
  modeList: {
    flexDirection: 'row',
    flexWrap: 'wrap',
  },
  modeTip: {
    marginTop: 8,
  },
})
