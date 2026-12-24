import { memo } from 'react'
import {
  StyleSheet,
  TouchableOpacity,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native'
import { useTheme } from '@/store/theme/hook'
import Text from '@/components/common/Text'
import { Icon, IconMaterialCommunityIcons } from '@/components/common/Icon'
import { useTvFocus } from './TvFocusScope'

interface Props {
  id: string
  onPress: () => void
  icon?: string
  mciIcon?: string
  label?: string
  children?: React.ReactNode
  style?: StyleProp<ViewStyle>
  innerStyle?: StyleProp<ViewStyle>
  iconSize?: number
  textSize?: number
  disabled?: boolean
  active?: boolean
}

/**
 * 支持电视遥控器焦点高亮的按钮：方向键移动到焦点，确定键触发
 */
export default memo(({
  id,
  onPress,
  icon,
  mciIcon,
  label,
  children,
  style,
  innerStyle,
  iconSize = 24,
  textSize = 16,
  disabled = false,
  active = false,
}: Props) => {
  const theme = useTheme()
  const { ref, focused, onLayout } = useTvFocus(id, () => {
    if (!disabled) onPress()
  })

  const foregroundColor = focused ? theme['c-primary-font-active'] : theme['c-font']

  return (
    <View
      ref={ref}
      onLayout={onLayout}
      collapsable={false}
      focusable={false}
      style={[
        styles.wrap,
        {
          borderColor: active ? theme['c-primary'] : theme['c-primary-alpha-800'],
          backgroundColor: active ? theme['c-primary-alpha-800'] : theme['c-primary-alpha-900'],
          opacity: disabled ? 0.5 : 1,
        },
        style,
        focused && {
          borderColor: theme['c-primary'],
          backgroundColor: theme['c-primary-alpha-600'],
        },
      ]}
    >
      <TouchableOpacity
        activeOpacity={0.65}
        disabled={disabled}
        onPress={onPress}
        style={[styles.inner, innerStyle]}
      >
        {
          children ?? (
            <>
              {icon ? <Icon name={icon} rawSize={iconSize} color={foregroundColor} /> : null}
              {mciIcon ? <IconMaterialCommunityIcons name={mciIcon} size={iconSize} color={foregroundColor} /> : null}
              {
                label
                  ? (
                      <Text
                        size={textSize}
                        color={foregroundColor}
                        style={icon != null || mciIcon != null ? styles.label : undefined}
                        numberOfLines={1}
                      >{label}</Text>
                    )
                  : null
              }
            </>
          )
        }
      </TouchableOpacity>
    </View>
  )
})

const styles = StyleSheet.create({
  wrap: {
    borderWidth: 2,
    borderRadius: 16,
    overflow: 'hidden',
  },
  inner: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 16,
    paddingVertical: 10,
  },
  label: {
    marginLeft: 8,
  },
})
