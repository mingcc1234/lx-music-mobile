const { spawn } = require('child_process')
const path = require('path')

const rootDir = path.join(__dirname, '..')
// 清掉 VS Code 调试注入的环境变量，避免 Metro/Gradle 的子进程反复附着调试器输出 "Debugger attached."
const env = { ...process.env }
delete env.NODE_OPTIONS
delete env.VSCODE_INSPECTOR_OPTIONS
const child = spawn('cmd.exe', ['/c', path.join(rootDir, 'run-dev.bat')], {
  cwd: rootDir,
  stdio: 'inherit',
  env,
})

child.on('exit', (code) => {
  process.exit(code ?? 0)
})
