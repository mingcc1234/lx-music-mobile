import { useState } from 'react'
import { createStyle } from '@/utils/tools'
import { View } from 'react-native'
import PlayModeBtn from './PlayModeBtn'
import MusicAddBtn from './MusicAddBtn'
import DesktopLyricBtn from './DesktopLyricBtn'
import CommentBtn from './CommentBtn'
import Btn from './Btn'
import { switchCurrentMusicSource } from '@/core/carSourceSwitch'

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

export default () => {
  return (
    <View style={styles.container}>
      <DesktopLyricBtn />
      <MusicAddBtn />
      <SwitchSourceBtn />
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
