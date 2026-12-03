# Phase 0 Research: 模板库打开、批量上传与本地保存云同步

**Feature**: `021-template-library` | **Date**: 2026-12-02

**Sources**: `specs/021-template-library/spec.md`；现有渲染层/主进程代码；现有测试（`tests/e2e/start-space-panel.spec.ts`、`tests/integration/main/mall-repository.test.ts`、`tests/unit/renderer/start-page.test.ts`）。

## 1. 现状事实

### 1.1 打开模板

- `File > 打开` 与起始页“打开”都调用 `window.maxlabel.openTemplate()`，只弹出本机文件选择器；`.lsdx` 在 `App.tsx` 的 `handleOpen` 中由 `importLsdx` 转换后打开。
- `StartPage` 已提供“个人空间/企业空间/平台共享空间”入口，右侧 `StartSpacePanel` 可浏览共享内容；但打开模板入口没有复用这些入口。
- `ShareSpaceDialog` 已实现个人/企业/平台内容浏览、文件夹、上传、打开与云来源 `CloudOrigin` 传递。

### 1.2 模板库上传

- `StartSpacePanel` 的“上传文件”使用 `window.maxlabel.pickFile`，只支持单文件；模板分类扩展名包含 `msdx`，不包含 `lsdx`。
- `ShareSpaceDialog` 的上传同样只支持单文件。
- 云端内容写入有两条现有路径：
  - `share.content.upload(context, payload, filePath)`：multipart 上传原文件。
  - `share.content.create(context, payload)`：直接提交内容字符串，现有“保存当前模板”使用它。
- 模板序列化由 `io/msdx.ts` 的 `toMsdx` 提供；`.lsdx` 解析由 `io/lsdxImport.ts` 提供。
- 云端列表/文件夹/权限/配额由 `share.*` IPC 提供；企业写入需 `seatActive`/`licenseActive`，文件夹权限由现有 `canWriteFolder` 等规则决定。

### 1.3 保存与分享

- `App.tsx` 的 `saveTab` 负责本机文件保存；云来源文档在保存前已有 `askCloudSave`（覆盖云端/保存本机）。
- 本机模板库由 `TemplateLibDialog` 管理，保存入口独立，当前不触发云上传。
- 文件菜单在 `appMenus.ts` 中曾含 `分享(T)...`，打开 `cloudtpl`；本次移除该入口及旧版云模板库。

## 2. 关键决策

### D1. 统一“打开模板”弹窗，而不是改造原生文件对话框

**Decision**: 新增 `OpenTemplateDialog`，提供“本机文件/个人模板库/企业模板库”三个入口；File > Open 与起始页“打开”都打开该弹窗。本机文件入口再调用现有原生文件选择流程。

**Rationale**: 原生文件对话框无法承载云端库浏览；独立弹窗可复用现有 `share.*` 数据与 `CloudOrigin` 打开链路，同时不改动原生打开行为。打开库模板沿用现有 `openDoc`/`loadCloudContent` 的新标签页行为，不替换当前页；`lastOpenTemplateSource` 持久化上次入口。

**Alternatives**:
- 直接复用 `ShareSpaceDialog`：包含上传/删除/文件夹管理等大量管理操作，不适合“只选模板打开”。
- 在起始页嵌入：文件菜单打开时不在起始页，无法统一入口。

### D2. 抽取轻量共享库浏览层，不复制云端权限逻辑

**Decision**: 在 `renderer/src/features/cloud/` 新增 `useShareLibrary`（或等价 hook），封装个人/企业库的概览、文件夹、分页列表与错误状态；`OpenTemplateDialog` 与批量上传目标选择共用。现有 `StartSpacePanel` 可逐步采用，但本次不强制重写其卡片布局。

**Rationale**: 打开页与目标选择都需要相同的库/文件夹/分页逻辑；复制会再次产生权限与分页口径漂移。

**Alternatives**: 直接嵌入 `StartSpacePanel`（耦合起始页样式与上传/分类逻辑）；完全复制请求代码（维护成本高）。

### D3. 批量上传在渲染层串行编排，服务端不需要新接口

**Decision**: 新增 `dialog:pickFiles` 多选文件 IPC；渲染层逐个读取/转换/上传，串行执行并维护逐项状态。上传模板统一使用 `share.content.create`（内容字符串）而不是 multipart 原文件，以便 `.lsdx` 转换后上传、并复用现有“保存当前模板”路径。

**Rationale**: 服务端已有单文件上传与内容创建接口；批量是客户端编排，不需要商城新增批量端点。串行避免瞬时并发压力，并让部分失败/取消语义可控。

**Alternatives**:
- 服务端新增批量上传接口（超出本仓库范围，且需要商城配合）。
- 并行上传（更快但配额/权限失败时结果难以归因，且对服务端压力大）。

### D4. lsdx 转换复用现有导入器

**Decision**: 对每个 `.lsdx` 文件调用 `importLsdx`，使用返回的 `doc` 与 `warnings`；再用 `toMsdx` 生成 `.msdx` 内容，上传名改为 `.msdx`。转换失败的文件标记失败，继续处理其余文件。

**Rationale**: 现有导入器已覆盖字体、数据源、版式兼容；新链路复制解析会分叉。转换警告必须展示，避免用户误以为无损。

**Alternatives**: 调用后端转换（无此接口）；直接上传 `.lsdx` 原文件（目标库会保留旧格式，违反“自动转 msdx”）。

### D5. 同名冲突按目标文件夹判定，逐文件询问

**Decision**: 上传前按目标 `scope`/`folderId` 分页查询现有模板，名称精确匹配（仅同文件夹）；每个冲突弹窗选择覆盖/跳过/重命名。覆盖复用 `share.content.update`（保留 id），跳过不写入，重命名用新名称 `create`。

**Rationale**: 文件夹是用户的组织边界；不同文件夹允许同名。逐文件询问避免批量静默覆盖。

**Alternatives**: 整个库判重（跨文件夹冲突过多）；默认覆盖/跳过（用户已在 clarify 中选择逐文件询问）。

### D6. 保存后上传提示独立于现有云来源保存流程

**Decision**: 在本机文件保存成功后，由 `App.tsx` 触发 `CloudUploadPromptDialog`；仅当文档没有 `cloudOrigin` 且用户未关闭提示时显示。新增 `AppOptions.cloudUploadPromptDisabled` 持久化偏好；`OptionsDialog` 提供重新开启入口。保存到本机模板库不触发。

**Rationale**: 云来源文档已有“覆盖云端/保存本机”流程，重复提示会造成双重选择。独立偏好让用户可关闭打扰，同时保留手动上传路径。

**Alternatives**: 在保存队列内同步弹窗（可能阻塞队列/其他保存）；每次保存都提示且不可关闭（用户已选择可关闭方案）。

### D7. 命名统一在 UI/i18n 层完成，平台保留例外

**Decision**: 总入口“模板库”，子项“个人模板库/企业模板库/平台共享空间”；起始页、打开弹窗、共享空间弹窗、菜单/帮助统一使用新称。移除文件菜单“分享(T)...”及等价菜单项；其它既有分享入口不在本次范围。

**Rationale**: 用户已确认全应用改名与仅移除文件菜单分享；平台空间不是个人/企业模板库，保留原名避免误改其语义。旧版 `mall.templates` 云模板库不再提供用户入口。

**Alternatives**: 保留“共享空间”总入口（用户已否决）；连平台一起改名（未被要求，影响范围更大）。

### D8. 多文件选择使用新 IPC，并保留 E2E 覆盖钩子

**Decision**: 在 `registerFileIpc.ts` 增加 `dialog:pickFiles`（`properties: ['openFile', 'multiSelections']`），返回路径数组并逐个 `grantPath`；支持 `MAXLABEL_PICK_PATHS` 环境变量用于 E2E（与现有 `MAXLABEL_PICK_PATH`/`MAXLABEL_OPEN_PATH` 同模式）。读取内容复用 `template:openPath`。

**Rationale**: 现有 `pickFile` 只返回单路径；多选需要主进程对话框能力。复用 `openTemplatePath` 可继续走路径授权、大小限制与 `.lsdx` 编码解码。

**Alternatives**: 循环调用单文件选择器（体验差）；在渲染层使用 HTML file input（Electron 沙箱/路径获取不一致）。

### D9. 测试策略

**Decision**:
- 单测：批量编排（成功/失败/取消/冲突）、目标选择、偏好读写、打开页状态。
- 集成：`pickFiles` 路径授权/多选返回；`share.content.create/update/page` 的冲突与覆盖调用顺序。
- E2E：打开模板页三入口、上次入口、新标签页；批量上传含 `.lsdx`；保存后提示与“不再提示”；文件菜单无分享；命名。
- 复用/扩展 `tests/e2e/start-space-panel.spec.ts` 的 IPC stub 方式。

## 3. 风险与缓解

| 风险 | 影响 | 缓解 |
|------|------|------|
| 商城后端对同名 `create` 的行为与本地判定不一致 | 覆盖/重命名结果偏差 | 冲突时走 `page` 查询；覆盖用 `update` 保留 id；提交前用目标文件夹过滤 |
| `.lsdx` 转换告警被批量流程淹没 | 用户误以为无损 | 逐文件结果中展示 warnings；提供汇总与查看入口 |
| 批量上传部分失败/取消 | 用户误以为全部成功 | 逐项状态 + 成功/失败/跳过汇总；已成功不回滚 |
| 保存后提示与现有云来源保存重复 | 双重弹窗 | 仅无 `cloudOrigin` 的本机文件保存触发；云来源走现有流程 |
| 新 IPC 路径未授权 | 文件读取失败/安全风险 | `pickFiles` 内逐个 `grantPath`；复用 `openTemplatePath` 的 `assertPathAccess` |
| 全应用改名遗漏 | 新旧称并存 | i18n key 统一 + E2E/单测断言旧称不存在（平台除外） |

## 4. 依赖

- 现有商城 `share.*` 接口：个人/企业库、文件夹、分页、创建/更新/删除、配额与权限。
- 现有模板 IPC：`template:openPath`、`template:saveTo`、`template:saveToLib`。
- 现有 `importLsdx`、`toMsdx`、`redactDocumentSecrets`。
- 现有 `AppOptions` localStorage 设置与 `OptionsDialog`。
