import { memo, useEffect, useState } from 'react'

import { Keyboard, StyleSheet, TextInput, View } from 'react-native'
import SubTitle from '../../components/SubTitle'
import Button from '@/components/common/Button'
import Text from '@/components/common/Text'
import { useTheme } from '@/store/theme/hook'
import { useI18n } from '@/lang'
import { toast } from '@/utils/tools'
import { sizeFormate } from '@/utils'
import { setSpText } from '@/utils/pixelRatio'
import { discoverApkReceivers, getPushApkInfo, uploadApkToCar, type PushedApkInfo } from '@/utils/nativeModules/car'

const APK_RECEIVE_PORT = 8766

interface CarTarget {
  host: string
  port: number
}

const parseCarTarget = (value: string): CarTarget | null => {
  const normalized = value.trim().replace(/^https?:\/\//i, '').split('/')[0]
  const matched = /^([a-zA-Z0-9.-]+)(?::(\d{1,5}))?$/.exec(normalized)
  if (!matched) return null
  const port = matched[2] ? parseInt(matched[2]) : APK_RECEIVE_PORT
  if (port < 1 || port > 65535) return null
  return { host: matched[1], port }
}

export default memo(() => {
  const t = useI18n()
  const theme = useTheme()
  const [address, setAddress] = useState('')
  const [busy, setBusy] = useState(false)
  const [statusText, setStatusText] = useState('')
  const [apkInfo, setApkInfo] = useState<PushedApkInfo | null>(null)

  useEffect(() => {
    void getPushApkInfo().then(setApkInfo)
  }, [])

  const handlePush = async() => {
    if (busy) return
    Keyboard.dismiss()
    let target = address.trim() ? parseCarTarget(address) : null
    if (address.trim() && !target) {
      toast(t('car_apk_push_invalid_address'), 'long')
      return
    }
    setBusy(true)
    setStatusText('')
    try {
      if (!target) {
        setStatusText(t('car_apk_push_searching'))
        const receivers = await discoverApkReceivers()
        if (!receivers.length) {
          toast(t('car_apk_push_not_found'), 'long')
          return
        }
        target = { host: receivers[0].ip, port: receivers[0].port }
        setAddress(`${target.host}:${target.port}`)
      }
      const targetAddress = `${target.host}:${target.port}`
      setStatusText(t('car_apk_push_uploading', { address: targetAddress }))
      const pushedInfo = await uploadApkToCar(target.host, target.port)
      if (!pushedInfo) throw new Error('APK upload failed')
      setApkInfo(pushedInfo)
      if (pushedInfo.versionName) {
        toast(t('car_apk_push_success_version', {
          version: pushedInfo.versionName,
          code: pushedInfo.versionCode,
        }), 'long')
      } else {
        toast(t('car_apk_push_success'), 'long')
      }
    } catch (err) {
      console.log(err)
      toast(t('car_apk_push_failed'), 'long')
    } finally {
      setBusy(false)
      setStatusText('')
    }
  }

  return (
    <SubTitle title={t('setting_car_apk_push')}>
      <Text size={13} color={theme['c-font-label']} style={styles.desc}>{t('setting_car_apk_push_desc')}</Text>
      {
        apkInfo
          ? (
              <Text size={13} color={theme['c-primary']} style={styles.currentVersion}>
                {t('car_apk_push_current_version', {
                  version: apkInfo.versionName || '-',
                  code: apkInfo.versionCode,
                  size: sizeFormate(apkInfo.size),
                })}
              </Text>
            )
          : null
      }
      <TextInput
        value={address}
        editable={!busy}
        autoCapitalize="none"
        autoCorrect={false}
        autoComplete="off"
        placeholder={t('car_apk_push_address_placeholder')}
        placeholderTextColor={theme['c-primary-dark-100-alpha-600']}
        selectionColor={theme['c-primary-light-100-alpha-300']}
        onChangeText={setAddress}
        onSubmitEditing={() => { void handlePush() }}
        style={{
          ...styles.input,
          color: theme['c-font'],
          fontSize: setSpText(14),
          backgroundColor: theme['c-primary-input-background'],
        }}
      />
      <View style={styles.btnWrap}>
        <Button
          disabled={busy}
          style={{ ...styles.btn, backgroundColor: theme['c-primary-background'] }}
          onPress={() => { void handlePush() }}
        >
          <Text size={15} color={theme['c-primary-font']}>{busy ? t('car_apk_push_busy') : t('car_apk_push_btn')}</Text>
        </Button>
      </View>
      {statusText ? <Text size={13} color={theme['c-primary']} style={styles.status}>{statusText}</Text> : null}
    </SubTitle>
  )
})

const styles = StyleSheet.create({
  desc: {
    marginBottom: 8,
  },
  currentVersion: {
    marginBottom: 8,
  },
  input: {
    width: 360,
    height: 38,
    paddingHorizontal: 8,
    paddingVertical: 0,
    borderRadius: 4,
    marginBottom: 10,
  },
  btnWrap: {
    flexDirection: 'row',
  },
  btn: {
    paddingHorizontal: 16,
    paddingVertical: 9,
    borderRadius: 6,
    alignItems: 'center',
    justifyContent: 'center',
  },
  status: {
    marginTop: 8,
  },
})
