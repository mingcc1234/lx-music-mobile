import { View } from 'react-native'
import StatusBar from '@/components/common/StatusBar'
import Aside from './Aside'
import Header from './Header'
import PlayerBar from './PlayerBar'
import Main from '../Horizontal/Main'
import { createStyle } from '@/utils/tools'

const styles = createStyle({
  container: {
    flex: 1,
    flexDirection: 'row',
  },
  content: {
    flex: 1,
    overflow: 'hidden',
  },
})

/**
 * 车机模式首页：左侧大按钮导航 + 顶部标题 + 内容区 + 底部大尺寸播放条
 */
export default () => {
  return (
    <>
      <StatusBar />
      <View style={styles.container}>
        <Aside />
        <View style={styles.content}>
          <Header />
          <Main />
          <PlayerBar />
        </View>
      </View>
    </>
  )
}
