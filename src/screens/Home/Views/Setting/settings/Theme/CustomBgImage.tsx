import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { PanResponder, TouchableOpacity, View, type GestureResponderEvent, type LayoutChangeEvent } from 'react-native'

import FileSelect, { type FileSelectType } from '@/components/common/FileSelect'
import Image from '@/components/common/Image'
import Slider from '@/components/common/Slider'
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
const SCALE_MIN = 1
const SCALE_MAX = 3
const OFFSET_MIN = -1
const OFFSET_MAX = 1

interface BgImageAdjust {
  scale: number
  offsetX: number
  offsetY: number
}

const DEFAULT_ADJUST: BgImageAdjust = { scale: 1, offsetX: 0, offsetY: 0 }

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value))

const getTouchDistance = (evt: GestureResponderEvent) => {
  const touches = evt.nativeEvent.touches
  if (touches.length < 2) return 0
  const dx = touches[0].pageX - touches[1].pageX
  const dy = touches[0].pageY - touches[1].pageY
  return Math.sqrt(dx * dx + dy * dy)
}

export default memo(() => {
  const t = useI18n()
  const theme = useTheme()
  const bgImage = useSettingValue('theme.customBgImage')
  const bgScale = useSettingValue('theme.customBgImageScale')
  const bgOffsetX = useSettingValue('theme.customBgImageOffsetX')
  const bgOffsetY = useSettingValue('theme.customBgImageOffsetY')
  const fileSelectRef = useRef<FileSelectType>(null)
  const isUnmounted = useUnmounted()
  const [processing, setProcessing] = useState(false)

  const [draft, updateDraft] = useState<BgImageAdjust>({ scale: bgScale, offsetX: bgOffsetX, offsetY: bgOffsetY })
  const draftRef = useRef<BgImageAdjust>(draft)
  const setDraft = useCallback((next: BgImageAdjust) => {
    draftRef.current = next
    updateDraft(next)
  }, [])

  useEffect(() => {
    setDraft({ scale: bgScale, offsetX: bgOffsetX, offsetY: bgOffsetY })
  }, [bgScale, bgOffsetX, bgOffsetY, setDraft])

  const layoutRef = useRef({ width: 0, height: 0 })
  const [previewSize, setPreviewSize] = useState({ width: 0, height: 0 })
  const handlePreviewLayout = useCallback((e: LayoutChangeEvent) => {
    const { width, height } = e.nativeEvent.layout
    layoutRef.current = { width, height }
    setPreviewSize(prev => prev.width === width && prev.height === height ? prev : { width, height })
  }, [])

  // 实时把调整后的参数写入设置，让背景图在拖动/缩放过程中同步生效
  const persistAdjust = useCallback((next: BgImageAdjust) => {
    updateSetting({
      'theme.customBgImageScale': Number(next.scale.toFixed(2)),
      'theme.customBgImageOffsetX': Number(next.offsetX.toFixed(3)),
      'theme.customBgImageOffsetY': Number(next.offsetY.toFixed(3)),
    })
  }, [])

  const dragBaseRef = useRef({ offsetX: 0, offsetY: 0, gestureDx: 0, gestureDy: 0 })
  const pinchRef = useRef<{ distance: number, scale: number } | null>(null)
  const touchCountRef = useRef(0)
  const panResponder = useMemo(() => PanResponder.create({
    onStartShouldSetPanResponder: () => true,
    onMoveShouldSetPanResponder: () => true,
    onPanResponderGrant: (evt, gestureState) => {
      touchCountRef.current = evt.nativeEvent.touches.length
      dragBaseRef.current = {
        offsetX: draftRef.current.offsetX,
        offsetY: draftRef.current.offsetY,
        gestureDx: gestureState.dx,
        gestureDy: gestureState.dy,
      }
      pinchRef.current = touchCountRef.current >= 2
        ? { distance: getTouchDistance(evt), scale: draftRef.current.scale }
        : null
    },
    onPanResponderMove: (evt, gestureState) => {
      const touches = evt.nativeEvent.touches
      if (touches.length >= 2) {
        if (touchCountRef.current !== 2 || !pinchRef.current) {
          touchCountRef.current = 2
          pinchRef.current = { distance: getTouchDistance(evt), scale: draftRef.current.scale }
          return
        }
        const distance = getTouchDistance(evt)
        if (!pinchRef.current.distance || !distance) return
        const scale = Number(clamp(pinchRef.current.scale * (distance / pinchRef.current.distance), SCALE_MIN, SCALE_MAX).toFixed(2))
        if (scale === draftRef.current.scale) return
        const next = { ...draftRef.current, scale }
        setDraft(next)
        persistAdjust(next)
        return
      }
      if (!touches.length) return
      const { width, height } = layoutRef.current
      if (!width || !height) return
      if (touchCountRef.current !== 1 || !dragBaseRef.current) {
        touchCountRef.current = 1
        pinchRef.current = null
        dragBaseRef.current = {
          offsetX: draftRef.current.offsetX,
          offsetY: draftRef.current.offsetY,
          gestureDx: gestureState.dx,
          gestureDy: gestureState.dy,
        }
      }
      const base = dragBaseRef.current
      const offsetX = clamp(base.offsetX + (gestureState.dx - base.gestureDx) / width, OFFSET_MIN, OFFSET_MAX)
      const offsetY = clamp(base.offsetY + (gestureState.dy - base.gestureDy) / height, OFFSET_MIN, OFFSET_MAX)
      if (offsetX === draftRef.current.offsetX && offsetY === draftRef.current.offsetY) return
      const next = { ...draftRef.current, offsetX, offsetY }
      setDraft(next)
      persistAdjust(next)
    },
    onPanResponderRelease: () => {
      touchCountRef.current = 0
      pinchRef.current = null
      persistAdjust(draftRef.current)
    },
    onPanResponderTerminate: () => {
      touchCountRef.current = 0
      pinchRef.current = null
      persistAdjust(draftRef.current)
    },
    onPanResponderTerminationRequest: () => false,
  }), [persistAdjust, setDraft])

  const previewTransform = useMemo(() => [
    { translateX: draft.offsetX * previewSize.width },
    { translateY: draft.offsetY * previewSize.height },
    { scale: draft.scale },
  ], [draft, previewSize])

  const handleScaleChange = useCallback((value: number) => {
    const scale = Number(value.toFixed(2))
    const next = { ...draftRef.current, scale }
    setDraft(next)
    persistAdjust(next)
  }, [persistAdjust, setDraft])
  const handleOffsetXChange = useCallback((value: number) => {
    const offsetX = Number(value.toFixed(3))
    const next = { ...draftRef.current, offsetX }
    setDraft(next)
    persistAdjust(next)
  }, [persistAdjust, setDraft])
  const handleOffsetYChange = useCallback((value: number) => {
    const offsetY = Number(value.toFixed(3))
    const next = { ...draftRef.current, offsetY }
    setDraft(next)
    persistAdjust(next)
  }, [persistAdjust, setDraft])

  const handleResetAdjust = useCallback(() => {
    setDraft(DEFAULT_ADJUST)
    updateSetting({
      'theme.customBgImageScale': DEFAULT_ADJUST.scale,
      'theme.customBgImageOffsetX': DEFAULT_ADJUST.offsetX,
      'theme.customBgImageOffsetY': DEFAULT_ADJUST.offsetY,
    })
  }, [setDraft])

  const handleClear = useCallback(() => {
    const oldPath = bgImage
    setDraft(DEFAULT_ADJUST)
    updateSetting({
      'theme.customBgImage': '',
      'theme.customBgImageScale': DEFAULT_ADJUST.scale,
      'theme.customBgImageOffsetX': DEFAULT_ADJUST.offsetX,
      'theme.customBgImageOffsetY': DEFAULT_ADJUST.offsetY,
    })
    if (oldPath.startsWith(BG_IMAGE_DIR)) {
      void unlink(oldPath).catch(() => {})
    }
  }, [bgImage, setDraft])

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
      setDraft(DEFAULT_ADJUST)
      updateSetting({
        'theme.customBgImage': targetPath,
        'theme.customBgImageScale': DEFAULT_ADJUST.scale,
        'theme.customBgImageOffsetX': DEFAULT_ADJUST.offsetX,
        'theme.customBgImageOffsetY': DEFAULT_ADJUST.offsetY,
      })
      if (oldPath.startsWith(BG_IMAGE_DIR) && oldPath != targetPath) {
        void unlink(oldPath).catch(() => {})
      }
    })().catch((err) => {
      console.log('set custom bg image failed', err)
      if (!isUnmounted.current) toast(t('setting_basic_theme_custom_bg_set_failed'), 'long')
    }).finally(() => {
      if (!isUnmounted.current) setProcessing(false)
    })
  }, [bgImage, isUnmounted, processing, setDraft, t])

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
              <>
                <View
                  style={{ ...styles.preview, borderColor: theme['c-border-background'] }}
                  onLayout={handlePreviewLayout}
                  {...panResponder.panHandlers}
                >
                  <Image
                    url={bgImage}
                    cache={false}
                    style={[styles.previewImage, { transform: previewTransform }]}
                  />
                </View>
                <Text size={11} color={theme['c-font-label']} style={styles.tip}>
                  {t('setting_basic_theme_custom_bg_drag_tip')}
                </Text>
                <View style={styles.controls}>
                  <View style={styles.controlRow}>
                    <Text style={styles.controlLabel} size={12} color={theme['c-font-label']}>
                      {t('setting_basic_theme_custom_bg_scale')}
                    </Text>
                    <View style={styles.sliderWrap}>
                      <Slider
                        value={bgScale}
                        minimumValue={SCALE_MIN}
                        maximumValue={SCALE_MAX}
                        step={0.01}
                        onValueChange={handleScaleChange}
                      />
                    </View>
                    <Text style={styles.controlValue} size={12} color={theme['c-font-label']}>
                      {draft.scale.toFixed(2)}x
                    </Text>
                  </View>
                  <View style={styles.controlRow}>
                    <Text style={styles.controlLabel} size={12} color={theme['c-font-label']}>
                      {t('setting_basic_theme_custom_bg_offset_x')}
                    </Text>
                    <View style={styles.sliderWrap}>
                      <Slider
                        value={bgOffsetX}
                        minimumValue={OFFSET_MIN}
                        maximumValue={OFFSET_MAX}
                        step={0.01}
                        onValueChange={handleOffsetXChange}
                      />
                    </View>
                    <Text style={styles.controlValue} size={12} color={theme['c-font-label']}>
                      {Math.round(draft.offsetX * 100)}%
                    </Text>
                  </View>
                  <View style={styles.controlRow}>
                    <Text style={styles.controlLabel} size={12} color={theme['c-font-label']}>
                      {t('setting_basic_theme_custom_bg_offset_y')}
                    </Text>
                    <View style={styles.sliderWrap}>
                      <Slider
                        value={bgOffsetY}
                        minimumValue={OFFSET_MIN}
                        maximumValue={OFFSET_MAX}
                        step={0.01}
                        onValueChange={handleOffsetYChange}
                      />
                    </View>
                    <Text style={styles.controlValue} size={12} color={theme['c-font-label']}>
                      {Math.round(draft.offsetY * 100)}%
                    </Text>
                  </View>
                  <TouchableOpacity onPress={handleResetAdjust} style={styles.resetBtn}>
                    <Text size={12} color={theme['c-button-font']}>
                      {t('setting_basic_theme_custom_bg_reset')}
                    </Text>
                  </TouchableOpacity>
                </View>
              </>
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
    width: 240,
    height: 135,
    alignSelf: 'center',
    marginTop: 8,
    borderRadius: 4,
    borderWidth: BorderWidths.normal,
    borderStyle: 'dashed',
    overflow: 'hidden',
  },
  previewImage: {
    width: '100%',
    height: '100%',
  },
  tip: {
    marginTop: 4,
  },
  controls: {
    marginTop: 4,
  },
  controlRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  controlLabel: {
    width: 64,
  },
  sliderWrap: {
    flex: 1,
  },
  controlValue: {
    width: 48,
    textAlign: 'right',
  },
  resetBtn: {
    alignSelf: 'flex-end',
    paddingTop: 2,
    paddingBottom: 2,
  },
})
