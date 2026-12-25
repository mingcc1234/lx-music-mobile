import { compareVer } from '@/utils'
import { downloadNewVersion, getVersionInfo } from '@/utils/version'
import versionActions from '@/store/version/action'
import versionState, { type InitState } from '@/store/version/state'
import settingState from '@/store/setting/state'
import { getAppVersionInfo } from '@/utils/nativeModules/car'
import { getIgnoreVersion, getIgnoreVersionFailTipTime, saveIgnoreVersion, saveIgnoreVersionFailTipTime } from '@/utils/data'
import { showVersionModal } from '@/navigation'
import { Navigation } from 'react-native-navigation'
import { toast } from '@/utils/tools'

export const showModal = () => {
  if (versionState.showModal) return
  versionActions.setVisibleModal(true)
  showVersionModal()
}

export const hideModal = (componentId: string) => {
  if (!versionState.showModal) return
  versionActions.setVisibleModal(false)
  void Navigation.dismissOverlay(componentId)
}

export const checkUpdate = async() => {
  versionActions.setVersionInfo({ status: 'checking' })
  let versionInfo: InitState['versionInfo'] = { ...versionState.versionInfo }
  try {
    const { version, desc, history, versionCode, apkUrl, apkSize } = await getVersionInfo(settingState.setting['version.updateUrl'])
    versionInfo.newVersion = {
      version,
      desc,
      history,
      versionCode,
      apkUrl,
      apkSize,
    }
  } catch (err) {
    versionInfo.newVersion = {
      version: '0.0.0',
      desc: '',
      history: [],
    }
  }
  // const versionInfo = {
  //   version: '1.9.0',
  //   desc: '- 更新xxx\n- 修复xxx123的萨达修复xxx123的萨达修复xxx123的萨达修复xxx123的萨达修复xxx123的萨达',
  //   history: [{ version: '1.8.0', desc: '- 更新xxx22\n- 修复xxx22' }, { version: '1.7.0', desc: '- 更新xxx22\n- 修复xxx22' }],
  // }
  if (versionInfo.newVersion.version == '0.0.0') {
    versionInfo.isUnknown = true
    versionInfo.status = 'error'
  } else {
    versionInfo.status = 'idle'
    versionInfo.isUnknown = false
    let isLatest = compareVer(versionInfo.version, versionInfo.newVersion.version) != -1
    // 自定义更新地址可能提供同版本名的新构建包，此时通过 versionCode / 安装包大小判断是否为不同的更新包
    const targetVersionCode = versionInfo.newVersion.versionCode ?? 0
    const targetApkSize = versionInfo.newVersion.apkSize ?? 0
    if (isLatest && (targetVersionCode > 0 || targetApkSize > 0)) {
      const appInfo = await getAppVersionInfo()
      if (appInfo) {
        const currentVersionCode = appInfo.versionCode || 0
        if (targetVersionCode > 0 && currentVersionCode > 0) {
          if (targetVersionCode > currentVersionCode) {
            isLatest = false
          } else if (
            targetVersionCode == currentVersionCode &&
            targetApkSize > 0 && appInfo.apkSize > 0 &&
            targetApkSize != appInfo.apkSize
          ) {
            isLatest = false
          }
        } else if (targetApkSize > 0 && appInfo.apkSize > 0 && targetApkSize != appInfo.apkSize) {
          isLatest = false
        }
      }
    }
    versionInfo.isLatest = isLatest
  }

  versionActions.setVersionInfo(versionInfo)

  if (!versionInfo.isLatest) {
    if (versionInfo.isUnknown) {
      const time = await getIgnoreVersionFailTipTime()
      if (Date.now() - time < 7 * 86400000) return
      saveIgnoreVersionFailTipTime(Date.now())
      toast(global.i18n.t('version_tip_unknown'))
    } else if (versionInfo.newVersion.version != await getIgnoreVersion()) {
      showModal()
    }
  }
  // console.log(compareVer(process.versions.app, versionInfo.version))
  // console.log(process.versions.app, versionInfo.version)
}

export const downloadUpdate = () => {
  versionActions.setVersionInfo({ status: 'downloading' })
  versionActions.setProgress({ total: 0, current: 0 })

  const newVersion = versionState.versionInfo.newVersion!
  downloadNewVersion(newVersion.version, (total: number, current: number) => {
    // console.log(total, current)
    versionActions.setProgress({ total, current })
  }, newVersion.apkUrl).then(() => {
    versionActions.setVersionInfo({ status: 'downloaded' })
  }).catch(() => {
    versionActions.setVersionInfo({ status: 'error' })
    // console.log(err)
  })
}


export const setIgnoreVersion = (version: InitState['ignoreVersion']) => {
  versionActions.setIgnoreVersion(version)
  saveIgnoreVersion(version)
}
