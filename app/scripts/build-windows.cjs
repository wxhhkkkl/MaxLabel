const { execFileSync } = require('node:child_process')
const path = require('node:path')

const builderCli = require.resolve('electron-builder/cli.js')
const args = ['--win', 'nsis', '--publish', 'never', '--config.forceCodeSigning=true']

// 026：准备精锐5 读锁 DLL 与配置（native/virbox/，已 .gitignore）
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
