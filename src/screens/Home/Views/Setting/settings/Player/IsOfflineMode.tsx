import { memo } from 'react'

import { View } from 'react-native'
import { createStyle } from '@/utils/tools'
import { useSettingValue } from '@/store/setting/hook'
import { useI18n } from '@/lang'
import { updateSetting } from '@/core/common'

import CheckBoxItem from '../../components/CheckBoxItem'

export default memo(() => {
  const t = useI18n()
  const offlineMode = useSettingValue('player.offlineMode')
  const setOfflineMode = (offlineMode: boolean) => {
    updateSetting({ 'player.offlineMode': offlineMode })
  }

  return (
    <View style={styles.content}>
      <CheckBoxItem check={offlineMode} label={t('setting_play_offline_mode')} onChange={setOfflineMode} />
    </View>
  )
})

const styles = createStyle({
  content: {
    marginTop: 5,
  },
})
