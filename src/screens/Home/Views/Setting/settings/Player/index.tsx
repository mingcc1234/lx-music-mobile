import { memo } from 'react'

import Section from '../../components/Section'
import IsSavePlayTime from './IsSavePlayTime'
import IsVolumeFade from './IsVolumeFade'
import IsBassBoost from './IsBassBoost'
import IsSurroundSound from './IsSurroundSound'
import IsVocalClarity from './IsVocalClarity'
import IsOfflineMode from './IsOfflineMode'
import IsAutoSourceSwitch from './IsAutoSourceSwitch'
import IsPreCacheNext from './IsPreCacheNext'
import PlayHighQuality from './PlayHighQuality'
import IsHandleAudioFocus from './IsHandleAudioFocus'
import IsEnableAudioOffload from './IsEnableAudioOffload'
import IsAutoCleanPlayedList from './IsAutoCleanPlayedList'
import IsShowBluetoothLyric from './IsShowBluetoothLyric'
import IsShowBluetoothFullLyric from './IsShowBluetoothFullLyric'
import IsVoiceAnnounce from './IsVoiceAnnounce'
import IsShowNotificationImage from './IsShowNotificationImage'
import IsShowLyricTranslation from './IsShowLyricTranslation'
import IsShowLyricRoma from './IsShowLyricRoma'
import IsS2T from './IsS2T'
import MaxCache from './MaxCache'
import { useI18n } from '@/lang'


export default memo(() => {
  const t = useI18n()

  return (
    <Section title={t('setting_player')}>
      <IsSavePlayTime />
      <IsVolumeFade />
      <IsBassBoost />
      <IsSurroundSound />
      <IsVocalClarity />
      <IsOfflineMode />
      <IsAutoSourceSwitch />
      <IsPreCacheNext />
      <IsAutoCleanPlayedList />
      <IsHandleAudioFocus />
      <IsEnableAudioOffload />
      <IsShowBluetoothLyric />
      <IsShowBluetoothFullLyric />
      <IsVoiceAnnounce />
      <IsShowNotificationImage />
      <IsShowLyricTranslation />
      <IsShowLyricRoma />
      <IsS2T />
      <MaxCache />
      <PlayHighQuality />
    </Section>
  )
})
