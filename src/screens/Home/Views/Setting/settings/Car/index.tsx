import { memo } from 'react'

import Section from '../../components/Section'
import CarMode from './CarMode'
import CarLyricMode from './CarLyricMode'
import IsKeepScreenOn from './IsKeepScreenOn'
import IsDarkTheme from './IsDarkTheme'
import IsResumePlayTime from './IsResumePlayTime'
import IsVolumeFade from './IsVolumeFade'
import IsAutoResumeOnBluetooth from './IsAutoResumeOnBluetooth'
import IsPauseOnBluetoothDisconnect from './IsPauseOnBluetoothDisconnect'
import IsAutoStart from './IsAutoStart'
import IsRemoteControl from './IsRemoteControl'
import IsAutoHotspot from './IsAutoHotspot'
import CarApkShare from './CarApkShare'
import CarApkPush from './CarApkPush'
import CarApkReceive from './CarApkReceive'
import CarApkDownload from './CarApkDownload'
import IsVoiceAnnounce from './IsVoiceAnnounce'
import IsOfflineMode from './IsOfflineMode'
import IsDrivingMode from './IsDrivingMode'
import IsAutoSourceSwitch from './IsAutoSourceSwitch'
import { useI18n } from '@/lang'


export default memo(() => {
  const t = useI18n()

  return (
    <Section title={t('setting_car')}>
      <CarMode />
      <CarLyricMode />
      <IsKeepScreenOn />
      <IsDarkTheme />
      <IsResumePlayTime />
      <IsVolumeFade />
      <IsAutoResumeOnBluetooth />
      <IsPauseOnBluetoothDisconnect />
      <IsAutoStart />
      <IsRemoteControl />
      <IsAutoHotspot />
      <CarApkShare />
      <CarApkPush />
      <CarApkReceive />
      <CarApkDownload />
      <IsVoiceAnnounce />
      <IsOfflineMode />
      <IsDrivingMode />
      <IsAutoSourceSwitch />
    </Section>
  )
})
