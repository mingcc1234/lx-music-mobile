// import { setUserApi as setUserApiAction } from '@renderer/utils/ipc'
import musicSdk from '@/utils/musicSdk'
// import apiSourceInfo from '@renderer/utils/musicSdk/api-source-info'
import { updateSetting } from './common'
import settingState from '@/store/setting/state'
import { destroyUserApi, setUserApi } from './userApi'
import apiSourceInfo from '@/utils/musicSdk/api-source-info'


const resetApiInitPromise = () => {
  if (global.lx.apiInitPromise[1]) {
    global.lx.apiInitPromise[0] = new Promise(resolve => {
      global.lx.apiInitPromise[1] = false
      global.lx.apiInitPromise[2] = (result: boolean) => {
        global.lx.apiInitPromise[1] = true
        resolve(result)
      }
    })
  }
}

let probeApiId: string | null = null

/**
 * 当前正在探测的音源 id（自检时临时加载，不修改当前音源设置）
 */
export const getProbeApiId = () => probeApiId

export const clearProbeApiId = () => {
  probeApiId = null
}

/**
 * 临时加载一个音源用于自检，不写入 common.apiSource 设置
 */
export const setApiSourceForProbe = async(apiId: string) => {
  probeApiId = apiId
  resetApiInitPromise()
  try {
    await setUserApi(apiId)
  } catch (err) {
    if (!global.lx.apiInitPromise[1]) global.lx.apiInitPromise[2](false)
    throw err
  }
}

export const setApiSource = (apiId: string) => {
  probeApiId = null
  resetApiInitPromise()
  if (/^user_api/.test(apiId)) {
    setUserApi(apiId).catch(err => {
      if (!global.lx.apiInitPromise[1]) global.lx.apiInitPromise[2](false)
      console.log(err)
      let api = apiSourceInfo.find(api => !api.disabled)
      if (!api) return
      if (api.id != settingState.setting['common.apiSource']) setApiSource(api.id)
    })
  } else {
    // @ts-expect-error
    global.lx.qualityList = musicSdk.supportQuality[apiId] ?? {}
    destroyUserApi()
    if (!global.lx.apiInitPromise[1]) global.lx.apiInitPromise[2](true)
    // apiSource.value = apiId
    // void setUserApiAction(apiId)
  }

  if (apiId != settingState.setting['common.apiSource']) {
    updateSetting({ 'common.apiSource': apiId })
    requestAnimationFrame(() => {
      global.state_event.apiSourceUpdated(apiId)
    })
  }
}

