# Contract: 模板库打开、批量上传与保存后云上传

**Feature**: `021-template-library` | **Version**: 1 | **Date**: 2026-12-02

本契约定义本次特性新增的 IPC、UI 交互边界与批量上传结果语义。不改变现有 `share.*` 商城接口的服务端契约。

## 1. IPC 新增：`dialog:pickFiles`

### 请求

```ts
pickFiles(opts?: {
  filters?: Array<{ name: string; extensions: string[] }>
}): Promise<{
  ok: boolean
  paths?: string[]
  failures?: Array<{ path: string; message: string; messageKey?: string }>
  message?: string
  messageKey?: string
}>
```

### 行为

- 使用系统多选打开对话框（`openFile` + `multiSelections`）。
- 用户取消：`{ ok: false, paths: [] }`（页面不得报错）。
- 选中路径逐个执行 `grantPath(path, ['read'])`；授权失败的路径放入 `failures`，成功路径进入 `paths`，不阻断其他路径。
- 返回绝对路径数组与逐路径失败；不读取文件内容（由 `template:openPath` 读取）。
- E2E 钩子：`MAXLABEL_PICK_PATHS`（分隔符与现有环境变量约定一致，建议 `path.delimiter`），用于绕过原生对话框；未设置时走真实对话框。

### 复用

- `template:openPath(filePath)` 读取/解码内容；仅接受已授权路径与模板扩展名。
- `share.content.page/create/update` 用于目标库查询、创建、覆盖。
- `share.overview/folders/personalFolders` 用于目标选择与权限。

**禁止**：渲染层直接拼接绝对路径或调用 `fs`；所有文件访问必须经上述 IPC。

## 2. UI 契约：OpenTemplateDialog

### 输入

```ts
interface OpenTemplateDialogProps {
  options: AppOptions
  member: MallMember | null
  initialTab?: 'local' | 'personal' | 'enterprise'
  onClose: () => void
  onOpenLocal: () => void                         // 调用现有原生打开流程
  onOpenCloud: (content: string, name: string, origin: CloudOrigin) => void
  onLogin: () => void
}
```

### 行为

- 三个入口/页签：“本机文件”“个人模板库”“企业模板库”；默认 `initialTab`，无记录为 `local`。
- 本机文件页：提供“浏览本机文件”与最近模板；点击后关闭弹窗并调用 `onOpenLocal`。
- 个人/企业页：调用 `useShareLibrary`，展示名称、创建/上传时间、大小、缩略图、打开按钮；支持个人文件夹；企业文件夹按现有权限过滤。
- 未登录/无企业席位/授权到期：显示状态说明 + 登录/联系管理员；不展示可写的假入口。
- 打开成功：把内容与 `CloudOrigin` 交给现有 `loadCloudContent`/打开链路；在新标签页打开，不替换当前页；标签页关闭/退出仍复用现有未保存保护。
- 加载中/空库/错误：分别显示 loading、空状态、可重试错误；不得用空列表冒充加载失败。

## 3. UI 契约：CloudUploadPromptDialog

### 输入

```ts
interface CloudUploadPromptDialogProps {
  options: AppOptions
  docName: string
  destination?: TemplateLibraryDestination
  onClose: () => void
  onUpload: (destination: TemplateLibraryDestination, disablePrompt: boolean) => Promise<void>
  onChooseDestination: () => Promise<TemplateLibraryDestination | undefined>
}
```

### 行为

- 本机文件保存成功后、且 `cloudUploadPromptDisabled=false` 时显示；本机模板库保存不显示；云来源文档保存走现有 `askCloudSave`，不显示本提示。
- 选项：“上传”“暂不上传”“不再提示”。
- “上传”必须先选择目标（个人/企业库 + 可写文件夹）；无目标/无权限时禁止上传并说明原因。
- “不再提示”勾选后持久化 `options.cloudUploadPromptDisabled=true`；`OptionsDialog` 提供重新开启。
- 上传失败：保留本机文件，显示失败原因与重试入口；不标记文档为已同步云端。
- 关闭/取消：等同暂不上传，不产生云模板。

## 4. 批量上传编排契约

### 输入

```ts
interface BatchUploadRequest {
  context: MallContext
  destination: TemplateLibraryDestination
  paths: string[]
  category?: string
  keywords?: string
}
```

### 输出

```ts
interface BatchUploadResult {
  items: BatchTemplateUploadItem[]
  successCount: number
  failureCount: number
  skippedCount: number
  canceled: boolean
  retryable: BatchTemplateUploadItem[]
}
```

### 规则

- 仅处理个人/企业库的模板（`contentType=1`）；非模板类型与平台空间保持原上传路径。
- 个人上传目标 `folderId=null` 或 `0` 均表示根目录；浏览用的“全部内容”不能作为上传目标；企业目标必须是具体文件夹。
- 逐文件串行；每个文件的状态按 `pending → converting → uploading → success|failed|skipped` 迁移。
- `.lsdx`：`importLsdx` → `toMsdx`；`targetName` 必须以 `.msdx` 结尾；转换 warnings 保留在 item。
- 同名：按 `scope + folderId` 查询现有条目，精确匹配名称；每个冲突调用 UI 选择覆盖/跳过/重命名。
  - 覆盖：`share.content.update`（保留 id）。
  - 跳过：`status='skipped'`，不写入。
  - 重命名：`share.content.create`（新名称）。
- 部分失败：已成功项保留，继续后续项；结果汇总 `success + failure + skipped = 总数`；失败项进入 `retryable`（源文件仍可读取时），重试不重复已成功项。
- 取消：停止未开始项，标记 `skipped`，已成功项保留。
- 配额/权限/网络错误：上传前能判定的配额/权限问题阻止整批；上传中出现的逐项 `failed` 并附原因，不整体回滚；目标修复前允许重试 `retryable`。

## 5. 命名与分享契约

- 总入口显示“模板库”；子项“个人模板库/企业模板库/平台共享空间”。
- 打开模板页、起始页导航、菜单、帮助不得出现独立的“共享空间”总入口或个人/企业旧称（“个人空间/企业空间/个人共享空间/企业共享空间/个人云空间/企业云空间”）；“平台共享空间”是唯一例外，按精确标签保留。
- 文件菜单不得再出现“分享(T)...”及等价菜单命令；其它既有分享入口不在本次范围。
- 模板上传入口以“上传”命名，不以“分享”命名；既有云端模板/共享数据不删除。

## 6. AppOptions 契约

```ts
interface AppOptions {
  // 现有字段...
  cloudUploadPromptDisabled: boolean
  lastOpenTemplateSource: 'local' | 'personal' | 'enterprise'
}
```

- `cloudUploadPromptDisabled` 默认 `false`，`lastOpenTemplateSource` 默认 `'local'`；缺失/非法值分别回落默认值。
- 与现有 `loadOptions`/`saveOptions`/`normalizeAppOptions` 同源持久化。
- `cloudUploadPromptDisabled` 只为“保存本机文件后是否提示上传”服务；`lastOpenTemplateSource` 只为打开页默认入口服务。

## 7. 错误与文案

| 场景 | 必需行为 |
|------|----------|
| 多选取消 | 不报错、不产生批次 |
| 文件读取/解码失败 | 该项 failed，附文件名与原因，其余继续 |
| `.lsdx` 转换失败 | 该项 failed，附转换错误；不生成空模板 |
| 目标不可写/配额不足 | 上传前阻止批次，说明个人/企业原因 |
| 同名冲突 | 逐文件覆盖/跳过/重命名，不静默覆盖 |
| 保存后上传失败 | 本机保存保持成功；提示原因与重试 |
| 未登录/商城地址未配置 | 本机打开/保存可用；库入口说明并给登录/配置路径 |
| 企业席位/授权失效 | 打开/上传说明原因；不越权写入 |

## 8. 测试契约

- 单测：批量编排的成功/失败/取消/冲突/转换/重试/配额、偏好读写（含 last-used）、打开页默认/权限状态。
- 集成：`dialog:pickFiles` 多选/授权失败/取消；`share.*` 调用顺序（page → create/update）。
- E2E：三入口打开、新标签页行为、批量 `.msdx`/`.lsdx` 上传、同名询问、配额错误、保存后提示/不再提示、命名与分享移除。
- E2E 使用 `MAXLABEL_PICK_PATHS` 模拟多选，避免依赖原生对话框。
