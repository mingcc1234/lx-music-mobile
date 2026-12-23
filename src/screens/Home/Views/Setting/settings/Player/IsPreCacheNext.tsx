import { memo } from 'react'

import { View } from 'react-native'
import { createStyle } from '@/utils/tools'
import { useSettingValue } from '@/store/setting/hook'
import { useI18n } from '@/lang'
import { updateSetting } from '@/core/common'

import CheckBoxItem from '../../components/CheckBoxItem'

export default memo(() => {
  const t = useI18n()
  const preCacheNext = useSettingValue('player.preCacheNext')
  const setPreCacheNext = (preCacheNext: boolean) => {
    updateSetting({ 'player.preCacheNext': preCacheNext })
  }

  return (
    <View style={styles.content}>
      <CheckBoxItem check={preCacheNext} label={t('setting_play_pre_cache_next')} onChange={setPreCacheNext} />
    </View>
  )
})

const styles = createStyle({
  content: {
    marginTop: 5,
  },
})
