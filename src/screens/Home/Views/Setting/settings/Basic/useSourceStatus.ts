import { useEffect, useState } from 'react'
import { getBuiltinSourceStatusMap, type BuiltinSourceStatus, type SourceFailReason } from '@/core/carSources'
import { useSettingValue } from '@/store/setting/hook'
import { useUserApiList } from '@/store/userApi'
import type { I18n } from '@/lang/i18n'

export const useBuiltinSourceStatus = () => {
  const enabledBuiltinSources = useSettingValue('car.builtinSources')
  const userApiList = useUserApiList()
  const [statusMap, setStatusMap] = useState<Record<string, BuiltinSourceStatus>>({})

  useEffect(() => {
    let cancelled = false
    const refresh = () => {
      void getBuiltinSourceStatusMap().then(map => {
        if (!cancelled) setStatusMap(map)
      })
    }
    refresh()
    global.state_event.on('carSourceStatusUpdated', refresh)
    return () => {
      cancelled = true
      global.state_event.off('carSourceStatusUpdated', refresh)
    }
  }, [enabledBuiltinSources, userApiList])

  return statusMap
}

/**
 * 可用音源优先，其次按测速从快到慢排序，失败音源排在最后
 */
export const sortUserApiListByStatus = <T extends { id: string }>(
  list: T[],
  statusMap: Record<string, BuiltinSourceStatus>,
): T[] => {
  return list
    .map((item, index) => ({ item, index, status: statusMap[item.id] }))
    .sort((a, b) => {
      const aUsable = a.status ? a.status.usable : true
      const bUsable = b.status ? b.status.usable : true
      if (aUsable !== bUsable) return aUsable ? -1 : 1
      if (!aUsable && !bUsable) return a.index - b.index
      const aSpeed = a.status?.speedMs
      const bSpeed = b.status?.speedMs
      if (aSpeed == null && bSpeed == null) return a.index - b.index
      if (aSpeed == null) return 1
      if (bSpeed == null) return -1
      return aSpeed - bSpeed || a.index - b.index
    })
    .map(entry => entry.item)
}

export const formatSourceSpeed = (t: I18n['t'], speedMs: number): string => {
  return t('setting_basic_source_speed', { speed: speedMs })
}

export const formatSourceFailReason = (t: I18n['t'], reason: SourceFailReason): string => {
  let label: string
  switch (reason.code) {
    case 'init_timeout':
      label = t('setting_basic_source_fail_init_timeout')
      break
    case 'init_failed':
      label = t('setting_basic_source_fail_init_failed')
      break
    case 'import_failed':
      label = t('setting_basic_source_fail_import_failed')
      break
    case 'platform_unsupported':
      label = t('setting_basic_source_fail_platform_unsupported')
      break
    case 'empty_url':
      label = t('setting_basic_source_fail_empty_url')
      break
    case 'request_failed':
      label = t('setting_basic_source_fail_request_failed')
      break
    default:
      label = t('setting_basic_source_status_failed')
  }
  return reason.detail ? `${label}: ${reason.detail}` : label
}
