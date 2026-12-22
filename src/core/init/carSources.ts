import settingState from '@/store/setting/state'
import { updateSetting } from '@/core/common'
import { ensureEnabledBuiltinSourcesImported, migrateBuiltinSourceDefaults } from '@/core/carSources'
import { getUserApiList } from '@/utils/data'

/**
 * 启动时导入已启用的内置音源，并在当前音源为空/失效时默认选中第一个可用内置源
 */
export default async() => {
  try {
    await migrateBuiltinSourceDefaults()
    const { firstApiId } = await ensureEnabledBuiltinSourcesImported()
    if (!firstApiId) return
    const current = settingState.setting['common.apiSource']
    const userApiList = await getUserApiList()
    if (!current || !userApiList.some(api => api.id === current)) {
      updateSetting({ 'common.apiSource': firstApiId })
    }
  } catch (err) {
    console.log(err)
  }
}
