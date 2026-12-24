import { useCallback, useMemo, useState } from 'react'
import Text from '@/components/common/Text'
import { View, TouchableOpacity, ScrollView } from 'react-native'
import { confirmDialog, createStyle, toast } from '@/utils/tools'
import { useTheme } from '@/store/theme/hook'
import { useI18n } from '@/lang'
import { useStatus, useUserApiList, state as userApiState } from '@/store/userApi'
import { useSettingValue } from '@/store/setting/hook'
import { removeUserApi } from '@/core/userApi'
import { updateSourceScript } from '@/core/carSources'
import { BorderRadius } from '@/theme'
import { Icon } from '@/components/common/Icon'
import settingState from '@/store/setting/state'
import apiSourceInfo from '@/utils/musicSdk/api-source-info'
import { setApiSource } from '@/core/apiSource'
import type { BuiltinSourceStatus } from '@/core/carSources'
import { formatSourceFailReason, formatSourceSpeed, sortUserApiListByStatus, useBuiltinSourceStatus } from '../useSourceStatus'

const formatVersionName = (version: string) => {
  return /^\d/.test(version) ? `v${version}` : version
}
const ListItem = ({ item, status, active, statusLabel, updating, onUpdate, onRemove, onSelect }: {
  item: LX.UserApi.UserApiInfo
  status?: BuiltinSourceStatus
  active: boolean
  statusLabel: string
  updating: boolean
  onUpdate: (id: string, name: string) => void
  onRemove: (id: string, name: string) => void
  onSelect: (id: string) => void
}) => {
  const theme = useTheme()
  const t = useI18n()
  const disabled = status ? !status.usable : false
  const handleUpdate = () => {
    onUpdate(item.id, item.name)
  }
  const handleRemove = () => {
    onRemove(item.id, item.name)
  }
  const handleSelect = () => {
    if (disabled || active) return
    onSelect(item.id)
  }

  return (
    <View style={{ ...styles.listItem, backgroundColor: active ? theme['c-primary-background-active'] : 'transparent' }}>
      <TouchableOpacity style={styles.listItemLeft} onPress={handleSelect} disabled={disabled} activeOpacity={0.7}>
        <Text size={14} color={disabled ? theme['c-font-label'] : undefined}>
          {item.name}
          {
            item.version ? (
              <Text size={12} color={theme['c-font-label']}>{ '   ' + formatVersionName(item.version) }</Text>
            ) : null
          }
          {
            item.author ? (
              <Text size={12} color={theme['c-font-label']}>{ '   ' + item.author }</Text>
            ) : null
          }
        </Text>
        {
          item.description ? (
            <Text size={12} color={theme['c-font-label']}>{item.description}</Text>
          ) : null
        }
        {
          statusLabel ? (
            <Text size={12} color={theme['c-font-label']}>{statusLabel}</Text>
          ) : null
        }
        {
          status?.speedMs != null ? (
            <Text size={12} color={theme['c-font-label']}>{formatSourceSpeed(t, status.speedMs)}</Text>
          ) : null
        }
        {
          status?.lastError ? (
            <Text size={12} color="#e5484d">
              {t('setting_basic_source_fail', { reason: formatSourceFailReason(t, status.lastError) })}
            </Text>
          ) : null
        }
      </TouchableOpacity>
      <View style={styles.listItemRight}>
        <TouchableOpacity style={styles.btn} onPress={handleUpdate} disabled={updating}>
          {
            updating
              ? <Text size={12} color={theme['c-font-label']}>{t('user_api_updating')}</Text>
              : <Icon name="available_updates" color={theme['c-button-font']} />
          }
        </TouchableOpacity>
        <TouchableOpacity style={styles.btn} onPress={handleRemove} disabled={updating}>
          <Icon name="close" color={theme['c-button-font']} />
        </TouchableOpacity>
      </View>
    </View>
  )
}

export interface UserApiEditModalProps {
  onSave: (rules: string) => void
  // onSourceChange: SourceSelectorProps['onSourceChange']
}
export interface UserApiEditModalType {
  show: (rules: string) => void
}


export default () => {
  const userApiList = useUserApiList()
  const statusMap = useBuiltinSourceStatus()
  const sortedUserApiList = useMemo(() => sortUserApiListByStatus(userApiList, statusMap), [userApiList, statusMap])
  const theme = useTheme()
  const t = useI18n()
  const [updatingId, setUpdatingId] = useState<string | null>(null)
  const apiSourceSetting = useSettingValue('common.apiSource')
  const apiStatus = useStatus()
  const getApiStatus = useCallback(() => {
    if (apiStatus.status) return t('setting_basic_source_status_success')
    if (apiStatus.message == 'initing') return t('setting_basic_source_status_initing')
    return t('setting_basic_source_status_failed')
  }, [apiStatus, t])
  const handleSelect = useCallback((id: string) => {
    setApiSource(id)
  }, [])

  const handleRemove = useCallback(async(id: string, name: string) => {
    const confirm = await confirmDialog({
      message: global.i18n.t('user_api_remove_tip', { name }),
      cancelButtonText: global.i18n.t('cancel_button_text_2'),
      confirmButtonText: global.i18n.t('confirm_button_text'),
      bgClose: false,
    })
    if (!confirm) return
    void removeUserApi([id]).finally(() => {
      if (settingState.setting['common.apiSource'] == id) {
        let backApiId = apiSourceInfo.find(api => !api.disabled)?.id
        if (!backApiId) backApiId = userApiState.list[0]?.id
        setApiSource(backApiId ?? '')
      }
    })
  }, [])

  const handleUpdate = useCallback(async(id: string, name: string) => {
    if (updatingId) return
    setUpdatingId(id)
    try {
      const result = await updateSourceScript(id)
      switch (result.status) {
        case 'updated':
          if (result.version) {
            toast(t('user_api_update_success_version', { name, version: formatVersionName(result.version) }), 'long')
          } else {
            toast(t('user_api_update_success', { name }), 'long')
          }
          break
        case 'latest':
          toast(t('user_api_update_latest', { name }), 'short')
          break
        case 'unsupported':
          toast(t('user_api_update_no_url'), 'long')
          break
        default:
          toast(t('user_api_update_failed', { name, message: result.message ?? '' }), 'long')
      }
    } catch (err: any) {
      toast(t('user_api_update_failed', { name, message: err?.message ?? '' }), 'long')
    } finally {
      setUpdatingId(null)
    }
  }, [updatingId, t])

  return (
    <ScrollView style={styles.scrollView} keyboardShouldPersistTaps={'always'}>
      <View onStartShouldSetResponder={() => true}>
        {
          sortedUserApiList.length
            ? sortedUserApiList.map((item) => {
              return (
              <ListItem
                key={item.id}
                item={item}
                status={statusMap[item.id]}
                active={item.id == apiSourceSetting}
                statusLabel={item.id == apiSourceSetting ? `[${getApiStatus()}]` : ''}
                updating={updatingId == item.id}
                onUpdate={handleUpdate}
                onRemove={handleRemove}
                onSelect={handleSelect}
              />
              )
            })
            : <Text style={styles.tipText} color={theme['c-font-label']}>{t('user_api_empty')}</Text>
        }
      </View>
    </ScrollView>
  )
}


const styles = createStyle({
  scrollView: {
    paddingHorizontal: 7,
    flexGrow: 0,
  },
  list: {
    paddingBottom: 15,
    flexDirection: 'column',
  },
  listItem: {
    padding: 10,
    borderRadius: BorderRadius.normal,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  listItemLeft: {
    paddingRight: 10,
    flex: 1,
    gap: 2,
  },
  listItemRight: {
    flex: 0,
    flexDirection: 'row',
    alignItems: 'center',
    // backgroundColor: 'rgba(0, 0, 0, 0.2)',
  },
  // btns: {
  //   padding: 5,
  // },
  btn: {
    padding: 10,
    // backgroundColor: 'rgba(0, 0, 0, 0.2)',
  },
  tipText: {
    textAlign: 'center',
    marginTop: 25,
    marginBottom: 15,
  },
})
