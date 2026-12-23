/**
 * 轻量二维码编码器（字节模式，纠错等级 M，版本 1-10），无第三方依赖
 * 参考 QR Code 规范实现，用于展示扫码点歌地址
 */

export interface QrCodeResult {
  version: number
  size: number
  modules: boolean[][]
}

interface VersionInfo {
  ecPerBlock: number
  blocks: number[]
  data: number[]
}

const VERSION_TABLE: Record<number, VersionInfo> = {
  1: { ecPerBlock: 10, blocks: [1], data: [16] },
  2: { ecPerBlock: 16, blocks: [1], data: [28] },
  3: { ecPerBlock: 26, blocks: [1], data: [44] },
  4: { ecPerBlock: 18, blocks: [2], data: [32] },
  5: { ecPerBlock: 24, blocks: [2], data: [43] },
  6: { ecPerBlock: 16, blocks: [4], data: [27] },
  7: { ecPerBlock: 18, blocks: [4], data: [31] },
  8: { ecPerBlock: 22, blocks: [2, 2], data: [38, 39] },
  9: { ecPerBlock: 22, blocks: [3, 2], data: [36, 37] },
  10: { ecPerBlock: 26, blocks: [4, 1], data: [43, 44] },
}

const ALIGNMENT_POSITIONS: Record<number, number[]> = {
  1: [],
  2: [6, 18],
  3: [6, 22],
  4: [6, 26],
  5: [6, 30],
  6: [6, 34],
  7: [6, 22, 38],
  8: [6, 24, 42],
  9: [6, 26, 46],
  10: [6, 28, 50],
}

const MAX_VERSION = 10

const GF_EXP: number[] = new Array(512)
const GF_LOG: number[] = new Array(256)
{
  let x = 1
  for (let i = 0; i < 255; i++) {
    GF_EXP[i] = x
    GF_LOG[x] = i
    x <<= 1
    if ((x & 0x100) !== 0) x ^= 0x11D
  }
  for (let i = 255; i < 512; i++) GF_EXP[i] = GF_EXP[i - 255]
}

const gfMul = (a: number, b: number): number => {
  if (a === 0 || b === 0) return 0
  return GF_EXP[GF_LOG[a] + GF_LOG[b]]
}

const createGenerator = (degree: number): number[] => {
  let poly = [1]
  for (let i = 0; i < degree; i++) {
    const next = new Array<number>(poly.length + 1).fill(0)
    for (let j = 0; j < poly.length; j++) {
      next[j] ^= poly[j]
      next[j + 1] ^= gfMul(poly[j], GF_EXP[i])
    }
    poly = next
  }
  return poly
}

const computeRemainder = (data: number[], generator: number[]): number[] => {
  const ecLen = generator.length - 1
  const remainder = new Array<number>(ecLen).fill(0)
  for (const byte of data) {
    const factor = byte ^ remainder[0]
    remainder.shift()
    remainder.push(0)
    for (let i = 0; i < ecLen; i++) {
      remainder[i] ^= gfMul(generator[i + 1], factor)
    }
  }
  return remainder
}

const getBit = (value: number, index: number): boolean => ((value >>> index) & 1) !== 0

const encodeUtf8 = (text: string): number[] => {
  const bytes: number[] = []
  for (let i = 0; i < text.length; i++) {
    let code = text.charCodeAt(i)
    if (code >= 0xD800 && code <= 0xDBFF && i + 1 < text.length) {
      const next = text.charCodeAt(i + 1)
      if (next >= 0xDC00 && next <= 0xDFFF) {
        code = 0x10000 + ((code - 0xD800) << 10) + (next - 0xDC00)
        i++
      }
    }
    if (code < 0x80) {
      bytes.push(code)
    } else if (code < 0x800) {
      bytes.push(0xC0 | (code >> 6), 0x80 | (code & 0x3F))
    } else if (code < 0x10000) {
      bytes.push(0xE0 | (code >> 12), 0x80 | ((code >> 6) & 0x3F), 0x80 | (code & 0x3F))
    } else {
      bytes.push(
        0xF0 | (code >> 18),
        0x80 | ((code >> 12) & 0x3F),
        0x80 | ((code >> 6) & 0x3F),
        0x80 | (code & 0x3F),
      )
    }
  }
  return bytes
}

const getTotalDataCodewords = (info: VersionInfo): number => {
  let total = 0
  for (let i = 0; i < info.blocks.length; i++) total += info.blocks[i] * info.data[i]
  return total
}

const chooseVersion = (byteLength: number): number => {
  for (let version = 1; version <= MAX_VERSION; version++) {
    const info = VERSION_TABLE[version]
    const capacityBits = getTotalDataCodewords(info) * 8
    const countBits = version <= 9 ? 8 : 16
    if (4 + countBits + byteLength * 8 <= capacityBits) return version
  }
  throw new Error('QR data is too long')
}

const createDataCodewords = (bytes: number[], version: number): number[] => {
  const info = VERSION_TABLE[version]
  const capacityBits = getTotalDataCodewords(info) * 8
  const bits: number[] = []
  const appendBits = (value: number, length: number) => {
    for (let i = length - 1; i >= 0; i--) bits.push((value >>> i) & 1)
  }
  appendBits(0b0100, 4)
  appendBits(bytes.length, version <= 9 ? 8 : 16)
  for (const byte of bytes) appendBits(byte, 8)
  for (let i = 0; i < 4 && bits.length < capacityBits; i++) bits.push(0)
  while (bits.length % 8 !== 0) bits.push(0)
  const codewords: number[] = []
  for (let i = 0; i < bits.length; i += 8) {
    let byte = 0
    for (let j = 0; j < 8; j++) byte = (byte << 1) | bits[i + j]
    codewords.push(byte)
  }
  const totalDataCodewords = getTotalDataCodewords(info)
  let padIndex = 0
  while (codewords.length < totalDataCodewords) {
    codewords.push(padIndex % 2 === 0 ? 0xEC : 0x11)
    padIndex++
  }
  return codewords
}

const createFinalCodewords = (dataCodewords: number[], version: number): number[] => {
  const info = VERSION_TABLE[version]
  const generator = createGenerator(info.ecPerBlock)
  const dataBlocks: number[][] = []
  const eccBlocks: number[][] = []
  let offset = 0
  for (let group = 0; group < info.blocks.length; group++) {
    const count = info.blocks[group]
    const length = info.data[group]
    for (let i = 0; i < count; i++) {
      const block = dataCodewords.slice(offset, offset + length)
      offset += length
      dataBlocks.push(block)
      eccBlocks.push(computeRemainder(block, generator))
    }
  }
  const finalCodewords: number[] = []
  let maxDataLength = 0
  for (const block of dataBlocks) maxDataLength = Math.max(maxDataLength, block.length)
  for (let i = 0; i < maxDataLength; i++) {
    for (const block of dataBlocks) {
      if (i < block.length) finalCodewords.push(block[i])
    }
  }
  for (let i = 0; i < info.ecPerBlock; i++) {
    for (const block of eccBlocks) finalCodewords.push(block[i])
  }
  return finalCodewords
}

const maskCondition = (mask: number, row: number, col: number): boolean => {
  switch (mask) {
    case 0: return (row + col) % 2 === 0
    case 1: return row % 2 === 0
    case 2: return col % 3 === 0
    case 3: return (row + col) % 3 === 0
    case 4: return (Math.floor(row / 2) + Math.floor(col / 3)) % 2 === 0
    case 5: return ((row * col) % 2) + ((row * col) % 3) === 0
    case 6: return (((row * col) % 2) + ((row * col) % 3)) % 2 === 0
    case 7: return (((row + col) % 2) + ((row * col) % 3)) % 2 === 0
    default: return false
  }
}

const FORMAT_PATTERN_A = [true, false, true, true, true, false, true, false, false, false, false]
const FORMAT_PATTERN_B = [false, false, false, false, true, false, true, true, true, false, true]

const matchesMask = (array: boolean[], start: number, pattern: boolean[]): boolean => {
  for (let i = 0; i < pattern.length; i++) {
    if (array[start + i] !== pattern[i]) return false
  }
  return true
}

const calculatePenalty = (grid: boolean[][]): number => {
  const size = grid.length
  let penalty = 0

  // 规则 1：同色连续块
  for (let i = 0; i < size; i++) {
    let rowRunColor = grid[i][0]
    let rowRunLength = 1
    let colRunColor = grid[0][i]
    let colRunLength = 1
    for (let j = 1; j < size; j++) {
      if (grid[i][j] === rowRunColor) {
        rowRunLength++
      } else {
        if (rowRunLength >= 5) penalty += 3 + (rowRunLength - 5)
        rowRunColor = grid[i][j]
        rowRunLength = 1
      }
      if (grid[j][i] === colRunColor) {
        colRunLength++
      } else {
        if (colRunLength >= 5) penalty += 3 + (colRunLength - 5)
        colRunColor = grid[j][i]
        colRunLength = 1
      }
    }
    if (rowRunLength >= 5) penalty += 3 + (rowRunLength - 5)
    if (colRunLength >= 5) penalty += 3 + (colRunLength - 5)
  }

  // 规则 2：2x2 同色块
  for (let row = 0; row < size - 1; row++) {
    for (let col = 0; col < size - 1; col++) {
      const color = grid[row][col]
      if (color === grid[row][col + 1] && color === grid[row + 1][col] && color === grid[row + 1][col + 1]) {
        penalty += 3
      }
    }
  }

  // 规则 3：类似定位图形的 1:1:3:1:1 图案
  const rowBuffer = new Array<boolean>(size)
  const colBuffer = new Array<boolean>(size)
  for (let row = 0; row < size; row++) {
    for (let col = 0; col < size; col++) {
      rowBuffer[col] = grid[row][col]
      colBuffer[col] = grid[col][row]
    }
    for (let start = 0; start <= size - 11; start++) {
      if (matchesMask(rowBuffer, start, FORMAT_PATTERN_A) || matchesMask(rowBuffer, start, FORMAT_PATTERN_B)) penalty += 40
      if (matchesMask(colBuffer, start, FORMAT_PATTERN_A) || matchesMask(colBuffer, start, FORMAT_PATTERN_B)) penalty += 40
    }
  }

  // 规则 4：深色模块占比
  let darkCount = 0
  for (const row of grid) {
    for (const module of row) {
      if (module) darkCount++
    }
  }
  const total = size * size
  penalty += Math.floor(Math.abs(darkCount * 100 / total - 50) / 5) * 10

  return penalty
}

export const encodeQrCode = (text: string): QrCodeResult => {
  const bytes = encodeUtf8(text)
  const version = chooseVersion(bytes.length)
  const size = 17 + version * 4
  const modules: boolean[][] = Array.from({ length: size }, () => new Array<boolean>(size).fill(false))
  const isFunction: boolean[][] = Array.from({ length: size }, () => new Array<boolean>(size).fill(false))

  const setFunction = (row: number, col: number, dark: boolean) => {
    if (row < 0 || row >= size || col < 0 || col >= size) return
    modules[row][col] = dark
    isFunction[row][col] = true
  }

  const drawFinder = (top: number, left: number) => {
    for (let r = -1; r <= 7; r++) {
      for (let c = -1; c <= 7; c++) {
        const row = top + r
        const col = left + c
        if (row < 0 || row >= size || col < 0 || col >= size) continue
        const inPattern = r >= 0 && r <= 6 && c >= 0 && c <= 6
        const dark = inPattern && (r === 0 || r === 6 || c === 0 || c === 6 || (r >= 2 && r <= 4 && c >= 2 && c <= 4))
        setFunction(row, col, dark)
      }
    }
  }

  drawFinder(0, 0)
  drawFinder(0, size - 7)
  drawFinder(size - 7, 0)

  for (let i = 0; i < size; i++) {
    if (!isFunction[6][i]) setFunction(6, i, i % 2 === 0)
    if (!isFunction[i][6]) setFunction(i, 6, i % 2 === 0)
  }

  const alignmentPositions = ALIGNMENT_POSITIONS[version]
  const lastPosition = alignmentPositions[alignmentPositions.length - 1]
  for (const centerRow of alignmentPositions) {
    for (const centerCol of alignmentPositions) {
      if (
        (centerRow === 6 && centerCol === 6) ||
        (centerRow === 6 && centerCol === lastPosition) ||
        (centerRow === lastPosition && centerCol === 6)
      ) continue
      for (let dr = -2; dr <= 2; dr++) {
        for (let dc = -2; dc <= 2; dc++) {
          const dark = Math.max(Math.abs(dr), Math.abs(dc)) !== 1
          setFunction(centerRow + dr, centerCol + dc, dark)
        }
      }
    }
  }

  // 预留格式信息区域
  for (let i = 0; i <= 5; i++) isFunction[i][8] = true
  isFunction[7][8] = true
  isFunction[8][8] = true
  isFunction[8][7] = true
  for (let i = 9; i < 15; i++) isFunction[8][14 - i] = true
  for (let i = 0; i < 8; i++) isFunction[8][size - 1 - i] = true
  for (let i = 8; i < 15; i++) isFunction[size - 15 + i][8] = true
  setFunction(size - 8, 8, true)

  const drawFormatBits = (grid: boolean[][], mask: number) => {
    const data = mask // 纠错等级 M 的格式位为 0
    let rem = data
    for (let i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >>> 9) * 0x537)
    const bits = ((data << 10) | rem) ^ 0x5412
    for (let i = 0; i <= 5; i++) grid[i][8] = getBit(bits, i)
    grid[7][8] = getBit(bits, 6)
    grid[8][8] = getBit(bits, 7)
    grid[8][7] = getBit(bits, 8)
    for (let i = 9; i < 15; i++) grid[8][14 - i] = getBit(bits, i)
    for (let i = 0; i < 8; i++) grid[8][size - 1 - i] = getBit(bits, i)
    for (let i = 8; i < 15; i++) grid[size - 15 + i][8] = getBit(bits, i)
    grid[size - 8][8] = true
  }

  // 版本信息（版本 7 及以上）
  if (version >= 7) {
    let rem = version
    for (let i = 0; i < 12; i++) rem = (rem << 1) ^ ((rem >>> 11) * 0x1F25)
    const bits = (version << 12) | rem
    for (let i = 0; i < 18; i++) {
      const bit = getBit(bits, i)
      const a = size - 11 + (i % 3)
      const b = Math.floor(i / 3)
      setFunction(b, a, bit)
      setFunction(a, b, bit)
    }
  }

  const dataCodewords = createDataCodewords(bytes, version)
  const finalCodewords = createFinalCodewords(dataCodewords, version)
  const dataBits: number[] = []
  for (const codeword of finalCodewords) {
    for (let i = 7; i >= 0; i--) dataBits.push((codeword >>> i) & 1)
  }

  let bitIndex = 0
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5
    for (let vert = 0; vert < size; vert++) {
      for (let j = 0; j < 2; j++) {
        const col = right - j
        const upward = ((right + 1) & 2) === 0
        const row = upward ? size - 1 - vert : vert
        if (!isFunction[row][col]) {
          modules[row][col] = bitIndex < dataBits.length ? dataBits[bitIndex] === 1 : false
          bitIndex++
        }
      }
    }
  }

  let bestGrid: boolean[][] = modules
  let bestPenalty = Infinity
  for (let mask = 0; mask < 8; mask++) {
    const grid = modules.map(row => row.slice())
    for (let row = 0; row < size; row++) {
      for (let col = 0; col < size; col++) {
        if (!isFunction[row][col] && maskCondition(mask, row, col)) grid[row][col] = !grid[row][col]
      }
    }
    drawFormatBits(grid, mask)
    const penalty = calculatePenalty(grid)
    if (penalty < bestPenalty) {
      bestPenalty = penalty
      bestGrid = grid
    }
  }

  return {
    version,
    size,
    modules: bestGrid,
  }
}
