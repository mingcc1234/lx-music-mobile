import { memo, useState, useEffect } from 'react'
import { StyleSheet, TextInput, View } from 'react-native'

import Section from '../components/Section'
import SubTitle from '../components/SubTitle'
import Button from '../components/Button'
import { sizeFormate } from '@/utils'

import { useI18n } from '@/lang'
import { useVersionDownloadProgressUpdated, useVersionInfo } from '@/store/version/hook'
import { useSettingValue } from '@/store/setting/hook'
import { useTheme } from '@/store/theme/hook'
import { updateSetting } from '@/core/common'
import { toast } from '@/utils/tools'
import { setSpText } from '@/utils/pixelRatio'
import Text from '@/components/common/Text'
import { checkUpdate, showModal } from '@/core/version'

const currentVer = process.versions.app
export default memo(() => {
  const t = useI18n()
  const theme = useTheme()
  const versionInfo = useVersionInfo()
  const updateUrl = useSettingValue('version.updateUrl')
  // const versionStatus = useVrsionUpdateStatus()
  const [title, setTitle] = useState('')
  const [tip, setTip] = useState('')
  const [urlText, setUrlText] = useState(updateUrl)
  const progress = useVersionDownloadProgressUpdated()
  const handleOpenVersionModal = () => {
    // setVersionInfo({ showModal: true })
    showModal()
  }

  useEffect(() => {
    setUrlText(updateUrl)
  }, [updateUrl])

  const handleSaveUpdateUrl = () => {
    let value = urlText.trim()
    if (value && !/^https?:\/\//i.test(value)) value = `http://${value}`
    if (value != updateUrl) {
      updateSetting({ 'version.updateUrl': value })
      setUrlText(value)
      toast(t('setting_version_update_url_saved'))
    }
    void checkUpdate()
  }

  useEffect(() => {
    if (versionInfo.isLatest) {
      setTitle(t('version_tip_latest'))
      setTip('')
    } else if (versionInfo.isUnknown) {
      setTitle(t('version_title_unknown'))
      setTip(t('version_tip_unknown'))
    } else {
      switch (versionInfo.status) {
        case 'downloading':
          setTitle(t('version_title_new'))
          setTip(t('version_btn_downloading', {
            total: sizeFormate(progress.total),
            current: sizeFormate(progress.current),
            progress: progress.total ? (progress.current / progress.total * 100).toFixed(2) : '0',
          }))
          break
        case 'downloaded':
          setTitle(t('version_title_update'))
          setTip('')
          break
        case 'checking':
          setTitle(t('version_title_checking'))
          setTip('')
          break
        case 'error':
          setTitle(t('version_title_failed'))
          setTip(t('version_tip_failed'))
          break
        // case 'idle':
        //   break
        default:
          setTitle(t('version_title_new'))
          setTip('')
          break
      }
    }
  }, [t, versionInfo, progress])

  return (
    <Section title={t('setting_version')}>
      <SubTitle title={title}>
        <View style={styles.desc}>
          <Text size={14}>{t('version_label_latest_ver')}{versionInfo.newVersion?.version}</Text>
          <Text size={14}>{t('version_label_current_ver')}{currentVer}</Text>
          {
            tip ? <Text size={14}>{tip}</Text> : null
          }
        </View>
        <View style={styles.btn}>
          <Button onPress={handleOpenVersionModal}>{t('setting_version_show_ver_modal')}</Button>
        </View>
      </SubTitle>
      <SubTitle title={t('setting_version_update_url')}>
        <Text size={13} color={theme['c-font-label']} style={styles.desc}>{t('setting_version_update_url_desc')}</Text>
        <TextInput
          value={urlText}
          autoCapitalize="none"
          autoCorrect={false}
          autoComplete="off"
          placeholder={t('setting_version_update_url_placeholder')}
          placeholderTextColor={theme['c-primary-dark-100-alpha-600']}
          selectionColor={theme['c-primary-light-100-alpha-300']}
          onChangeText={setUrlText}
          onSubmitEditing={handleSaveUpdateUrl}
          style={{
            ...styles.input,
            color: theme['c-font'],
            fontSize: setSpText(14),
            backgroundColor: theme['c-primary-input-background'],
          }}
        />
        <View style={styles.btn}>
          <Button onPress={handleSaveUpdateUrl}>{t('setting_version_update_url_save')}</Button>
        </View>
      </SubTitle>
    </Section>
  )
})

const styles = StyleSheet.create({
  desc: {
    marginBottom: 8,
  },
  input: {
    width: '100%',
    maxWidth: 360,
    height: 38,
    paddingHorizontal: 8,
    paddingVertical: 0,
    borderRadius: 4,
    marginBottom: 10,
  },
  btn: {
    flexDirection: 'row',
  },
})
