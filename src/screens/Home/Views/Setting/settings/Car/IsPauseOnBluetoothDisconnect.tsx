import { memo } from 'react'

import { View } from 'react-native'
import { createStyle } from '@/utils/tools'
import { useSettingValue } from '@/store/setting/hook'
import { useI18n } from '@/lang'
import { updateSetting } from '@/core/common'

import CheckBoxItem from '../../components/CheckBoxItem'

export default memo(() => {
  const t = useI18n()
  const pauseOnBluetoothDisconnect = useSettingValue('car.pauseOnBluetoothDisconnect')
  const setPauseOnBluetoothDisconnect = (pauseOnBluetoothDisconnect: boolean) => {
    updateSetting({ 'car.pauseOnBluetoothDisconnect': pauseOnBluetoothDisconnect })
  }

  return (
    <View style={styles.content}>
      <CheckBoxItem check={pauseOnBluetoothDisconnect} label={t('setting_car_pause_on_bluetooth_disconnect')} onChange={setPauseOnBluetoothDisconnect} />
    </View>
  )
})

const styles = createStyle({
  content: {
    marginTop: 5,
  },
})
