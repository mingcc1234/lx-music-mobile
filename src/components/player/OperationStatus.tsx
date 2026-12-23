import { memo } from 'react'
import { type StyleProp, type TextStyle } from 'react-native'
import Text from '@/components/common/Text'
import { useStatusText } from '@/store/player/hook'
import { useTheme } from '@/store/theme/hook'

/**
 * 展示当前播放/加载操作状态（获取链接、换源、预缓存进度等）
 */
export default memo(({ size = 12, style }: {
  size?: number
  style?: StyleProp<TextStyle>
}) => {
  const statusText = useStatusText()
  const theme = useTheme()
  const lineHeight = Math.ceil(size * 1.4)

  return (
    <Text
      numberOfLines={1}
      size={size}
      color={statusText ? theme['c-primary'] : theme['c-font-label']}
      style={[{ lineHeight, minHeight: lineHeight }, style]}
    >
      {statusText || ' '}
    </Text>
  )
})
