# Data Model: 模板库打开、批量上传与本地保存云同步

**Feature**: `021-template-library` | **Date**: 2026-12-02

本文件描述本次特性新增/复用的数据结构与校验规则。不新增云端数据库表；复用现有 `share.*` 数据模型与模板 JSON 格式。

## 1. 复用实体

### 1.1 ShareSpaceOverview（现有）

个人/企业库的容量与权限概览。

| 字段 | 含义 |
|------|------|
| `personal.edition/quotaBytes/usedBytes/remainingBytes/canUpload` | 个人库版本、配额、已用/剩余、是否可上传 |
| `enterprise.orgId/orgName/edition/seatActive/licenseActive/isAdmin/quotaBytes/usedBytes/remainingBytes/canUpload/readOnly` | 企业库身份、席位/授权、配额与只读状态 |

### 1.2 ShareContentItem（现有）

库内模板/内容条目；本特性只处理 `contentType = 1`（模板）。

| 字段 | 含义 |
|------|------|
| `id` | 云端内容 ID |
| `scope` | `1` 个人库，`2` 企业库 |
| `folderId` | 所属文件夹；个人根目录为 `null`；浏览“全部内容”使用查询 null，不能作为上传目标；企业上传需具体文件夹 |
| `contentType` | `1` 模板 |
| `name` | 模板名（含扩展名） |
| `sizeBytes/widthMm/heightMm/category/keywords` | 元数据 |
| `createTime` | 创建/上传时间；打开页显示该时间（现有接口无独立更新时间） |
| `thumb` | 后端预览图（可空） |
| `canDelete` | 当前用户删除权限 |

### 1.3 ShareFolderItem（现有）

个人库可多层（`parentId`），企业库单层；用于目标选择与同名判重范围。

| 字段 | 含义 |
|------|------|
| `id/name/parentId` | 文件夹标识、名称、父级 |
| `memberCount/contentCount/usedBytes/canManage` | 成员数、内容数、已用空间、管理权限 |

### 1.4 CloudOrigin（现有）

从云库打开的文档来源；保存时用于“覆盖云端/保存本机”判断。

| 字段 | 含义 |
|------|------|
| `id/scope/folderId/name/context` | 云端内容身份与商城上下文 |
| `pendingLsdxDeleteId` | `.lsdx` 覆盖保存后待删除旧 ID |

## 2. 新增/扩展实体

### 2.1 TemplateLibraryDestination（新增，渲染层）

上传目标。

| 字段 | 类型 | 规则 |
|------|------|------|
| `scope` | `1 \| 2` | 1=个人库，2=企业库 |
| `folderId` | `number \| null` | 上传目标：个人 `null` 或 `0` 均表示根目录；企业上传必须具体文件夹。浏览用的“全部内容”不是上传目标 |
| `label` | `string` | 界面展示的库/文件夹路径 |

**校验**：个人库需登录且 `overview.personal.canUpload`；企业库需 `seatActive && licenseActive && !readOnly` 且目标文件夹可写；不可写时不进入上传批次。

### 2.2 OpenTemplateSource（新增，渲染层）

打开模板弹窗的入口。

| 值 | 含义 |
|----|------|
| `local` | 本机文件（原生文件选择/最近模板） |
| `personal` | 个人模板库 |
| `enterprise` | 企业模板库 |

**规则**：默认停留在上次使用入口；该值由 `AppOptions.lastOpenTemplateSource` 持久化，无记录/非法值时回落 `local`。个人/企业入口在未登录/无席位时展示状态说明，而不是空白。

### 2.3 BatchTemplateUploadItem（新增，渲染层）

批量上传的逐文件状态。

| 字段 | 类型 | 含义/规则 |
|------|------|-----------|
| `key` | `string` | 本次批次内稳定标识（路径 + 序号） |
| `sourcePath` | `string` | 用户选中的本机文件路径 |
| `sourceName` | `string` | 原文件名（含扩展名） |
| `format` | `'msdx' \| 'lsdx'` | 由扩展名/内容识别 |
| `targetName` | `string` | 上传名；`.lsdx` 必须改为 `.msdx` |
| `status` | `'pending' \| 'converting' \| 'uploading' \| 'success' \| 'failed' \| 'skipped'` | 逐项状态 |
| `warnings` | `string[]` | `.lsdx` 转换告警 |
| `error` | `string?` | 失败/跳过原因 |
| `cloudId` | `number?` | 成功后的云端 ID |

**状态迁移**：`pending → converting → uploading → success|failed`；冲突/用户取消可 `pending|converting|uploading → skipped`。已 `success` 的项不可回滚。

### 2.4 BatchTemplateUploadResult（新增，渲染层）

| 字段 | 类型 | 含义 |
|------|------|------|
| `items` | `BatchTemplateUploadItem[]` | 逐项结果 |
| `successCount/failureCount/skippedCount` | `number` | 汇总 |
| `canceled` | `boolean` | 是否用户取消剩余文件 |
| `retryable` | `BatchTemplateUploadItem[]` | 失败且可重试的项（源文件仍可读取） |

**规则**：`success + failure + skipped = 选中文件数`；不得出现既未成功也未失败/跳过的项。重试只处理 `retryable` 项，不重复已成功项；配额/权限类失败在目标修复前不得自动重试。

### 2.5 AppOptions 扩展

| 字段 | 类型 | 默认 | 含义 |
|------|------|------|------|
| `cloudUploadPromptDisabled` | `boolean` | `false` | 用户勾选“不再提示”后为 `true`；`OptionsDialog` 可重置为 `false` |
| `lastOpenTemplateSource` | `'local' \| 'personal' \| 'enterprise'` | `'local'` | 打开模板页上次使用的入口 |

**持久化**：随现有 `AppOptions` 存入 localStorage；缺失/非法值分别回落 `false` 与 `'local'`。

### 2.6 CloudUploadRequest（新增，渲染层状态）

保存后提示的运行时状态。

| 字段 | 含义 |
|------|------|
| `docName` | 默认上传名（本机文件名去扩展名 + `.msdx`） |
| `content` | 当前文档 `toMsdx` 内容 |
| `widthMm/heightMm` | 标签尺寸 |
| `destination` | 用户选择的 `TemplateLibraryDestination` |
| `resolve` | 上传/跳过/取消的结果回传 |

**规则**：同一时刻最多一个请求；文档关闭/切换标签时请求随保存结果结束，不在后台静默重试。

## 3. 同名与唯一性

- 同名判定范围：`scope` + `folderId` 相同的目标文件夹；不同文件夹允许同名；个人库与企业库不互相判重。
- 名称比较：上传名精确匹配（大小写不敏感或后端语义为准；实现前以现有 `share.content.page` 返回名称为准）；冲突必须逐文件询问。
- 覆盖：复用原 `id` 调用 `share.content.update`；跳过：不写入；重命名：新名称走 `share.content.create`。

## 4. 模板内容与格式

- `.msdx`：读取现有内容字符串，校验为有效模板 JSON；上传名保持 `.msdx`。
- `.lsdx`：`importLsdx` → `doc` + `warnings` → `toMsdx(doc)`；上传名改为 `.msdx`；转换警告随项展示。
- 内容大小与数量：沿用云端配额、单文件限制与现有 1000/256 MB 本地/云端限制；超限逐项失败并给出原因。

## 5. 权限与可见性

- 个人库：登录态 + `overview.personal.canUpload`；未登录时打开页可浏览提示登录，不允许上传。
- 企业库：`seatActive && licenseActive && !readOnly`；文件夹级 `canWriteFolder`/成员可见性沿用现有规则。
- 管理员/普通成员：管理操作（建文件夹/可见成员）沿用现有 `canManageFolder`；本特性不新增角色。
