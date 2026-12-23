export interface MusicSingingMetrics {
  hotRank?: number
  difficultyScore?: number
}

const metricsCache = new Map<string, MusicSingingMetrics>()

const getMetricKey = (musicInfo: LX.Music.MusicInfo) => `${musicInfo.source}_${musicInfo.id}`

export const getMusicSingingMetrics = (musicInfo: LX.Music.MusicInfo): MusicSingingMetrics | undefined => {
  return metricsCache.get(getMetricKey(musicInfo))
}

export const setMusicSingingMetrics = (musicInfo: LX.Music.MusicInfo, metrics: Partial<MusicSingingMetrics>) => {
  const key = getMetricKey(musicInfo)
  const prev = metricsCache.get(key) ?? {}
  const next: MusicSingingMetrics = { ...prev, ...metrics }
  if (next.hotRank == null) delete next.hotRank
  if (next.difficultyScore == null) delete next.difficultyScore
  if (next.hotRank == null && next.difficultyScore == null) metricsCache.delete(key)
  else metricsCache.set(key, next)
}
