import { TouchableOpacity, View } from 'react-native'
import { useNavActiveId, useStatusbarHeight } from '@/store/common/hook'
import { useTheme } from '@/store/theme/hook'
import { useI18n } from '@/lang'
import { createStyle, toast } from '@/utils/tools'
import { BorderWidths } from '@/theme'
import Text from '@/components/common/Text'
import { Icon } from '@/components/common/Icon'
import { startCarRadio } from '@/core/carRadio'


export default () => {
  const id = useNavActiveId()
  const t = useI18n()
  const theme = useTheme()
  const statusBarHeight = useStatusbarHeight()

  const handleStartRadio = () => {
    void startCarRadio().then(started => {
      if (!started) toast(t('car_radio_empty'), 'long')
    })
  }

  return (
    <View style={{
      ...styles.container,
      paddingTop: statusBarHeight,
      borderBottomColor: theme['c-border-background'],
    }}>
      <Text size={20} numberOfLines={1} style={styles.title}>{t(id)}</Text>
      <TouchableOpacity style={{ ...styles.radioBtn, backgroundColor: theme['c-primary-background'] }} activeOpacity={0.7} onPress={handleStartRadio}>
        <Icon name="list-random" size={18} color={theme['c-primary-font']} />
        <Text size={14} color={theme['c-primary-font']} style={styles.radioText}>{t('car_radio')}</Text>
      </TouchableOpacity>
    </View>
  )
}

const styles = createStyle({
  container: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingTop: 10,
    paddingBottom: 10,
    borderBottomWidth: BorderWidths.normal,
    flexGrow: 0,
    flexShrink: 0,
  },
  title: {
    flex: 1,
  },
  radioBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 18,
  },
  radioText: {
    marginLeft: 6,
  },
})
