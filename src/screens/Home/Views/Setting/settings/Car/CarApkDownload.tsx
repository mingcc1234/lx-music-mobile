import { memo, useState } from 'react'

import { StyleSheet, View } from 'react-native'
import SubTitle from '../../components/SubTitle'
import Button from '@/components/common/Button'
import Text from '@/components/common/Text'
import { useTheme } from '@/store/theme/hook'
import { useI18n } from '@/lang'
import { toast } from '@/utils/tools'
import { sizeFormate } from '@/utils'
import { discoverApkShareServers } from '@/utils/nativeModules/car'
import { downloadFile, temporaryDirectoryPath } from '@/utils/fs'
import { installApk } from '@/utils/nativeModules/utils'
import { APP_PROVIDER_NAME } from '@/config/constant'

export default memo(() => {
  const t = useI18n()
  const theme = useTheme()
  const [busy, setBusy] = useState(false)
  const [statusText, setStatusText] = useState('')

  const handleDownload = async() => {
    if (busy) return
    setBusy(true)
    setStatusText(t('car_apk_download_searching'))
    try {
      const servers = await discoverApkShareServers()
      if (!servers.length) {
        setBusy(false)
        setStatusText('')
        toast(t('car_apk_download_not_found'), 'long')
        return
      }
      servers.sort((a, b) => b.versionCode - a.versionCode)
      const server = servers[0]
      const savePath = `${temporaryDirectoryPath}/lx-music-mobile.apk`
      setStatusText(t('car_apk_download_downloading', { progress: '0%' }))
      await new Promise<void>((resolve, reject) => {
        let lastPercent = -1
        const { promise } = downloadFile(`http://${server.ip}:${server.port}/app.apk`, savePath, {
          progressInterval: 500,
          connectionTimeout: 20000,
          readTimeout: 30000,
          begin({ contentLength }) {
            setStatusText(t('car_apk_download_downloading', {
              progress: `0% (${sizeFormate(0)}/${sizeFormate(contentLength || 0)})`,
            }))
          },
          progress({ contentLength, bytesWritten }) {
            const total = contentLength || 0
            const percent = total ? Math.min(Math.floor(bytesWritten / total * 100), 100) : 0
            if (total && percent == lastPercent) return
            lastPercent = percent
            setStatusText(t('car_apk_download_downloading', {
              progress: total
                ? `${percent}% (${sizeFormate(bytesWritten)}/${sizeFormate(total)})`
                : sizeFormate(bytesWritten),
            }))
          },
        })
        promise.then(() => { resolve() }).catch((err: unknown) => { reject(err) })
      })
      setStatusText(t('car_apk_download_installing'))
      await installApk(savePath, APP_PROVIDER_NAME)
      toast(t('car_apk_download_install_tip'))
      setBusy(false)
      setStatusText('')
    } catch (err) {
      console.log(err)
      setBusy(false)
      setStatusText('')
      toast(t('car_apk_download_failed'), 'long')
    }
  }

  return (
    <SubTitle title={t('setting_car_apk_download')}>
      <Text size={13} color={theme['c-font-label']} style={styles.desc}>{t('setting_car_apk_download_desc')}</Text>
      <View style={styles.btnWrap}>
        <Button
          disabled={busy}
          style={{ ...styles.btn, backgroundColor: theme['c-primary-background'] }}
          onPress={() => { void handleDownload() }}
        >
          <Text size={15} color={theme['c-primary-font']}>{busy ? t('car_apk_download_busy') : t('car_apk_download_btn')}</Text>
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
