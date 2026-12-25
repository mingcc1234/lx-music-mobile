const { spawn } = require('child_process')
const fs = require('fs')
const path = require('path')

const rootDir = path.join(__dirname, '..')
const androidDir = path.join(rootDir, 'android')

const exists = (target) => {
  try {
    return fs.existsSync(target)
  } catch {
    return false
  }
}

const scanJdkDirs = (base, candidates) => {
  if (!base || !exists(base)) return
  try {
    for (const name of fs.readdirSync(base)) {
      const dir = path.join(base, name)
      if (!exists(path.join(dir, 'bin', 'java.exe'))) continue
      candidates.push(dir)
    }
  } catch {}
}

const findJavaHome = () => {
  const candidates = []
  if (process.env.JAVA_HOME && exists(path.join(process.env.JAVA_HOME, 'bin', 'java.exe'))) {
    candidates.push(process.env.JAVA_HOME)
  }
  const localPrograms = path.join(process.env.LOCALAPPDATA || '', 'Programs')
  const programFiles = process.env.ProgramFiles || 'C:\\Program Files'
  scanJdkDirs(localPrograms, candidates)
  scanJdkDirs(path.join(programFiles, 'Eclipse Adoptium'), candidates)
  scanJdkDirs(path.join(programFiles, 'Java'), candidates)
  scanJdkDirs(path.join(programFiles, 'Microsoft'), candidates)
  candidates.push(path.join(programFiles, 'Android', 'Android Studio', 'jbr'))
  candidates.push(path.join(localPrograms, 'Android Studio', 'jbr'))
  const valid = candidates.filter(dir => exists(path.join(dir, 'bin', 'java.exe')))

  // Gradle 8.8 推荐使用 JDK 17，优先选择 JDK 17，其次任意 JDK，最后 Android Studio JBR
  const score = (dir) => {
    const lower = dir.toLowerCase()
    if (lower.includes('jdk-17') || lower.includes('jdk17')) return 0
    if (lower.includes('jdk-')) return 1
    if (lower.includes('jdk')) return 2
    return 3
  }
  valid.sort((a, b) => score(a) - score(b))
  return valid[0] || ''
}

const findAndroidSdk = () => {
  const candidates = [
    process.env.ANDROID_HOME,
    process.env.ANDROID_SDK_ROOT,
    path.join(process.env.LOCALAPPDATA || '', 'Android', 'Sdk'),
  ]
  const localProperties = path.join(androidDir, 'local.properties')
  if (exists(localProperties)) {
    try {
      const content = fs.readFileSync(localProperties, 'utf8')
      const match = content.match(/^sdk\.dir=(.+)$/m)
      if (match) candidates.push(match[1].trim().replace(/\\\\/g, '\\').replace(/\\:/g, ':'))
    } catch {}
  }
  return candidates.find(dir => dir && exists(path.join(dir, 'platform-tools'))) || candidates.find(dir => dir && exists(dir)) || ''
}

const bumpVersion = () => {
  const pkgPath = path.join(rootDir, 'package.json')
  let content = fs.readFileSync(pkgPath, 'utf8')

  const codeMatched = /"versionCode"\s*:\s*(\d+)/.exec(content)
  if (codeMatched) {
    const current = Number(codeMatched[1])
    const next = current + 1
    content = content.replace(/("versionCode"\s*:\s*)\d+/, `$1${next}`)
    console.log(`版本号自动递增：${current} -> ${next}`)
  } else {
    console.warn('未在 package.json 中找到 versionCode，跳过版本号自增')
  }

  const versionMatched = /"version"\s*:\s*"(\d+)\.(\d+)\.(\d+)([^"]*)"/.exec(content)
  if (versionMatched) {
    const current = `${versionMatched[1]}.${versionMatched[2]}.${versionMatched[3]}${versionMatched[4]}`
    const next = `${versionMatched[1]}.${versionMatched[2]}.${Number(versionMatched[3]) + 1}${versionMatched[4]}`
    content = content.replace(/("version"\s*:\s*")[^"]+(")/, `$1${next}$2`)
    console.log(`版本名自动递增：${current} -> ${next}`)
  } else {
    console.warn('未在 package.json 中找到版本名，跳过版本名自增')
  }

  fs.writeFileSync(pkgPath, content, 'utf8')
}

const javaHome = findJavaHome()
if (!javaHome) {
  console.error('未找到 JDK，请安装 JDK 17 或配置 JAVA_HOME')
  process.exit(1)
}
const sdkDir = findAndroidSdk()
if (!sdkDir) {
  console.error('未找到 Android SDK，请安装 Android SDK 或配置 ANDROID_HOME')
  process.exit(1)
}

console.log(`使用 JDK: ${javaHome}`)
console.log(`使用 Android SDK: ${sdkDir}`)

try {
  bumpVersion()
} catch (err) {
  console.error('版本信息自动递增失败：', err)
  process.exit(1)
}

const env = { ...process.env }
// 清掉 VS Code 调试注入的环境变量，避免 Gradle 子进程附着调试器输出 "Debugger attached."
delete env.NODE_OPTIONS
delete env.VSCODE_INSPECTOR_OPTIONS
env.JAVA_HOME = javaHome
env.ANDROID_HOME = sdkDir
env.ANDROID_SDK_ROOT = sdkDir
// Windows 下环境变量键名通常为 Path，直接写 PATH 会与原有 Path 并存导致子进程找不到命令
const pathKey = Object.keys(env).find(key => key.toLowerCase() === 'path') || 'Path'
env[pathKey] = `${path.join(javaHome, 'bin')};${path.join(sdkDir, 'platform-tools')};${env[pathKey] || ''}`

const comspec = process.env.ComSpec || process.env.COMSPEC ||
  path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'cmd.exe')

console.log('\n开始生成 Release APK（assembleRelease）...\n')
const child = spawn(comspec, ['/c', 'gradlew.bat', 'assembleRelease'], {
  cwd: androidDir,
  stdio: 'inherit',
  env,
})

child.on('error', (err) => {
  console.error('启动 Gradle 失败：', err)
  process.exit(1)
})

child.on('exit', (code) => {
  if (code === 0) {
    const outputDir = path.join(androidDir, 'app', 'build', 'outputs', 'apk', 'release')
    if (exists(outputDir)) {
      const apks = fs.readdirSync(outputDir).filter(file => file.endsWith('.apk'))
      console.log('\nAPK 生成完成，输出目录：')
      console.log(outputDir)
      if (apks.length) {
        console.log('\nAPK 文件：')
        for (const file of apks) console.log(` - ${path.join(outputDir, file)}`)
      }
    } else {
      console.log('\nAPK 生成完成。')
    }
  } else {
    console.error(`\nAPK 生成失败，Gradle 退出码：${code ?? 1}`)
  }
  process.exit(code ?? 1)
})
