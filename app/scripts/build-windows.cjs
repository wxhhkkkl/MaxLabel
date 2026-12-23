const { execFileSync } = require('node:child_process')
const fs = require('node:fs')
const path = require('node:path')

const builderCli = require.resolve('electron-builder/cli.js')
const args = ['--win', 'nsis', '--publish', 'never', '--config.forceCodeSigning=true']

// 安装包内嵌 build/virbox.exe，安装结束时静默部署 Virbox 用户工具。
const virboxInstaller = path.resolve(__dirname, '..', 'build', 'virbox.exe')
if (!fs.existsSync(virboxInstaller)) {
  console.error('[build-windows] 缺少 Virbox 用户工具安装包：' + virboxInstaller)
  process.exit(1)
}

// 026：准备精锐5 读锁 DLL、原生桥接与（可选）Virbox Protector 加壳（native/virbox/，已 .gitignore）
execFileSync(process.execPath, [path.resolve(__dirname, 'prepare-virbox.cjs')], {
  cwd: path.resolve(__dirname, '..'),
  stdio: 'inherit',
  windowsHide: true
})

execFileSync(process.execPath, [builderCli, ...args], {
  cwd: path.resolve(__dirname, '..'),
  stdio: 'inherit',
  windowsHide: true
})
