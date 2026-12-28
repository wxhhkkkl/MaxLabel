// 编译精锐5 加密狗原生桥接 DLL（MaxLabelDongle.dll）。
// 与 build-print-core.cjs 一样使用 Zig 0.13；不依赖 Node/Electron ABI。
const { execFileSync } = require('node:child_process')
const fs = require('node:fs')
const path = require('node:path')

const root = path.resolve(__dirname, '..')
const output = path.join(root, 'native/virbox/MaxLabelDongle.dll')
const secretHeader = path.join(root, 'native/virbox/virbox_secret.generated.h')

function resolveZig() {
  const local = path.join(root, 'node_modules/.cache/print-tools/ziglang/zig.exe')
  const compiler = process.env.ZIG || (fs.existsSync(local) ? local : 'zig')
  return (...args) => {
    const options = { cwd: root, windowsHide: true, stdio: 'inherit' }
    try {
      execFileSync(compiler, args, options)
    } catch (error) {
      if (process.env.ZIG || error.code !== 'ENOENT') throw error
      execFileSync('python', ['-m', 'ziglang', ...args], options)
    }
  }
}

function buildDongleCore(arch = 'x64') {
  if (!fs.existsSync(secretHeader)) {
    throw new Error('缺少 ' + secretHeader + '，请先运行 scripts/prepare-virbox.cjs')
  }
  fs.mkdirSync(path.dirname(output), { recursive: true })
  const zig = resolveZig()
  const target = arch === 'ia32'
    ? ['-target', 'x86-windows.win7-gnu', '-mcpu=baseline']
    : ['-target', 'x86_64-windows.win7-gnu', '-mcpu=baseline']
  zig('cc', ...target, '-Os', '-fno-exceptions', '-fno-rtti', '-nostdlib++', '-std=c++17',
    '-Wall', '-Wextra', '-shared', '-I', 'native/virbox', 'native/dongle/main.cpp',
    '-o', output, '-lkernel32')
  fs.rmSync(path.join(path.dirname(output), 'main.lib'), { force: true })
  console.log('[build-dongle-core] 已生成 ' + output)
}

if (require.main === module) buildDongleCore(process.argv[2] || 'x64')

module.exports = { buildDongleCore }
