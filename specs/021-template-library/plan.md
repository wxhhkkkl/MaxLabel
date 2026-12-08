# Implementation Plan: 模板库打开、批量上传与本地保存云同步

**Branch**: `021-template-library` | **Date**: 2026-12-02 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `/specs/021-template-library/spec.md`

## Summary

在现有“个人/企业共享空间”能力之上，新增统一的“打开模板”页面：同时提供本机文件、个人模板库、企业模板库入口，并支持从库中直接打开模板。个人/企业模板库上传改为批量选择，历史 `.lsdx` 复用现有导入器转换为 `.msdx` 后上传；同名冲突按目标文件夹逐个询问。用户保存本机文件后提示是否上传到云模板库，并支持选择个人/企业库及文件夹；“不再提示”偏好持久化。文件菜单中的“分享(T)...”移除；个人/企业空间在全应用统一改名为模板库，平台空间保留“平台共享空间”。不新增进程、服务端或部署单元，不修改商城后端接口。

## Technical Context

**Language/Version**: TypeScript 5.x（Electron 桌面端，Node ≥22，React 18 + Fabric.js）

**Primary Dependencies**: Electron、React、electron-vite、Vitest、Playwright；现有 cloud/mall IPC（`src/main/ipc/registerMallIpc.ts`、`src/main/mallRepository.ts`）、模板 IPC（`src/main/ipc/registerTemplateIpc.ts`）、LSdx 导入（`src/renderer/src/io/lsdxImport.ts`）、模板序列化（`src/renderer/src/io/msdx.ts`）。

**Storage**: 现有本机模板目录与 `share.*` 个人/企业云端存储；新增两个本地偏好字段（保存后是否提示上传、上次打开模板入口），随 `AppOptions` 存放在现有 localStorage 设置中。不新增数据库或文件格式。

**Testing**: Vitest（unit/contracts/integration）+ Playwright Electron（E2E）；渲染层上传编排建议单测，IPC/路径校验走 integration，打开/上传/保存提示走 E2E。

**Target Platform**: Windows / macOS / Linux 桌面端。

**Project Type**: Electron 桌面应用（`app/src/{main,preload,renderer,shared}`）。

**Performance Goals**: 打开模板页到个人/企业库首屏在正常网络下 ≤5 秒；批量上传逐文件串行处理，UI 保持可操作并持续显示进度；本机保存不因云上传提示或网络失败而回滚。

**Constraints**:
- 不新增主进程服务、部署单元或商城后端接口；复用现有 `share.*` 与 `template.*` IPC。
- 批量上传逐文件串行，避免并发压垮远端；部分失败不回滚已成功文件。
- `.lsdx` 必须复用现有导入器，不在新链路中复制解析逻辑。
- 新 IPC 仅用于多文件选择，路径必须经现有 `pathAccess` 授权与校验。
- 云上传提示只在保存本机文件后出现，不阻塞/回滚本机保存。
- 个人/企业命名统一；平台共享空间保留原名。

**Scale/Scope**: 现有模板库上限 1000 个模板 / 256 MB，个人/企业云端配额由商城返回；批量上传不设额外硬上限，受目标库配额与单次选择文件数约束；影响 1 个新打开弹窗、1 个上传提示弹窗、1 个批量上传编排模块、1 个多选文件 IPC、若干现有模板/共享空间 UI 与 i18n。

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

| 原则 | 检查 | 结论 |
|------|------|------|
| I. 测试先行（TDD） | 每个新行为先写复现/失败测试：多选 IPC、批量上传编排、lsdx 转换、冲突处理、打开页、保存提示、命名与分享移除 | PASS（任务按测试先行排序） |
| II. 先澄清，不猜测 | 已澄清命名范围、保存提示范围、同名判重范围、总入口命名；无遗留 NEEDS CLARIFICATION | PASS |
| III. 巨大架构变更先确认 | 不新增进程/服务/部署单元；新增一个 additive IPC 通道与两个本地偏好字段；不改变商城后端契约 | PASS（可回滚：移除新入口/字段即可） |
| 分层约束 | renderer 通过 preload facade 调 IPC；主进程负责文件对话框与路径授权；协议/存储逻辑不进入编辑器 | PASS |
| 设备/数据差异 | 不涉及打印机协议；个人/企业权限沿用现有 `share` 规则 | PASS |

**Post-Design Re-check**: 设计未引入第二套数据源解析、未复制 `.lsdx` 解析、未改变商城 API；新增 `dialog:pickFiles` 仅扩展白名单 IPC，回滚路径清晰。PASS。

## Project Structure

### Documentation (this feature)

```text
specs/021-template-library/
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── contracts/
│   └── template-library-contract.md
├── checklists/
│   └── requirements.md
└── tasks.md              # /speckit-tasks 输出，不由本命令创建
```

### Source Code (repository root)

```text
app/src/
├── main/
│   ├── ipc/registerFileIpc.ts          # 新增 dialog:pickFiles（多选 + 路径授权）
│   ├── ipc/registerTemplateIpc.ts      # 复用 openPath 读取模板内容
│   └── ipc/registerMallIpc.ts          # 复用 share.* 内容/文件夹 API
├── preload/index.ts                    # 暴露 pickFiles + MaxLabelAPI 类型
├── shared/
│   ├── ipcContract.ts                  # IPC_CHANNELS.pickFiles 与类型
│   └── i18n/{menu,property,messages}.*  # 模板库命名、错误与提示文案
└── renderer/src/
    ├── App.tsx                         # 打开模板入口、保存后提示、命名入口
    ├── dialogs/
    │   ├── OpenTemplateDialog.tsx      # 新增：本机文件/个人模板库/企业模板库
    │   ├── CloudUploadPromptDialog.tsx # 新增：保存后上传 + 目标选择 + 不再提示
    │   ├── OptionsDialog.tsx           # 新增“恢复保存后上传提示”设置
    │   ├── ShareSpaceDialog.tsx        # 批量上传/命名更新
    │   └── TemplateLibDialog.tsx       # 本机模板库保持现状
    ├── pages/start/
    │   ├── StartPage.tsx               # 导航命名与打开入口
    │   └── StartSpacePanel.tsx         # 批量上传/命名更新
    ├── features/
    │   ├── cloud/                      # 新增共享库浏览/批量上传/转换编排
    │   │   ├── useShareLibrary.ts
    │   │   ├── templateUploadBatch.ts
    │   │   ├── templateDestination.ts
    │   │   ├── TemplateLibraryDestinationPicker.tsx
    │   │   ├── openTemplateState.ts
    │   │   └── cloudUploadPrompt.ts
    │   ├── commands/appMenus.ts        # 移除文件菜单分享项
    │   └── shell/{modalTypes,ModalHost}.tsx
    ├── io/lsdxImport.ts                # 复用导入，不修改解析逻辑
    └── io/msdx.ts                      # 复用序列化/内容识别

app/tests/
├── unit/renderer/                      # 批量编排、目标/偏好、打开页状态
├── integration/main/                   # pickFiles 路径授权/多选
├── contracts/                          # IPC/类型契约
└── e2e/start-space-panel.spec.ts       # 扩展批量上传/命名/入口
    e2e/open-template.spec.ts           # 新增打开页/保存提示/分享移除
```

**Structure Decision**: 沿用现有单 Electron 项目分层。新增的共享库浏览/批量上传逻辑放在 `renderer/src/features/cloud/`，只消费现有 `share.*` IPC；主进程只新增多文件选择与路径授权，不复制云端业务逻辑。`TemplateLibDialog`（本机模板库）保持不变。

## Phase 0: Research

已完成，见 [research.md](./research.md)。关键结论：

- 新“打开模板”用独立弹窗，三入口；个人/企业库复用现有 `share.*` 数据接口。
- 批量上传由渲染层串行编排；多选通过新增 `dialog:pickFiles`；`.lsdx` 复用 `importLsdx` + `toMsdx`。
- 同名冲突在同一目标文件夹内判定；冲突逐个询问，覆盖复用 `share.content.update`，跳过/重命名走 create。
- 保存后提示通过新的 `AppOptions.cloudUploadPromptDisabled` 偏好与独立弹窗实现；仅本机文件保存触发，云来源文档沿用现有覆盖/另存提示。
- 打开页“上次使用入口”通过 `AppOptions.lastOpenTemplateSource` 持久化；无记录时默认本机文件。
- 命名统一在 UI/i18n 层完成；文件菜单仅移除分享项。

## Phase 1: Design & Contracts

已完成：

- 数据模型：[data-model.md](./data-model.md)
- UI/IPC 契约：[contracts/template-library-contract.md](./contracts/template-library-contract.md)
- 验证指南：[quickstart.md](./quickstart.md)

### 实现里程碑（供 tasks.md 排序）

| 里程碑 | 内容 |
|--------|------|
| M1 | 多选文件 IPC、批量上传编排（读取/转换/逐文件结果）、同名询问 |
| M2 | 统一“打开模板”弹窗与三入口；个人/企业库浏览/打开 |
| M3 | 本机保存后云上传提示、目标选择、“不再提示”偏好与设置恢复 |
| M4 | 全应用模板库命名、文件菜单分享移除、i18n/帮助 |
| M5 | 单测/集成/E2E 回归与文档收尾 |

## Complexity Tracking

无宪法违规。新增复杂度仅为“打开模板弹窗 + 批量编排 + 两个本地偏好字段”，均通过现有 IPC/共享库边界隔离；不新增服务端或第二套协议。

## Implementation Status (2026-12-02)

- 统一“打开模板”弹窗已接入：本机文件/个人模板库/企业模板库、上次入口持久化。
- 个人/企业模板库支持批量 `.msdx`/`.lsdx` 上传；`.lsdx` 复用现有导入器转 `.msdx`；同名按目标文件夹逐个询问覆盖/跳过/重命名。
- 本机文件保存后按开关提示上传；支持个人/企业库与文件夹选择、“不再提示”持久偏好与系统设置恢复。
- 文件菜单分享入口移除；个人/企业空间全应用改名为模板库，平台共享空间保留。
- 已通过：`npm test`（全量 Vitest）、`npm run typecheck`、相关 E2E（打开页、批量上传、保存提示、菜单/命名、既有起始页/打印设置）。
- Phase 8 收敛完成：新流程 i18n、批量编排集成测试、进度弹窗取消语义。
