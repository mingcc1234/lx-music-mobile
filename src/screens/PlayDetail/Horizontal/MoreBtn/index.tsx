import { useState } from 'react'
import { createStyle } from '@/utils/tools'
import { View } from 'react-native'
import PlayModeBtn from './PlayModeBtn'
import MusicAddBtn from './MusicAddBtn'
import TimeoutExitBtn from './TimeoutExitBtn'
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
      <TimeoutExitBtn />
      <MusicAddBtn />
      <SwitchSourceBtn />
      <PlayModeBtn />
    </View>
  )
}


const styles = createStyle({
  container: {
    flexShrink: 0,
    flexGrow: 0,
    flexDirection: 'column',
    alignItems: 'center',
    // backgroundColor: 'rgba(0,0,0,0.1)',
    justifyContent: 'center',
    position: 'absolute',
    height: '100%',
    left: 0,
    gap: 16,
    zIndex: 1,
  },
})
