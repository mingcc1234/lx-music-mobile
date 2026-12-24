import { memo } from 'react'

import Section from '../../components/Section'
import BigScreenMode from './BigScreenMode'
import CarLyricMode from './CarLyricMode'
import IsKeepScreenOn from './IsKeepScreenOn'
import IsAutoResumeOnBluetooth from './IsAutoResumeOnBluetooth'
import IsPauseOnBluetoothDisconnect from './IsPauseOnBluetoothDisconnect'
import CarBluetoothMusicApp from './CarBluetoothMusicApp'
import CarPhoneMusic from './CarPhoneMusic'
import IsAutoStart from './IsAutoStart'
import IsRemoteControl from './IsRemoteControl'
import IsAutoHotspot from './IsAutoHotspot'
import CarApkShare from './CarApkShare'
import CarApkPush from './CarApkPush'
import CarApkReceive from './CarApkReceive'
import CarApkDownload from './CarApkDownload'
import IsDrivingMode from './IsDrivingMode'
import { useI18n } from '@/lang'


export default memo(() => {
  const t = useI18n()

  return (
    <Section title={t('setting_car')}>
      <BigScreenMode />
      <CarLyricMode />
      <IsKeepScreenOn />
      <IsAutoResumeOnBluetooth />
      <IsPauseOnBluetoothDisconnect />
      <CarBluetoothMusicApp />
      <CarPhoneMusic />
      <IsAutoStart />
      <IsRemoteControl />
      <IsAutoHotspot />
      <CarApkShare />
      <CarApkPush />
      <CarApkReceive />
      <CarApkDownload />
      <IsDrivingMode />
    </Section>
  )
})
