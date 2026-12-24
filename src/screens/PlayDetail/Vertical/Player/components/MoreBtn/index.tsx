import { useState } from 'react'
import { createStyle, toast } from '@/utils/tools'
import { View } from 'react-native'
import PlayModeBtn from './PlayModeBtn'
import MusicAddBtn from './MusicAddBtn'
import DesktopLyricBtn from './DesktopLyricBtn'
import CommentBtn from './CommentBtn'
import Btn from './Btn'
import { switchCurrentMusicSource } from '@/core/carSourceSwitch'
import { isAccompanimentName, switchInstrumentalVersion } from '@/core/instrumentalSwitch'
import { usePlayerMusicInfo } from '@/store/player/hook'
import { useTheme } from '@/store/theme/hook'
import { updateSetting } from '@/core/common'

const SwitchSourceBtn = () => {
  const [switching, setSwitching] = useState(false)
  const handlePress = () => {
    if (switching) return
    setSwitching(true)
    void switchCurrentMusicSource().finally(() => {
      setSwitching(false)
    })
  }
  return <Btn icon="share" onPress={handlePress} />
}

const InstrumentalBtn = () => {
  const [switching, setSwitching] = useState(false)
  const musicInfo = usePlayerMusicInfo()
  const theme = useTheme()
  const active = isAccompanimentName(musicInfo.name)
  const handlePress = () => {
    if (switching) return
    setSwitching(true)
    void switchInstrumentalVersion().finally(() => {
      setSwitching(false)
    })
  }
  return <Btn mciIcon={active ? 'account-voice' : 'music-note'} color={active ? theme['c-primary'] : undefined} onPress={handlePress} />
}

const KtvBtn = () => {
  const theme = useTheme()
  const handlePress = () => {
    updateSetting({ 'tv.ktvMode': true })
    toast(global.i18n.t('ktv_mode_on_tip'), 'short')
  }
  return <Btn mciIcon="microphone" color={theme['c-primary']} onPress={handlePress} />
}

export default () => {
  return (
    <View style={styles.container}>
      <DesktopLyricBtn />
      <KtvBtn />
      <MusicAddBtn />
      <SwitchSourceBtn />
      <InstrumentalBtn />
      <PlayModeBtn />
      <CommentBtn />
    </View>
  )
}


const styles = createStyle({
  container: {
    // flexShrink: 0,
    // flexGrow: 0,
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-around',
    // backgroundColor: 'rgba(0,0,0,0.1)',
  },
})
