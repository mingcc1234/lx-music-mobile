import { useEffect, useState } from 'react'
import { isCarModeActive } from '@/core/car'

export const useCarMode = () => {
  const [carMode, setCarMode] = useState(isCarModeActive)

  useEffect(() => {
    const handleUpdate = (keys: Array<keyof LX.AppSetting>) => {
      if (!keys.includes('car.mode')) return
      setCarMode(isCarModeActive())
    }
    global.state_event.on('configUpdated', handleUpdate)
    return () => {
      global.state_event.off('configUpdated', handleUpdate)
    }
  }, [])

  return carMode
}
