import { memo, useCallback, useRef, useState } from 'react'
import { TouchableOpacity, View } from 'react-native'

import FileSelect, { type FileSelectType } from '@/components/common/FileSelect'
import Image from '@/components/common/Image'
import Text from '@/components/common/Text'
import { useI18n } from '@/lang'
import { useSettingValue } from '@/store/setting/hook'
import { useTheme } from '@/store/theme/hook'
import { updateSetting } from '@/core/common'
import { createStyle, toast } from '@/utils/tools'
import { BorderWidths } from '@/theme'
import { useUnmounted } from '@/utils/hooks'
import {
  copyFile,
  existsFile,
  extname,
  mkdir,
  privateStorageDirectoryPath,
  temporaryDirectoryPath,
  unlink,
} from '@/utils/fs'

const SUPPORTED_EXT = ['jpg', 'jpeg', 'png', 'webp']
const BG_IMAGE_DIR = `${privateStorageDirectoryPath}/theme_backgrounds`

export default memo(() => {
  const t = useI18n()
  const theme = useTheme()
  const bgImage = useSettingValue('theme.customBgImage')
  const fileSelectRef = useRef<FileSelectType>(null)
  const isUnmounted = useUnmounted()
  const [processing, setProcessing] = useState(false)

  const handleClear = useCallback(() => {
    const oldPath = bgImage
    updateSetting({ 'theme.customBgImage': '' })
    if (oldPath.startsWith(BG_IMAGE_DIR)) {
      void unlink(oldPath).catch(() => {})
    }
  }, [bgImage])

  const handleSelect = useCallback((path: string) => {
    if (processing) return
    setProcessing(true)
    const oldPath = bgImage
    void (async() => {
      let ext = extname(path).toLowerCase()
      if (!SUPPORTED_EXT.includes(ext)) ext = 'jpg'
      if (!await existsFile(BG_IMAGE_DIR)) await mkdir(BG_IMAGE_DIR)
      const targetPath = `${BG_IMAGE_DIR}/custom_bg_${Date.now()}.${ext}`
      await copyFile(path, targetPath)
      if (path.startsWith(temporaryDirectoryPath)) {
        void unlink(path).catch(() => {})
      }
      if (isUnmounted.current) {
        void unlink(targetPath).catch(() => {})
        return
      }
      updateSetting({ 'theme.customBgImage': targetPath })
      if (oldPath.startsWith(BG_IMAGE_DIR) && oldPath != targetPath) {
        void unlink(oldPath).catch(() => {})
      }
    })().catch((err) => {
      console.log('set custom bg image failed', err)
      if (!isUnmounted.current) toast(t('setting_basic_theme_custom_bg_set_failed'), 'long')
    }).finally(() => {
      if (!isUnmounted.current) setProcessing(false)
    })
  }, [bgImage, isUnmounted, processing, t])

  const handleShowSelectFile = useCallback(() => {
    fileSelectRef.current?.show({
      title: t('setting_basic_theme_custom_bg'),
      dirOnly: false,
      filter: SUPPORTED_EXT,
    }, (path) => {
      handleSelect(path)
    })
  }, [handleSelect, t])

  return (
    <View style={styles.content}>
      <View style={styles.header}>
        <Text size={14}>{t('setting_basic_theme_custom_bg')}</Text>
        <View style={styles.btns}>
          {
            bgImage
              ? (
                  <TouchableOpacity onPress={handleClear} disabled={processing}>
                    <Text size={13} color={theme['c-button-font']}>{t('setting_basic_theme_custom_bg_clear')}</Text>
                  </TouchableOpacity>
                )
              : null
          }
          <TouchableOpacity onPress={handleShowSelectFile} disabled={processing}>
            <Text size={13} color={theme['c-button-font']}>
              {t(bgImage ? 'setting_basic_theme_custom_bg_change' : 'setting_basic_theme_custom_bg_select')}
            </Text>
          </TouchableOpacity>
        </View>
      </View>
      {
        bgImage
          ? (
              <Image
                url={bgImage}
                cache={false}
                style={{ ...styles.preview, borderColor: theme['c-border-background'] }}
              />
            )
          : null
      }
      <FileSelect ref={fileSelectRef} />
    </View>
  )
})

const styles = createStyle({
  content: {
    marginTop: 5,
    marginBottom: 5,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 30,
  },
  btns: {
    flexDirection: 'row',
    gap: 15,
  },
  preview: {
    width: 160,
    height: 90,
    marginTop: 8,
    borderRadius: 4,
    borderWidth: BorderWidths.normal,
    borderStyle: 'dashed',
  },
})
