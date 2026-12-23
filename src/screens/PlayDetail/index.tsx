import { useEffect } from 'react'
// import { View, StyleSheet } from 'react-native'
import { useHorizontalMode } from '@/utils/hooks'

import { useCarMode } from '@/store/car/hook'
import { useTvMode } from '@/core/tv'
import { useSettingValue } from '@/store/setting/hook'
import Vertical from './Vertical'
import Horizontal from './Horizontal'
import Car from './Car'
import Tv from './Tv'
import Ktv from './Ktv'
import PageContent from '@/components/PageContent'
import StatusBar from '@/components/common/StatusBar'
import { setComponentId } from '@/core/common'
import { COMPONENT_IDS } from '@/config/constant'

export default ({ componentId }: { componentId: string }) => {
  const isHorizontalMode = useHorizontalMode()
  const isCarMode = useCarMode()
  const isTvMode = useTvMode()
  const ktvMode = useSettingValue('tv.ktvMode')

  useEffect(() => {
    setComponentId(COMPONENT_IDS.playDetail, componentId)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  return (
    <PageContent>
      <StatusBar />
      {
        ktvMode
          ? <Ktv />
          : isTvMode && isHorizontalMode
            ? <Tv componentId={componentId} />
            : isCarMode && isHorizontalMode
              ? <Car componentId={componentId} />
              : isHorizontalMode
                ? <Horizontal componentId={componentId} />
                : <Vertical componentId={componentId} />
      }
    </PageContent>
  )
}
