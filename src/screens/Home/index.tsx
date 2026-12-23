import { useEffect } from 'react'
import { useHorizontalMode } from '@/utils/hooks'
import PageContent from '@/components/PageContent'
import { setComponentId } from '@/core/common'
import { COMPONENT_IDS } from '@/config/constant'
import { useCarMode } from '@/store/car/hook'
import { useTvMode } from '@/core/tv'
import Vertical from './Vertical'
import Horizontal from './Horizontal'
import Car from './Car'
import Tv from './Tv'
import { navigations } from '@/navigation'
import settingState from '@/store/setting/state'
import { isCarBootLaunch } from '@/core/car'


interface Props {
  componentId: string
}


export default ({ componentId }: Props) => {
  const isHorizontalMode = useHorizontalMode()
  const isCarMode = useCarMode()
  const isTvMode = useTvMode()
  useEffect(() => {
    setComponentId(COMPONENT_IDS.home, componentId)
    // eslint-disable-next-line react-hooks/exhaustive-deps

    if (settingState.setting['player.startupPushPlayDetailScreen'] || isCarBootLaunch()) {
      navigations.pushPlayDetailScreen(componentId, true)
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  return (
    <PageContent>
      {
        isTvMode && isHorizontalMode
          ? <Tv componentId={componentId} />
          : isCarMode && isHorizontalMode
            ? <Car />
            : isHorizontalMode
              ? <Horizontal />
              : <Vertical />
      }
    </PageContent>
  )
}
