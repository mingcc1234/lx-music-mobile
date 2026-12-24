import { forwardRef, useImperativeHandle, useMemo, useRef, useState } from 'react'
import { ScrollView, TextInput, TouchableOpacity, View } from 'react-native'
import Dialog, { type DialogType } from '@/components/common/Dialog'
import Text from '@/components/common/Text'
import Button from '@/components/common/Button'
import { useTheme } from '@/store/theme/hook'
import { useI18n } from '@/lang'
import { clipboardReadText, clipboardWriteText, createStyle, toast } from '@/utils/tools'
import { LIST_IDS } from '@/config/constant'
import { createUserList } from '@/core/list'
import listState from '@/store/list/state'
import { useMyList } from '@/store/list/hook'
import {
  importSongNamesToList,
  parseClipboardSongNames,
  type ImportSongNamesResult,
  type ParsedSongName,
  type PreferVersion,
} from '@/core/importSongNames'

export interface ImportClipboardMusicType {
  show: (defaultListId?: string) => void
}

interface ImportDialogType {
  show: (defaultListId?: string) => void
}

const ImportDialog = forwardRef<ImportDialogType, {}>((props, ref) => {
  const dialogRef = useRef<DialogType>(null)
  const theme = useTheme()
  const t = useI18n()
  const myLists = useMyList()
  const folders = useMemo(() => {
    return myLists.filter(list => list.id === LIST_IDS.LOVE || (list.id !== LIST_IDS.DEFAULT && list.id !== LIST_IDS.TEMP))
  }, [myLists])
  const [names, setNames] = useState<ParsedSongName[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [selectedId, setSelectedId] = useState<string>(LIST_IDS.LOVE)
  const [newName, setNewName] = useState('')
  const [importing, setImporting] = useState(false)
  const [preferVersion, setPreferVersion] = useState<PreferVersion>('original')
  const [progress, setProgress] = useState<{ done: number, total: number } | null>(null)
  const [result, setResult] = useState<ImportSongNamesResult | null>(null)
  const [notFoundList, setNotFoundList] = useState<string[]>([])
  const showSeqRef = useRef(0)

  useImperativeHandle(ref, () => ({
    show(defaultListId) {
      const seq = ++showSeqRef.current
      setNames([])
      setError('')
      setLoading(true)
      setImporting(false)
      setPreferVersion('original')
      setProgress(null)
      setResult(null)
      setNotFoundList([])
      setNewName('')
      const isFolder = !!defaultListId && (defaultListId === LIST_IDS.LOVE || listState.userList.some(list => list.id === defaultListId))
      setSelectedId(isFolder && defaultListId ? defaultListId : LIST_IDS.LOVE)
      dialogRef.current?.setVisible(true)
      void clipboardReadText().then((text) => {
        if (seq !== showSeqRef.current) return
        const parsed = parseClipboardSongNames(text)
        setNames(parsed)
        setLoading(false)
        if (!parsed.length) setError(t('list_import_copy_names_empty'))
      }).catch((err) => {
        console.log(err)
        if (seq !== showSeqRef.current) return
        setLoading(false)
        setError(t('list_import_copy_names_clipboard_error'))
      })
    },
  }))

  const handleClose = () => {
    if (importing) return
    dialogRef.current?.setVisible(false)
  }

  const handleCreateFolder = () => {
    if (importing) return
    const name = newName.trim().slice(0, 100)
    if (!name) return
    const exists = listState.userList.find(list => list.name === name)
    if (exists) {
      setSelectedId(exists.id)
      setNewName('')
      toast(t('list_import_copy_names_folder_exists'))
      return
    }
    const now = Date.now()
    const id = `userlist_${now}`
    void createUserList(listState.userList.length, [{ id, name, locationUpdateTime: now }]).then(() => {
      setSelectedId(id)
      setNewName('')
      toast(t('list_import_copy_names_folder_created', { name }))
    }).catch(() => {
      toast(t('list_import_copy_names_failed'))
    })
  }

  const handleImport = () => {
    if (importing || !names.length) return
    setImporting(true)
    setError('')
    setNotFoundList([])
    setProgress({ done: 0, total: names.length })
    void importSongNamesToList(selectedId, names, {
      preferVersion,
      onProgress: (done, total) => {
        setProgress({ done, total })
      },
    }).then((res) => {
      setImporting(false)
      setResult(res)
      setNotFoundList(res.notFoundList)
    }).catch((err) => {
      console.log(err)
      setImporting(false)
      setError(t('list_import_copy_names_failed'))
    })
  }

  const handleCopyNotFound = () => {
    if (!notFoundList.length) return
    clipboardWriteText(notFoundList.join('\n'))
    toast(t('copy_name_tip'))
  }

  const preferOptions: Array<{ value: PreferVersion, label: string }> = [
    { value: 'original', label: t('list_import_copy_names_prefer_original') },
    { value: 'instrumental', label: t('list_import_copy_names_prefer_instrumental') },
    { value: 'any', label: t('list_import_copy_names_prefer_any') },
  ]

  const showFolders = !loading && !result && names.length > 0
  const showCloseOnly = result != null || names.length == 0

  return (
    <Dialog
      ref={dialogRef}
      title={t('list_import_copy_names_title')}
      closeBtn={false}
      bgHide={!importing}
      keyHide={!importing}
    >
      <View style={styles.main}>
        <ScrollView style={styles.content} keyboardShouldPersistTaps="always">
          {loading
            ? <Text color={theme['c-font-label']} style={styles.message}>{t('list_import_copy_names_loading')}</Text>
            : null}
          {error
            ? <Text color={theme['c-font-label']} style={styles.message}>{error}</Text>
            : null}
          {result
            ? (
                <>
                  <Text color={theme['c-font']} style={styles.message}>
                    {t('list_import_copy_names_result', { added: result.added, existed: result.existed, notFound: result.notFound })}
                  </Text>
                  {notFoundList.length
                    ? (
                        <Button
                          style={{ ...styles.copyNotFoundBtn, backgroundColor: theme['c-button-background'] }}
                          onPress={handleCopyNotFound}
                        >
                          <Text color={theme['c-button-font']} size={13}>{t('list_import_copy_names_copy_not_found')}</Text>
                        </Button>
                      )
                    : null}
                </>
              )
            : null}
          {showFolders
            ? (
                <>
                  <Text color={theme['c-font']} style={styles.desc}>{t('list_import_copy_names_desc', { total: names.length })}</Text>
                  <Text color={theme['c-font-label']} style={styles.label}>{t('list_import_copy_names_prefer_label')}</Text>
                  <View style={styles.preferRow}>
                    {
                      preferOptions.map(option => {
                        const selected = option.value === preferVersion
                        return (
                          <TouchableOpacity
                            key={option.value}
                            style={{
                              ...styles.preferItem,
                              backgroundColor: selected ? theme['c-primary-background-hover'] : 'rgba(0,0,0,0)',
                              opacity: importing ? 0.45 : 1,
                            }}
                            onPress={() => { if (!importing) setPreferVersion(option.value) }}
                            disabled={importing}
                          >
                            <Text color={selected ? theme['c-primary'] : theme['c-font']} size={13}>
                              {option.label}
                            </Text>
                          </TouchableOpacity>
                        )
                      })
                    }
                  </View>
                  <Text color={theme['c-font-label']} style={styles.label}>{t('list_import_copy_names_folder')}</Text>
                  {
                    folders.map(folder => {
                      const selected = folder.id === selectedId
                      return (
                        <TouchableOpacity
                          key={folder.id}
                          style={{
                            ...styles.folderItem,
                            backgroundColor: selected ? theme['c-primary-background-hover'] : 'rgba(0,0,0,0)',
                          }}
                          onPress={() => { if (!importing) setSelectedId(folder.id) }}
                          disabled={importing}
                        >
                          <Text color={theme['c-font']} size={14} numberOfLines={1} style={styles.folderName}>{folder.name}</Text>
                          {selected ? <Text color={theme['c-primary']} size={14}>✓</Text> : null}
                        </TouchableOpacity>
                      )
                    })
                  }
                  <View style={styles.newFolderRow}>
                    <TextInput
                      style={{
                        ...styles.newFolderInput,
                        color: theme['c-font'],
                        backgroundColor: theme['c-primary-input-background'],
                        borderColor: theme['c-border-background'],
                      }}
                      placeholder={t('list_import_copy_names_new_folder_placeholder')}
                      placeholderTextColor={theme['c-primary-dark-100-alpha-600']}
                      value={newName}
                      onChangeText={setNewName}
                      editable={!importing}
                      autoCapitalize="none"
                      autoComplete="off"
                    />
                    <Button
                      style={{
                        ...styles.newFolderBtn,
                        backgroundColor: theme['c-button-background'],
                        opacity: importing || !newName.trim() ? 0.45 : 1,
                      }}
                      onPress={handleCreateFolder}
                      disabled={importing || !newName.trim()}
                    >
                      <Text color={theme['c-button-font']}>{t('list_import_copy_names_create_folder')}</Text>
                    </Button>
                  </View>
                  {progress
                    ? (
                        <Text color={theme['c-font-label']} style={styles.progress}>
                          {t('list_import_copy_names_importing', { current: progress.done, total: progress.total })}
                        </Text>
                      )
                    : null}
                </>
              )
            : null}
        </ScrollView>
      </View>
      <View style={styles.btns}>
        {
          showCloseOnly
            ? (
                <Button style={{ ...styles.btn, backgroundColor: theme['c-button-background'] }} onPress={handleClose}>
                  <Text color={theme['c-button-font']}>{t('list_import_copy_names_close')}</Text>
                </Button>
              )
            : (
                <>
                  <Button
                    style={{ ...styles.btn, ...styles.btnLeft, backgroundColor: theme['c-button-background'], opacity: importing ? 0.45 : 1 }}
                    onPress={handleClose}
                    disabled={importing}
                  >
                    <Text color={theme['c-button-font']}>{t('cancel')}</Text>
                  </Button>
                  <Button
                    style={{ ...styles.btn, backgroundColor: theme['c-button-background'], opacity: importing || loading ? 0.45 : 1 }}
                    onPress={handleImport}
                    disabled={importing || loading || !names.length}
                  >
                    <Text color={theme['c-button-font']}>{t('list_import_copy_names_start')}</Text>
                  </Button>
                </>
              )
        }
      </View>
    </Dialog>
  )
})

export default forwardRef<ImportClipboardMusicType, {}>((props, ref) => {
  const dialogRef = useRef<ImportDialogType>(null)
  const [visible, setVisible] = useState(false)

  useImperativeHandle(ref, () => ({
    show(defaultListId) {
      if (visible) dialogRef.current?.show(defaultListId)
      else {
        setVisible(true)
        requestAnimationFrame(() => {
          dialogRef.current?.show(defaultListId)
        })
      }
    },
  }))

  return visible
    ? <ImportDialog ref={dialogRef} />
    : null
})

const styles = createStyle({
  main: {
    flexShrink: 1,
    marginTop: 12,
    marginLeft: 8,
    marginRight: 8,
    marginBottom: 10,
  },
  content: {
    flexGrow: 0,
    paddingLeft: 4,
    paddingRight: 4,
    maxHeight: 360,
  },
  message: {
    paddingVertical: 8,
    lineHeight: 20,
  },
  desc: {
    marginBottom: 10,
    lineHeight: 20,
  },
  label: {
    marginBottom: 6,
  },
  folderItem: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 10,
    paddingVertical: 10,
    borderRadius: 4,
  },
  folderName: {
    flexGrow: 1,
    flexShrink: 1,
    marginRight: 8,
  },
  newFolderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 10,
  },
  newFolderInput: {
    flexGrow: 1,
    flexShrink: 1,
    height: 36,
    borderWidth: 1,
    borderRadius: 4,
    paddingHorizontal: 8,
    paddingVertical: 0,
    fontSize: 14,
    marginRight: 8,
  },
  newFolderBtn: {
    flexGrow: 0,
    height: 36,
    paddingLeft: 12,
    paddingRight: 12,
    justifyContent: 'center',
    alignItems: 'center',
    borderRadius: 4,
  },
  progress: {
    marginTop: 10,
  },
  preferRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    marginBottom: 8,
  },
  preferItem: {
    paddingLeft: 10,
    paddingRight: 10,
    paddingTop: 6,
    paddingBottom: 6,
    borderRadius: 4,
    marginRight: 8,
    marginBottom: 4,
  },
  copyNotFoundBtn: {
    alignSelf: 'flex-start',
    paddingLeft: 12,
    paddingRight: 12,
    paddingTop: 7,
    paddingBottom: 7,
    borderRadius: 4,
    marginBottom: 8,
  },
  btns: {
    flexDirection: 'row',
    justifyContent: 'center',
    paddingLeft: 15,
    paddingRight: 15,
    paddingBottom: 15,
  },
  btn: {
    flex: 1,
    paddingTop: 9,
    paddingBottom: 9,
    paddingLeft: 10,
    paddingRight: 10,
    alignItems: 'center',
    borderRadius: 4,
  },
  btnLeft: {
    marginRight: 12,
  },
})
