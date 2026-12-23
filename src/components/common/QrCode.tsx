import { memo, useMemo } from 'react'
import { View } from 'react-native'
import { encodeQrCode } from '@/utils/qrcode'

interface Props {
  value: string
  size?: number
  bgColor?: string
  fgColor?: string
  quietZone?: number
}

interface ModuleRun {
  start: number
  length: number
}

export default memo(({ value, size = 200, bgColor = '#ffffff', fgColor = '#000000', quietZone = 4 }: Props) => {
  const qr = useMemo(() => {
    if (!value) return null
    try {
      return encodeQrCode(value)
    } catch {
      return null
    }
  }, [value])

  const rows = useMemo<ModuleRun[][]>(() => {
    if (!qr) return []
    const result: ModuleRun[][] = []
    for (let row = 0; row < qr.size; row++) {
      const runs: ModuleRun[] = []
      let start = -1
      for (let col = 0; col <= qr.size; col++) {
        const dark = col < qr.size && qr.modules[row][col]
        if (dark) {
          if (start < 0) start = col
        } else if (start >= 0) {
          runs.push({ start, length: col - start })
          start = -1
        }
      }
      result.push(runs)
    }
    return result
  }, [qr])

  if (!qr) return null

  const totalModules = qr.size + quietZone * 2
  const moduleSize = Math.max(2, Math.floor(size / totalModules))
  const innerSize = moduleSize * qr.size
  const renderSize = moduleSize * totalModules

  return (
    <View style={{
      width: renderSize,
      height: renderSize,
      backgroundColor: bgColor,
      padding: moduleSize * quietZone,
    }}>
      <View style={{ width: innerSize, height: innerSize }}>
        {
          rows.map((runs, row) => {
            const children: React.ReactNode[] = []
            let cursor = 0
            runs.forEach((run, index) => {
              if (run.start > cursor) {
                children.push(<View key={`g_${index}`} style={{ width: (run.start - cursor) * moduleSize, height: moduleSize }} />)
              }
              children.push(<View key={`d_${index}`} style={{ width: run.length * moduleSize, height: moduleSize, backgroundColor: fgColor }} />)
              cursor = run.start + run.length
            })
            return (
              <View key={row} style={{ flexDirection: 'row', width: innerSize, height: moduleSize }}>
                {children}
              </View>
            )
          })
        }
      </View>
    </View>
  )
})
