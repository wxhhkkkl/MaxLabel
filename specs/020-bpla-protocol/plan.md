# Implementation Plan: BPLA 协议兼容

**Branch**: `020-bpla-protocol` | **Date**: 2026-11-30 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `/specs/020-bpla-protocol/spec.md`

## Summary

为 MaxLabel 新增新北洋 BPLA V1.9 指令集：独立 `CommandSet='bpla'`、`shared/print/bpla*.ts` 适配器只消费 `ResolvedPrintScene`，按“原生优先 + 位图兜底”输出标签；名称含 BPLA 的机型与 `.lsdx` 模板自动切换，既有 TSPL 模板不变。协议层覆盖手册四类指令与六种记录；状态查询复用现有双向查询通道；真机完成 203/300 dpi 校准。

## Technical Context

**Language/Version**: TypeScript 5.x（Electron 桌面端，Node ≥22，React 18 + Fabric.js）

**Primary Dependencies**: Electron、electron-vite、Vitest、Playwright；打印链路现有 `shared/print/engine.ts`、`scene.ts`、`capabilities.ts`；双向查询现有 `main/printing/transports`。

**Storage**: 标签模板/打印机配置沿用现有文档持久化（`PrinterConfig.driver` 增加 `bpla`）；不新增数据库或文件格式。

**Testing**: Vitest（unit/contracts/integration）、Playwright Electron（E2E）；真机人工校准记录。

**Target Platform**: Windows / macOS / Linux 桌面端；BPLA 打印机经文件、USB 原生直连、COM、TCP 或驱动端口。

**Project Type**: Electron 桌面应用（`app/src/{main,preload,renderer,shared}`）。

**Performance Goals**: 与现有适配器同级：生成单张标签指令 <50 ms；状态查询 <2 s（受端口超时约束）；100 张连续打印不累积错位。

**Constraints**:
- 协议适配器不得重新解析数据源；只消费 `ResolvedPrintScene`。
- 物理几何规则只存在一份（`shared/print/geometry`、`bounds`）。
- 设备差异放入 `PrinterConfig.profile` 与能力表，不写品牌业务分支。
- 输出必须字节确定，可做 golden 回归；既有驱动输出不得变化。
- 全量手册覆盖，但实现按里程碑交付，核心打印优先。

**Scale/Scope**: 1 个新驱动；新增 4–5 个 shared 模块；约 30–40 个新测试文件/用例组；手册 4 类指令、6 种记录、23 种码制。

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

| 原则 | 检查 | 结论 |
|------|------|------|
| I. 测试先行 | 每个命令构造器/解析器/适配器行为先写失败测试；任务按红-绿-重构排序 | PASS（tasks.md 强制 TDD 顺序） |
| II. 先澄清，不猜测 | 已澄清驱动绑定、输出策略、范围、真机验证 4 项；无 `[NEEDS CLARIFICATION]` | PASS |
| III. 巨大架构变更先确认 | 新增驱动/命令集，跨 shared + renderer；用户已明确确认；不新增进程/服务/部署单元；可回滚（删除 bpla 分支或把 BPLA 放回 TSPL 正则） | PASS |
| 分层约束 | 适配器只消费 scene；renderer 不编排协议；状态查询走现有 IPC | PASS |
| 设备差异 | 锚点/行序/速度映射放 `BplaCalibrationProfile`，不写品牌分支 | PASS |

## Project Structure

### Documentation (this feature)

```text
specs/020-bpla-protocol/
├── spec.md
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── contracts/
│   ├── bpla-command-contract.md
│   └── bpla-status-contract.md
├── checklists/
│   └── requirements.md
├── calibration.md          # 真机校准记录（实现阶段创建）
└── tasks.md                # /speckit-tasks 输出
```

### Source Code (repository root)

```text
app/src/
├── shared/
│   ├── domain/
│   │   ├── printer.ts              # CommandSet/语言族/识别新增 bpla
│   │   └── document.ts             # normalizePrinter 接受 bpla
│   └── print/
│       ├── bpla.ts                 # 场景 → BPLA 标签作业
│       ├── bplaCommands.ts         # 四类指令/记录/资源命令构造
│       ├── bplaStatus.ts           # 状态查询与解析
│       ├── bplaFonts.ts            # 内建字体尺寸/原生文字判定
│       ├── bplaBarcodes.ts         # 码制映射/数据校验/二维前缀/原生判定
│       ├── capabilities.ts         # BPLA 能力与降级判定
│       ├── engine.ts               # 分发 buildBPLA + 二进制占位
│       └── counters.ts             # 可选：BPLA 不提供寿命计数器说明
├── renderer/src/
│   ├── print/bitmapSource.ts       # bpla 纳入位图/原生叠加/人读文字
│   ├── dialogs/PrinterSettings.tsx # 指令集选项 + BPLA 状态/维护区
│   ├── dialogs/OptionsDialog.tsx   # 默认指令集选项 + normalize
│   ├── features/object-properties/{fontCategories,printerFontPreview}.ts
│   ├── features/shell/installedPrinters.ts  # 经语言族自动识别
│   ├── features/printers/printerStatus.ts   # 新增：状态读取/控制
│   └── io/lsdxImport.ts            # BPLA→bpla（移除 TSPL 绑定）
└── shared/i18n/messages.{zh-CN,en-US}.ts  # BPLA 状态/维护文案

app/tests/
├── unit/shared/print/bpla-commands.test.ts
├── unit/shared/print/bpla-barcodes.test.ts
├── unit/shared/print/bpla-fonts.test.ts
├── unit/shared/print/bpla-adapter.test.ts
├── unit/shared/print/bpla-status.test.ts
├── unit/shared/printer-language.test.ts        # 更新 BPLA→bpla
├── unit/renderer/font-categories.test.ts       # 更新
├── contracts/bpla-golden.test.ts
├── contracts/lsdx-import.test.ts               # 更新断言
└── fixtures/protocol/bpla-80x60-203dpi.prn     # 生成
```

**Structure Decision**: 单一 Electron 项目，沿用 `app/src/shared`（协议/领域）与 `app/src/renderer`（UI）分层；新增 BPLA 模块全部位于 `shared/print`，UI 只消费共享能力与既有 IPC。原因：符合宪法分层约束，且与现有 8 个适配器的组织方式一致。

## Phase 0: Research

已完成，见 [research.md](./research.md)。关键决策：独立适配器、点制单位、左下角原点、原生优先/位图兜底、直接缓冲区图像记录、状态查询复用现有通道、profile 承载校准差异。

## Phase 1: Design & Contracts

已完成：

- 数据模型：[data-model.md](./data-model.md)
- 命令契约：[contracts/bpla-command-contract.md](./contracts/bpla-command-contract.md)
- 状态契约：[contracts/bpla-status-contract.md](./contracts/bpla-status-contract.md)
- 验证/真机校准：[quickstart.md](./quickstart.md)

### 实现里程碑（供 tasks.md 排序）

| 里程碑 | 内容 | 对应故事 |
|--------|------|----------|
| M1 | 驱动标识、命令构造器、状态解析器、golden/单测骨架（TDD 红） | — |
| M2 | 核心打印适配器：单位/坐标/文字/条码/图形/位图/份数 | US1 |
| M3 | 识别与 UI：语言族、持久化、设置页、字体列表、导入 | US2 |
| M4 | 状态查询与实时控制 UI | US3 |
| M5 | 高级标签指令与资源/维护命令（覆盖手册） | US4/US5 |
| M6 | 真机校准、回归、文档 | US6 |

## Post-Design Constitution Re-check

- **I. TDD**: 任务按“先写测试→确认失败→实现→全绿”排列，M1 专门建立失败测试骨架。PASS。
- **II. 澄清**: 规格与设计无未决问题；真机未知项已登记为校准项而非猜测。PASS。
- **III. 架构**: 不新增进程/服务；IPC 复用 `printer:query` 与 `print:command`；回滚简单。PASS。
- **分层**: `shared/print/bpla*` 不读数据源；renderer 不构造协议；状态解析在 shared。PASS。
- **测试节奏**: 功能期只跑相关单测/契约/目标 E2E；全量 E2E 仅发版前。PASS。

## Implementation Status (2026-11-30)

- **M1 完成**：`CommandSet='bpla'`、语言族/目录/`.lsdx` 识别；`bplaCommands/bplaStatus/bplaFonts/bplaBarcodes` 命令与解析层；单测覆盖四类指令、状态字节、字体/码制判定。
- **M2 完成**：`buildBPLA` 原生文字/条码/线框圆 + 位图兜底；engine 二进制占位；capabilities/bitmapSource 接入；BPLA golden 与集成测试。
- **M3 完成**：模板持久化、打印机属性、默认指令集、字体列表/预览、内置目录映射。
- **M4 完成**：SOH A/F/G/H 读取、批处理数量、暂停/继续/停止/软复位；端口不支持/超时/非法响应分类。
- **M5 完成（命令层 + 维护 UI）**：连续域、全局寄存器、格式存储/调用、清区域、域替换、资源下载/删除/压缩/内存命令；版本/传感器/内存/自检/测试页入口。
- **M6 待真机**：C1–C10 校准、100 张连续打印、真机状态验证；结果回填 `calibration.md` 后再锁定 profile。当前没有 BPLA 真机（BTP-L630 仅支持 TSPL/CPCL），该项阻塞。
- 已通过：目标 Vitest 套件（48 文件/461 测试）、`npm run typecheck`、`npm run typecheck:test`、相关 E2E（printer-counters、template-printer）。
- 未自动化：真机打印/扫描、实际位图行序与条宽语义；见 `calibration.md`。

## Complexity Tracking

无宪法违规。唯一新增复杂度是“全量手册命令层”，但通过纯函数 + 契约测试隔离，不扩散到业务层。

## V1.9 增量实施状态（2026-12-02）

- 手册升级到 V1.9（82 页）；新增 `#D/#E/B/JX/Js/JJ/X/KU/STX T` 构造器与 UI 维护入口。
- 修正 `JY/Kf` 毫米→点换算与 4 位 `JY`；大尺寸图形改用长格式；椭圆与 Data Matrix 改为位图兜底；二维条码 `c/d=00`。
- 点阵字体下载补充类型 1/2/3 校验；状态解析补充打印头损坏。
- 真机校准仍因缺少 BPLA 硬件阻塞，未伪造结果。
- 明确未覆盖项见 [research.md](./research.md) §7.3（缓冲超限告警、自动状态字节、标签级高级设置、附录专有指令）。
