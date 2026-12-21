import { memo } from 'react'

import { View } from 'react-native'
import { createStyle } from '@/utils/tools'
import { useSettingValue } from '@/store/setting/hook'
import { useI18n } from '@/lang'
import { updateSetting } from '@/core/common'

import CheckBoxItem from '../../components/CheckBoxItem'

export default memo(() => {
  const t = useI18n()
  const resumePlayTime = useSettingValue('car.resumePlayTime')
  const setResumePlayTime = (resumePlayTime: boolean) => {
    updateSetting({ 'car.resumePlayTime': resumePlayTime })
  }

  return (
    <View style={styles.content}>
      <CheckBoxItem check={resumePlayTime} label={t('setting_car_resume_play_time')} onChange={setResumePlayTime} />
    </View>
  )
})

const styles = createStyle({
  content: {
    marginTop: 5,
  },
})
