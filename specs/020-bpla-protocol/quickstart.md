# Quickstart: BPLA 协议兼容验证

**Feature**: `020-bpla-protocol` | **Date**: 2026-11-30

## 1. 自动化验证

```bash
cd app
# 类型检查 + 单元/契约/集成（Windows Git Bash 需去掉 ELECTRON_RUN_AS_NODE）
env -u ELECTRON_RUN_AS_NODE npm test

# 只跑 BPLA 相关单测/契约
npx vitest run tests/unit/shared/print/bpla-commands.test.ts \
  tests/unit/shared/print/bpla-adapter.test.ts \
  tests/unit/shared/print/bpla-status.test.ts \
  tests/contracts/bpla-golden.test.ts

# 重建协议 golden（新增/变更 BPLA 输出后）
npm run fixtures:print
```

预期：

- 所有 BPLA 命令构造器测试通过；
- `fixtures/protocol/bpla-80x60-203dpi.prn` 字节与 sha256 快照一致；
- 既有 TSPL/ZPL/CPCL/ESC-POS golden 字节不变。

> 注意：Vitest 在 Windows 上必须从 `D:\` 大写盘符运行，否则所有套件会因路径大小写失败。

## 2. 驱动识别与持久化

1. 新建标签，选择内置打印机 `SNBC BPLA-U (203 dpi)`。
2. 打开打印机属性 → 指令集，确认显示 `BPLA（新北洋 SNBC）`。
3. 保存模板，重新打开，确认指令集仍为 BPLA。
4. 导入一份 `.lsdx`（打印机名含 `BPLA`），确认导入告警中没有“按 TSPL 绑定”。
5. 打开一份旧 TSPL 模板，确认指令集仍为 TSPL，输出 `.prn` 与升级前一致。

## 3. 指令流检查（无真机）

```bash
cd app
npx electron-vite build
# 选择「打印到文件」端口打印 80×60 样例，检查输出
```

检查项：

- 以 `\x02N`（点制）和 `\x02L\r` 开头，`E\r` 结束；
- 文本记录为 15 字节首部（如 `1911...`），坐标在 0000–9999；
- 条码记录为 `1A...`/`1a...` 形式，高度 001–999；二维条码使用 `1v00...`/`1z00...`；
- 图片/整页位图为 `1Y11...\r` + `uint16LE(width)` + `uint16LE(height)` + 行编码；
- 无中文直接进入原生文本记录（中文必须走位图）。

## 4. 真机校准（发版前必做）

### 4.1 准备

- BPLA 真机（203 dpi 与 300 dpi 各一台；没有 300 dpi 时至少 203 dpi）。
- **注意**：BTP-L630 面板与官方资料均为 TSPL/CPCL，不支持 BPLA；不能用它执行本节的 BPLA 校准。
- 串口/TCP 连接；`ELECTRON_RUN_AS_NODE` 未设置。
- 校准模板：63×20 mm，包含：
  - 四角定位框与 10 mm 标尺；
  - 中文、英文、数字；
  - Code128、Code39、EAN-13、QR、PDF417；Data Matrix 在 V1.9 没有原生记录，作为位图对象验证；
  - 一条水平线、一个矩形、一个圆；
  - 一张上下不对称的位图（如向上的箭头）；
  - 序号 0001→0010 的连续打印。

### 4.2 步骤

1. **单位/坐标**：打印标尺模板，测量四角框与标签边缘距离；记录 C1/C2。
2. **文字**：分别用 0–8 号字体打印同一字符，测量字形底边与记录坐标的偏差。
3. **条码**：每种码制打印 10 次，扫码枪识读；测量窄条宽度与总高；记录 C5。
4. **位图**：打印上下箭头与棋盘格，确认方向、反色与宽高字节序；记录 C3/C4。
5. **二维码**：QR/PDF417 各打印 10 次并扫描；Data Matrix 按位图输出验证；记录 C9。
6. **速度/浓度**：按 1/3/6 与 1/8/15 各打印一组，记录可接受区间；记录 C6。
7. **出纸**：撕离/剥离/切刀/回卷各打印一组，检查停止位置与回退；记录 C8。
8. **连续打印**：打印 100 张，测量首末位置差；记录 C10（是否出现缓冲溢出）。
9. **状态**：分别制造正常、暂停、缺纸，读取状态并核对；执行暂停/继续/停止/软复位。
10. **自动状态**：开启 `<STX>a` 后打印，确认 `0x1E`/`0x1F` 返回不破坏正常流程。

### 4.3 记录

把结果写入 `specs/020-bpla-protocol/calibration.md`（新建）：

```markdown
| 项目 | 机型/固件/DPI | 期望 | 实测 | 偏差 | 结论 |
|------|---------------|------|------|------|------|
| C1 文字锚点 | SNBC BPLA-U / V1.9 / 203 | 盒底部 | ... | ... | 通过/调整 profile |
```

未通过项必须修复或写入 `BplaCalibrationProfile`，不得以“手册如此”忽略。

## 5. 状态查询验证

1. 打印机属性 → 设备计数器下方新增的 BPLA 状态区。
2. 正常状态读取：2 秒内显示状态列表；若 G/A 字符串状态不可用，会依次回退 SOH H/F 字节状态。
3. 缺纸/暂停：显示对应状态，不误报正常。
4. 文件/驱动端口：显示“该端口不支持状态查询”。
5. 暂停/继续/停止/软复位：操作后再次读取，状态与操作一致。

## 6. 回归范围

- 功能改动期间只跑相关 E2E：`npx playwright test tests/e2e/<相关>.spec.ts`。
- 发版前才运行全量 `npm run test:e2e`（约 10 分钟）。
- 全量单元/契约/集成在 `npm test` 中执行。
