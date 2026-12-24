import { memo } from 'react'
import { View, type StyleProp, type ViewStyle } from 'react-native'
import { useTheme } from '@/store/theme/hook'
import { useTvFocus } from './TvFocusScope'

interface Props {
  id: string
  onPress: () => void
  disabled?: boolean
  style?: StyleProp<ViewStyle>
  children: React.ReactNode
}

/**
 * 让普通可点击内容（如通用 Button）支持电视遥控器焦点高亮与确定键触发
 */
export default memo(({ id, onPress, disabled = false, style, children }: Props) => {
  const theme = useTheme()
  const { ref, focused, onLayout } = useTvFocus(id, () => {
    if (!disabled) onPress()
  })

  return (
    <View
      ref={ref}
      onLayout={onLayout}
      collapsable={false}
      focusable={false}
      style={[
        style,
        {
          borderWidth: 2,
          borderColor: 'transparent',
          borderRadius: 6,
        },
        focused && {
          borderColor: theme['c-primary'],
          backgroundColor: theme['c-primary-alpha-800'],
        },
      ]}
    >
      {children}
    </View>
  )
})
