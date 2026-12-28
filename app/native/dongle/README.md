# MaxLabel 加密狗原生桥接（026 防破解加固）

`main.cpp` 编译为 `native/virbox/MaxLabelDongle.dll`（Zig），持有 Virbox API 密码并调用
`slm_runtime.dll`：
`slm_init → slm_login → slm_get_info(LOCK/LICENSE) → slm_check_module → slm_logout`
（登录失败时 `slm_enum_device`），把 SDK 原始结果以 JSON 返回给主进程。

## 构建

```bash
cd app
node scripts/prepare-virbox.cjs   # 复制 SDK DLL、生成混淆凭据头、编译并（可选）加壳
```

- 凭据来自 `MAXLABEL_VIRBOX_API_PASSWORD` / `../../maxLabelMall/.env` 的 `Virbox_API_Secret`。
- 运行时 DLL 与桥接 DLL 打入 `app.asar`（`build.files: native/virbox/*.dll`），不再作为可变的
  `extraResources`；应用启动时由 `src/main/dongle/virboxRuntime.ts` 按内容哈希落盘到
  `userData/virbox-runtime`。`package.json` 的 `electronFuses` 启用 asar 完整性校验与
  `onlyLoadAppFromAsar`，篡改 `app.asar` 会被 Electron 拒绝启动。
- `native/virbox/` 已被 `.gitignore` 忽略，不提交 SDK DLL、凭据头与编译产物。

## Virbox Protector 加壳（可选，需开发商账号或本地母锁）

设置下列环境变量后再运行 `prepare-virbox.cjs`（或 `npm run build:win`）即可自动加壳：

| 变量 | 说明 |
| --- | --- |
| `MAXLABEL_VIRBOX_PROTECTOR_USER` | 开发商账号 / 本地母锁 PIN |
| `MAXLABEL_VIRBOX_PROTECTOR_PASSWORD` | 账号密码 / 母锁密码 |
| `MAXLABEL_VIRBOX_PROTECTOR_MODE` | `cloud`（默认）或 `local` |
| `MAXLABEL_VIRBOX_PROTECTOR` | `virboxprotector_con.exe` 路径（默认 SDK 安装路径） |
| `MAXLABEL_REQUIRE_PROTECT=1` | 发布构建要求必须加壳，缺少凭据或失败直接中止 |

默认加壳选项：`--pack=1 --str-enc=1 --detect-dbg=1 --imp-protect=1 --ignore-unsupported=1`。
加壳后请重新验证：`node scripts/prepare-virbox.cjs`、打包目录启动后插锁显示「加密狗（全部功能）」。
