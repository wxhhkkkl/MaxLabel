// Build with Zig 0.13 (also available as the ziglang Python wheel).
// No dependency on the Node/Electron ABI, PowerShell, .NET or the MSVC runtime.
const { execFileSync } = require('node:child_process')
const fs = require('node:fs')
const path = require('node:path')
const root = path.resolve(__dirname, '..')
const preferred = require('../package.json').build.win.target[0].arch[0]

function build(arch) {
  const cpu = { ia32: 'x86', x64: 'x86_64' }[arch]
  if (!cpu) throw new Error('Unsupported print core architecture: ' + arch)
  const output = path.join(root, 'native/bin', arch)
  fs.mkdirSync(output, { recursive: true })
  const local = path.join(root, 'node_modules/.cache/print-tools/ziglang/zig.exe')
  const compiler = process.env.ZIG || (fs.existsSync(local) ? local : 'zig')
  const options = { cwd: root, windowsHide: true, stdio: 'inherit' }
  function zig(...args) {
    try {
      execFileSync(compiler, args, options)
    } catch (error) {
      if (process.env.ZIG || error.code !== 'ENOENT') throw error
      execFileSync('python', ['-m', 'ziglang', ...args], options)
    }
  }
  const target = ['-target', cpu + '-windows.win7-gnu', '-mcpu=baseline']
  const obj = path.join(output, 'print.obj')
  zig('cc', ...target, '-Os', '-fno-exceptions', '-fno-rtti', '-nostdlib++', '-std=c++17',
    '-Wall', '-Wextra', '-c', 'native/print/main.cpp', '-o', obj)
  // Link only Win7 system libraries. The default MinGW startup pulls in UCRT.
  zig('build-exe', ...target, '-OReleaseSmall', '-fstrip', '--subsystem', 'console',
    '-fentry=mainCRTStartup', obj, '-femit-bin=' + path.join(output, 'MaxLabelPrint.exe'),
    '-lgdiplus', '-lwinspool', '-lgdi32', '-lole32', '-lkernel32', '-luser32', '-lshell32')
}

if (require.main === module) {
  if (process.platform === 'win32' || process.argv[2]) build(process.argv[2] || preferred)
}

module.exports = async context => {
  if (context.electronPlatformName === 'win32') {
    const arch = require('builder-util').Arch[context.arch]
    build(arch)
  }
}
