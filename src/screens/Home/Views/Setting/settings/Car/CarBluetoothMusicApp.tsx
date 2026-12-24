import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'

import { ScrollView, StyleSheet, TextInput, TouchableOpacity, View } from 'react-native'
import SubTitle from '../../components/SubTitle'
import Button from '@/components/common/Button'
import Text from '@/components/common/Text'
import Dialog, { type DialogType } from '@/components/common/Dialog'
import { useTheme } from '@/store/theme/hook'
import { useSettingValue } from '@/store/setting/hook'
import { updateSetting } from '@/core/common'
import { useI18n } from '@/lang'
import { setSpText } from '@/utils/pixelRatio'
import {
  getAppActivities,
  getInstalledApps,
  type AppActivityInfo,
  type InstalledAppInfo,
} from '@/utils/nativeModules/car'

const getPageLabel = (label: string | undefined, name: string) => {
  if (label) return label
  return name.split('.').pop() ?? name
}

export default memo(() => {
  const t = useI18n()
  const theme = useTheme()
  const selectedPackage = useSettingValue('car.bluetoothMusicApp')
  const selectedActivity = useSettingValue('car.bluetoothMusicActivity')
  const dialogRef = useRef<DialogType>(null)
  const [visible, setVisible] = useState(false)
  const [apps, setApps] = useState<InstalledAppInfo[]>([])
  const [loading, setLoading] = useState(false)
  const [keyword, setKeyword] = useState('')
  const [pageTarget, setPageTarget] = useState<InstalledAppInfo | null>(null)
  const [pages, setPages] = useState<AppActivityInfo[]>([])
  const [pagesLoading, setPagesLoading] = useState(false)
  const [selectedActivityLabel, setSelectedActivityLabel] = useState('')

  const loadApps = useCallback(() => {
    setLoading(true)
    void getInstalledApps().then((list) => {
      setApps(list)
      setLoading(false)
    })
  }, [])

  useEffect(() => {
    if (!selectedPackage || apps.length) return
    void getInstalledApps().then(setApps)
  }, [selectedPackage, apps.length])

  useEffect(() => {
    if (!selectedPackage || !selectedActivity) {
      setSelectedActivityLabel('')
      return
    }
    let cancelled = false
    void getAppActivities(selectedPackage).then((list) => {
      if (cancelled) return
      const page = list.find(item => item.name === selectedActivity)
      setSelectedActivityLabel(getPageLabel(page?.label, selectedActivity))
    })
    return () => {
      cancelled = true
    }
  }, [selectedPackage, selectedActivity])

  const handleShow = useCallback(() => {
    setKeyword('')
    setPageTarget(null)
    setPages([])
    loadApps()
    if (visible) {
      dialogRef.current?.setVisible(true)
      return
    }
    setVisible(true)
    requestAnimationFrame(() => {
      dialogRef.current?.setVisible(true)
    })
  }, [loadApps, visible])

  const handleSelectAuto = useCallback(() => {
    updateSetting({ 'car.bluetoothMusicApp': '', 'car.bluetoothMusicActivity': '' })
    setSelectedActivityLabel('')
    setPageTarget(null)
    dialogRef.current?.setVisible(false)
  }, [])

  const handleSelectApp = useCallback((app: InstalledAppInfo) => {
    setKeyword('')
    setPageTarget(app)
    setPages([])
    setPagesLoading(true)
    void getAppActivities(app.packageName).then((list) => {
      setPages(list)
      setPagesLoading(false)
    })
  }, [])

  const handleSelectPage = useCallback((activityName: string) => {
    if (!pageTarget) return
    updateSetting({
      'car.bluetoothMusicApp': pageTarget.packageName,
      'car.bluetoothMusicActivity': activityName,
    })
    if (activityName) {
      const page = pages.find(item => item.name === activityName)
      setSelectedActivityLabel(getPageLabel(page?.label, activityName))
    } else {
      setSelectedActivityLabel('')
    }
    setPageTarget(null)
    dialogRef.current?.setVisible(false)
  }, [pageTarget, pages])

  const selectedApp = useMemo(() => apps.find(app => app.packageName === selectedPackage), [apps, selectedPackage])
  const currentText = selectedPackage
    ? (selectedApp?.label ? `${selectedApp.label}（${selectedPackage}）` : selectedPackage)
    : t('setting_car_bluetooth_music_app_auto')

  const filteredApps = useMemo(() => {
    const kw = keyword.trim().toLowerCase()
    if (!kw) return apps
    return apps.filter(app => app.label.toLowerCase().includes(kw) || app.packageName.toLowerCase().includes(kw))
  }, [apps, keyword])

  const filteredPages = useMemo(() => {
    const kw = keyword.trim().toLowerCase()
    if (!kw) return pages
    return pages.filter(page => page.label.toLowerCase().includes(kw) || page.name.toLowerCase().includes(kw))
  }, [pages, keyword])

  const dialogTitle = pageTarget
    ? `${pageTarget.label} · ${t('setting_car_bluetooth_music_app_page_title')}`
    : t('setting_car_bluetooth_music_app_picker')

  const handleClose = useCallback(() => {
    setPageTarget(null)
    dialogRef.current?.setVisible(false)
  }, [])

  return (
    <SubTitle title={t('setting_car_bluetooth_music_app')}>
      <Text size={13} color={theme['c-font-label']} style={styles.desc}>{t('setting_car_bluetooth_music_app_desc')}</Text>
      <Text size={13} color={theme['c-primary']} style={styles.current}>
        {t('setting_car_bluetooth_music_app_current', { app: currentText })}
      </Text>
      {
        selectedPackage && selectedActivity
          ? (
              <Text size={13} color={theme['c-primary']} style={styles.current}>
                {t('setting_car_bluetooth_music_app_current_page', { page: selectedActivityLabel || selectedActivity })}
              </Text>
            )
          : null
      }
      <View style={styles.btnWrap}>
        <Button
          style={{ ...styles.btn, backgroundColor: theme['c-primary-background'] }}
          onPress={handleShow}
        >
          <Text size={15} color={theme['c-primary-font']}>{t('setting_car_bluetooth_music_app_btn')}</Text>
        </Button>
      </View>
      {
        visible
          ? (
              <Dialog ref={dialogRef} title={dialogTitle} height="80%">
                <View style={styles.searchWrap}>
                  <TextInput
                    value={keyword}
                    autoCapitalize="none"
                    autoCorrect={false}
                    autoComplete="off"
                    placeholder={pageTarget ? t('setting_car_bluetooth_music_app_page_search') : t('setting_car_bluetooth_music_app_search')}
                    placeholderTextColor={theme['c-primary-dark-100-alpha-600']}
                    selectionColor={theme['c-primary-light-100-alpha-300']}
                    onChangeText={setKeyword}
                    style={{
                      ...styles.searchInput,
                      color: theme['c-font'],
                      fontSize: setSpText(14),
                      backgroundColor: theme['c-primary-input-background'],
                    }}
                  />
                </View>
                <ScrollView style={styles.list} keyboardShouldPersistTaps="handled">
                  {
                    pageTarget
                      ? (
                          <>
                            <TouchableOpacity
                              activeOpacity={0.6}
                              onPress={() => {
                                setPageTarget(null)
                                setKeyword('')
                              }}
                              style={styles.item}
                            >
                              <Text size={14} color={theme['c-primary']}>
                                {t('setting_car_bluetooth_music_app_page_back')}
                              </Text>
                            </TouchableOpacity>
                            <TouchableOpacity activeOpacity={0.6} onPress={() => { handleSelectPage('') }} style={styles.item}>
                              <View style={styles.itemTextWrap}>
                                <Text size={14} color={selectedActivity ? theme['c-font'] : theme['c-primary']}>
                                  {t('setting_car_bluetooth_music_app_page_auto')}
                                </Text>
                                <Text size={11} color={theme['c-font-label']} style={styles.itemSub}>
                                  {t('setting_car_bluetooth_music_app_page_auto_desc')}
                                </Text>
                              </View>
                              {selectedActivity ? null : <Text size={14} color={theme['c-primary']}>✓</Text>}
                            </TouchableOpacity>
                            {
                              pagesLoading
                                ? <Text size={13} color={theme['c-font-label']} style={styles.emptyText}>{t('setting_car_bluetooth_music_app_page_loading')}</Text>
                                : filteredPages.length
                                  ? filteredPages.map(page => {
                                    const selected = selectedActivity === page.name && selectedPackage === pageTarget.packageName
                                    return (
                                        <TouchableOpacity
                                          key={page.name}
                                          activeOpacity={0.6}
                                          onPress={() => { handleSelectPage(page.name) }}
                                          style={styles.item}
                                        >
                                          <View style={styles.itemTextWrap}>
                                            <Text
                                              size={14}
                                              color={selected ? theme['c-primary'] : theme['c-font']}
                                              numberOfLines={1}
                                            >
                                              {page.label}
                                            </Text>
                                            <Text size={11} color={theme['c-font-label']} numberOfLines={1} style={styles.itemSub}>
                                              {page.name}
                                            </Text>
                                          </View>
                                          {selected ? <Text size={14} color={theme['c-primary']}>✓</Text> : null}
                                        </TouchableOpacity>
                                    )
                                  })
                                  : <Text size={13} color={theme['c-font-label']} style={styles.emptyText}>{t('setting_car_bluetooth_music_app_page_empty')}</Text>
                            }
                          </>
                        )
                      : (
                          <>
                            <TouchableOpacity activeOpacity={0.6} onPress={handleSelectAuto} style={styles.item}>
                              <View style={styles.itemTextWrap}>
                                <Text size={14} color={selectedPackage ? theme['c-font'] : theme['c-primary']}>
                                  {t('setting_car_bluetooth_music_app_auto')}
                                </Text>
                                <Text size={11} color={theme['c-font-label']} style={styles.itemSub}>
                                  {t('setting_car_bluetooth_music_app_auto_desc')}
                                </Text>
                              </View>
                              {selectedPackage ? null : <Text size={14} color={theme['c-primary']}>✓</Text>}
                            </TouchableOpacity>
                            {
                              loading && !apps.length
                                ? <Text size={13} color={theme['c-font-label']} style={styles.emptyText}>{t('setting_car_bluetooth_music_app_loading')}</Text>
                                : filteredApps.length
                                  ? filteredApps.map(app => (
                                      <TouchableOpacity
                                        key={app.packageName}
                                        activeOpacity={0.6}
                                        onPress={() => { handleSelectApp(app) }}
                                        style={styles.item}
                                      >
                                        <View style={styles.itemTextWrap}>
                                          <Text
                                            size={14}
                                            color={selectedPackage === app.packageName ? theme['c-primary'] : theme['c-font']}
                                            numberOfLines={1}
                                          >
                                            {app.label}
                                          </Text>
                                          <Text size={11} color={theme['c-font-label']} numberOfLines={1} style={styles.itemSub}>
                                            {app.packageName}
                                          </Text>
                                        </View>
                                        {selectedPackage === app.packageName ? <Text size={14} color={theme['c-primary']}>✓</Text> : null}
                                      </TouchableOpacity>
                                  ))
                                  : <Text size={13} color={theme['c-font-label']} style={styles.emptyText}>{t('setting_car_bluetooth_music_app_empty')}</Text>
                            }
                          </>
                        )
                  }
                </ScrollView>
                <View style={styles.btns}>
                  <Button
                    style={{ ...styles.btn, backgroundColor: theme['c-button-background'] }}
                    onPress={handleClose}
                  >
                    <Text size={14} color={theme['c-button-font']}>{t('close')}</Text>
                  </Button>
                </View>
              </Dialog>
            )
          : null
      }
    </SubTitle>
  )
})

const styles = StyleSheet.create({
  desc: {
    marginBottom: 8,
  },
  current: {
    marginBottom: 8,
  },
  btnWrap: {
    flexDirection: 'row',
    marginBottom: 8,
  },
  btn: {
    paddingHorizontal: 16,
    paddingVertical: 9,
    borderRadius: 6,
    alignItems: 'center',
    justifyContent: 'center',
  },
  searchWrap: {
    paddingHorizontal: 12,
    paddingTop: 10,
    paddingBottom: 6,
  },
  searchInput: {
    width: '100%',
    height: 36,
    paddingHorizontal: 8,
    paddingVertical: 0,
    borderRadius: 4,
  },
  list: {
    flex: 1,
    paddingHorizontal: 12,
  },
  item: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 9,
    paddingHorizontal: 4,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: 'rgba(128,128,128,0.25)',
  },
  itemTextWrap: {
    flex: 1,
    minWidth: 0,
    marginRight: 8,
  },
  itemSub: {
    marginTop: 2,
  },
  emptyText: {
    paddingVertical: 16,
    textAlign: 'center',
  },
  btns: {
    flexDirection: 'row',
    justifyContent: 'center',
    paddingVertical: 10,
    paddingHorizontal: 12,
  },
})
