import { TouchableOpacity } from 'react-native'
import { Icon, IconMaterialCommunityIcons } from '@/components/common/Icon'
import { createStyle } from '@/utils/tools'
import { useTheme } from '@/store/theme/hook'
import { scaleSizeW } from '@/utils/pixelRatio'

export const BTN_WIDTH = scaleSizeW(36)
export const BTN_ICON_SIZE = 24

export default ({ icon, mciIcon, color, onPress, onLongPress }: {
  icon?: string
  mciIcon?: string
  color?: string
  onPress: () => void
  onLongPress?: () => void
}) => {
  const theme = useTheme()
  const iconColor = color ?? theme['c-font-label']
  return (
    <TouchableOpacity style={{ ...styles.cotrolBtn, width: BTN_WIDTH, height: BTN_WIDTH }} activeOpacity={0.5} onPress={onPress} onLongPress={onLongPress}>
      {
        mciIcon
          ? <IconMaterialCommunityIcons name={mciIcon} color={iconColor} size={BTN_ICON_SIZE} />
          : <Icon name={icon!} color={iconColor} size={BTN_ICON_SIZE} />
      }
    </TouchableOpacity>
  )
}

const styles = createStyle({
  cotrolBtn: {
    marginLeft: 5,
    justifyContent: 'center',
    alignItems: 'center',

    // backgroundColor: '#ccc',
    shadowOpacity: 1,
    textShadowRadius: 1,
  },
})
