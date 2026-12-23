/* 安装器需要随 MaxLabel 静默安装 Virbox 用户工具（加密狗运行环境），安装包在 build/virbox.exe。
 * 断言：
 *   - installer.nsh 定义 customInstall 宏，在应用文件安装完成后执行；
 *   - 把 build/virbox.exe 作为 NSIS 临时文件嵌入，避免依赖安装目录外的文件；
 *   - 使用文档规定的 /S 静默参数，非管理员（每用户安装）时通过 runas 提权并等待退出码；
 *   - 0（成功）、3（已安装更高版本）视为成功，其他返回码提示用户；
 *   - 构建前校验 build/virbox.exe 存在。
 */
const assert = require('node:assert')
const fs = require('node:fs')
const path = require('node:path')

const appRoot = path.resolve(__dirname, '..')
const installerNsh = fs.readFileSync(path.join(appRoot, 'build', 'installer.nsh'), 'utf8')
const buildWindows = fs.readFileSync(path.join(appRoot, 'scripts', 'build-windows.cjs'), 'utf8')
const virboxExe = path.join(appRoot, 'build', 'virbox.exe')

function check(name, fn) {
  fn()
  console.log(`ok - ${name}`)
}

check('installer.nsh 定义 customInstall 宏并在应用安装完成后静默安装 Virbox 用户工具', () => {
  assert.ok(/!macro\s+customInstall\b/.test(installerNsh), '缺少 !macro customInstall')
  assert.ok(installerNsh.includes('virbox.exe'), 'installer.nsh 未引用 virbox.exe')
  assert.ok(installerNsh.includes('${BUILD_RESOURCES_DIR}\\virbox.exe'), '未从 build 资源目录嵌入 virbox.exe')
  assert.ok(installerNsh.includes('/S'), '缺少文档要求的 /S 静默安装参数（必须大写）')
  assert.ok(/StdUtils\.ExecShellWaitEx/.test(installerNsh), '每用户安装非管理员时应通过 runas 提权启动安装器')
  assert.ok(/StdUtils\.WaitForProcEx/.test(installerNsh), '提权运行后应等待 Virbox 安装器结束并获取返回码')
  assert.ok(installerNsh.includes('$PLUGINSDIR\\virbox.exe'), 'Virbox 安装包应释放到 $PLUGINSDIR 临时执行')
})

check('Virbox 安装器允许成功（0）或已安装更高版本（3），其他返回码给出提示', () => {
  assert.ok(/\$0\s*!=\s*"?0"?/.test(installerNsh) && /\$0\s*!=\s*"?3"?/.test(installerNsh), '未按文档处理 0/3 返回码')
  assert.ok(/MessageBox/.test(installerNsh), '失败时应提示用户')
})

check('build-windows.cjs 构建前校验 build/virbox.exe 存在', () => {
  assert.ok(/virbox\.exe/.test(buildWindows), 'build-windows.cjs 未引用 build/virbox.exe')
  assert.ok(/existsSync/.test(buildWindows), 'build-windows.cjs 缺少文件存在性检查')
})

check('build/virbox.exe 是有效的 Windows 可执行文件（存在时）', () => {
  if (!fs.existsSync(virboxExe)) return
  const head = fs.readFileSync(virboxExe).subarray(0, 2)
  assert.deepStrictEqual([...head], [0x4d, 0x5a], 'build/virbox.exe 不是 PE 可执行文件')
})

check('prepare-virbox.cjs 把 API 密码写入原生桥接头文件而不是明文 config.json', () => {
  const prepare = fs.readFileSync(path.join(appRoot, 'scripts', 'prepare-virbox.cjs'), 'utf8')
  assert.ok(prepare.includes('virbox_secret.generated.h'), '未生成原生读锁凭据头文件')
  assert.ok(!/writeFileSync\([^)]*legacyConfig/.test(prepare), '不应把密码写入 config.json')
  assert.ok(prepare.includes('rmSync(legacyConfig'), '准备成功后应删除旧的明文 config.json')
})

check('Virbox Protector 加壳脚本存在并在 prepare 中按凭据可选执行', () => {
  const protectPath = path.join(appRoot, 'scripts', 'protect-dongle-core.cjs')
  assert.ok(fs.existsSync(protectPath), '缺少 scripts/protect-dongle-core.cjs')
  const protect = fs.readFileSync(protectPath, 'utf8')
  assert.ok(protect.includes('virboxprotector_con'), '未调用 virboxprotector_con')
  assert.ok(protect.includes('--str-enc=1'), '默认应开启字符串加密')
  assert.ok(protect.includes('--detect-dbg=1'), '默认应开启反调试')
  const prepare = fs.readFileSync(path.join(appRoot, 'scripts', 'prepare-virbox.cjs'), 'utf8')
  assert.ok(prepare.includes('protectVirbox'), 'prepare-virbox 未调用加壳步骤')
})

console.log('installer virbox checks passed')
