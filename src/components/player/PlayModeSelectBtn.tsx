import { memo, useMemo, useRef } from 'react'
import { StyleSheet, TouchableOpacity, View } from 'react-native'
import { MUSIC_TOGGLE_MODE_LIST } from '@/config/constant'
import { useSettingValue } from '@/store/setting/hook'
import { useTheme } from '@/store/theme/hook'
import { useI18n } from '@/lang'
import { updateSetting } from '@/core/common'
import { useWindowSize } from '@/utils/hooks'
import { Icon } from '@/components/common/Icon'
import Text from '@/components/common/Text'
import Modal, { type ModalType } from '@/components/common/Modal'

type PlayMethod = 'listLoop' | 'random' | 'list' | 'singleLoop' | 'none'
type ModeLabel = 'play_list_loop' | 'play_list_random' | 'play_list_order' | 'play_single_loop' | 'play_single'

const MODE_INFO: Record<PlayMethod, { icon: string, label: ModeLabel }> = {
  listLoop: { icon: 'list-loop', label: 'play_list_loop' },
  random: { icon: 'list-random', label: 'play_list_random' },
  list: { icon: 'list-order', label: 'play_list_order' },
  singleLoop: { icon: 'single-loop', label: 'play_single_loop' },
  none: { icon: 'single', label: 'play_single' },
}

export default memo(({ size, iconSize }: { size: number, iconSize?: number }) => {
  const togglePlayMethod = useSettingValue('player.togglePlayMethod') as PlayMethod
  const theme = useTheme()
  const t = useI18n()
  const { width: winWidth, height: winHeight } = useWindowSize()
  const modalRef = useRef<ModalType>(null)

  const currentIcon = useMemo(() => MODE_INFO[togglePlayMethod]?.icon ?? 'list-loop', [togglePlayMethod])

  const handleShow = () => {
    modalRef.current?.setVisible(true)
  }

  const handleSelect = (mode: PlayMethod) => {
    if (mode != togglePlayMethod) updateSetting({ 'player.togglePlayMethod': mode })
    modalRef.current?.setVisible(false)
  }

  const cardWidth = Math.min(Math.max(winWidth * 0.32, 300), 460)
  const itemHeight = Math.max(Math.min(winHeight * 0.12, 68), 52)

  return (
    <>
      <TouchableOpacity
        activeOpacity={0.5}
        onPress={handleShow}
        style={{ width: size, height: size, borderRadius: size / 2, alignItems: 'center', justifyContent: 'center' }}
      >
        <Icon name={currentIcon} rawSize={iconSize ?? Math.round(size * 0.46)} color={theme['c-button-font']} />
      </TouchableOpacity>
      <Modal ref={modalRef} bgHide bgColor="rgba(0,0,0,0.45)">
        <View style={styles.mask}>
          <View
            style={{ ...styles.card, width: cardWidth, backgroundColor: theme['c-content-background'] }}
            onStartShouldSetResponder={() => true}
          >
            <Text size={18} color={theme['c-font']} style={styles.title}>{t('play_mode')}</Text>
            {
              MUSIC_TOGGLE_MODE_LIST.map(mode => {
                const info = MODE_INFO[mode]
                const active = mode == togglePlayMethod
                return (
                  <TouchableOpacity
                    key={mode}
                    activeOpacity={0.7}
                    style={{
                      ...styles.item,
                      height: itemHeight,
                      backgroundColor: active ? theme['c-primary-alpha-800'] : 'transparent',
                    }}
                    onPress={() => { handleSelect(mode) }}
                  >
                    <Icon name={info.icon} rawSize={24} color={active ? theme['c-primary'] : theme['c-font']} />
                    <Text size={18} color={active ? theme['c-primary'] : theme['c-font']} style={styles.itemText}>{t(info.label)}</Text>
                    {active ? <Icon name="checkbox-marked" rawSize={22} color={theme['c-primary']} /> : null}
                  </TouchableOpacity>
                )
              })
            }
          </View>
        </View>
      </Modal>
    </>
  )
})

const styles = StyleSheet.create({
  mask: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  card: {
    borderRadius: 16,
    paddingHorizontal: 18,
    paddingTop: 16,
    paddingBottom: 12,
    elevation: 8,
  },
  title: {
    marginBottom: 8,
    paddingLeft: 4,
  },
  item: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    borderRadius: 10,
    marginVertical: 3,
  },
  itemText: {
    flex: 1,
    marginLeft: 12,
  },
})
