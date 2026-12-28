// electron-builder beforePack：准备 Virbox 运行时并编译原生模块/打印核心。
const { execFileSync } = require('node:child_process')
const path = require('node:path')

module.exports = async context => {
  if (context.electronPlatformName !== 'win32') return
  execFileSync(process.execPath, [path.resolve(__dirname, 'prepare-virbox.cjs')], {
    cwd: path.resolve(__dirname, '..'),
    stdio: 'inherit',
    windowsHide: true
  })
  await require('./build-print-core.cjs')(context)
}
