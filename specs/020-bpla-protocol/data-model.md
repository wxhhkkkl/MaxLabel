# Data Model: BPLA 协议兼容

**Feature**: `020-bpla-protocol` | **Date**: 2026-11-30

本文件描述本特性引入/扩展的数据结构与校验规则。实现必须保持现有 `PrinterConfig`、`LabelDoc`、`ResolvedPrintScene` 的边界，不把协议细节泄漏回编辑器。

## 1. 驱动标识

### CommandSet（扩展）

| 值 | 含义 | 校验 |
|----|------|------|
| `bpla` | 新北洋 BPLA V1.9 | 持久化、导入、UI 下拉、默认指令集均接受；未知值仍回退 `tspl` |

### PrinterLanguageFamily（扩展）

- `bpla` 族：名称词元匹配 `\bBPLA\b`。
- `BPLA` **不再**归入 `tspl` 族。
- `commandSetForLanguageFamily('bpla') = 'bpla'`。

## 2. BPLA 打印机配置（由现有 `PrinterConfig` 投影）

| 字段 | 来源 | BPLA 用途 | 规则 |
|------|------|-----------|------|
| `dpi` | `PrinterConfig.dpi` | 毫米↔点、标签尺寸、位图分辨率 | 203/300 为标准；其它正值按比例换算 |
| `speed` | `PrinterConfig.speed` | `P`/`S`/`p` 速度索引 A–T | 1–6 → A–T 线性映射并夹取 |
| `density` | `PrinterConfig.density` | `Hnn` 浓度 00–30 | 1–15 → 00–30 线性映射并夹取 |
| `printMode` | `PrinterConfig.printMode` | 热敏/热转印软 DIP | `default` 不发送；`thermal/transfer` 显式设置 |
| `labelType` | `PrinterConfig.labelType` | `<STX>e` 透射 / `<STX>r` 反射 / 连续纸 | `default` 不发送；`gap`/`mark`/`continuous` 对应 |
| `mediaHandle` | `PrinterConfig.mediaHandle` | 出纸/停止位/回退 | `tear/peel/cut/none` |
| `topOffsetMm` | `PrinterConfig.topOffsetMm` | 纵向打印偏移（点） | 正负号按手册 `K`/`JY` |
| `backfeedMm` | `PrinterConfig.backfeedMm` | 回退距离（点） | ≥0 |
| `profile` | `PrinterConfig.profile` | BPLA 机型档案（锚点/方向等） | 缺省 `generic` |
| `port` | `PrinterConfig.port` | 发送/查询 | 状态查询仅 TCP/COM/USB 原生直连 |

## 3. BPLA 标签作业（内部）

```ts
interface BplaLabelJob {
  unit: 'dot' | 'metric' | 'imperial'   // 本设计固定 dot
  labelWidthDots: number
  labelHeightDots: number
  copies: number
  feedEvery: number                     // :nnnn / cnn 出纸单位
  speedIndex?: string                   // A–T
  density?: number                      // 0–30
  records: BplaRecord[]
  warnings: ProtocolWarning[]
}
```

规则：

- `labelWidthDots/HeightDots` 必须 ≥1；超过打印头/缓冲能力 → `bpla-buffer-overflow` 错误。
- `copies` 1–9999；超出夹取并告警。
- `feedEvery` 1–9999；缺省 1。

## 4. BPLA 记录

```ts
type BplaRecord =
  | BplaTextRecord
  | BplaBarcodeRecord
  | BplaImageRecord
  | BplaGraphicRecord

interface BplaRecordBase {
  rotation: 1 | 2 | 3 | 4               // 1=0°,2=90°,3=180°,4=270°
  row: number                           // 0–9999，左下角原点
  col: number                           // 0–9999
}

interface BplaTextRecord extends BplaRecordBase {
  kind: 'text'
  font: BplaFontCode                    // '0'–'8' | '000'–'007' | 'P06'... | 'A00'... 
  xScale: 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8
  yScale: 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8
  data: string                          // ASCII，≤1024
}

interface BplaBarcodeRecord extends BplaRecordBase {
  kind: 'barcode'
  symbologyCode: string                 // 大写带 HRI / 小写不带
  wideOrRatio: string                   // 1–9/A–O
  narrow: string                        // 1–9/A–O
  heightDots: number                    // 001–999
  data: string
}

interface BplaImageRecord extends BplaRecordBase {
  kind: 'image'
  mode: 'direct'                        // 直接下载到打印缓冲区
  widthDots: number                     // 1–9999
  heightDots: number                    // 1–9999
  bytes: Uint8Array                     // 行编码，1=黑
}

interface BplaGraphicRecord extends BplaRecordBase {
  kind: 'graphic'
  shape: 'line' | 'rect' | 'polygon' | 'circle' | 'ellipse'
  thicknessDots: number
  params: Record<string, number>
}
```

校验：

- 所有记录坐标 0000–9999；越界 → 位图回退或裁剪。
- 文字数据含非 ASCII/换行 → 不构造原生记录。
- 条码数据不符合码制字符集 → 不构造原生记录。
- 位图宽高 1–9999；行编码长度 = `ceil(width/8) * height`。

## 5. BPLA 单位与换算

```ts
type BplaUnit = 'dot' | 'metric' | 'imperial'
interface BplaGeometry {
  dpi: number
  labelHeightDots: number
  mmToDots(mm: number): number         // round(mm / 25.4 * dpi)
  canvasBottom(yMm: number, heightMm: number): number  // labelHeightDots - mmToDots(yMm+heightMm)
}
```

不变量：

- 与画布几何唯一来源 `shared/print/geometry`、`bounds` 保持一致。
- 不在渲染层维护第二套坐标规则。
- 旋转按直角归一化；非直角旋转走位图。

## 6. BPLA 状态

```ts
interface BplaStatus {
  interpreterBusy?: boolean
  paperOut?: boolean
  ribbonOut?: boolean
  batchMode?: boolean
  printerBusy?: boolean
  paused?: boolean
  labelMissing?: boolean
  commError?: boolean
  initFlag?: boolean
  headOverheat?: boolean
  headUp?: boolean
  cutterTimeout?: boolean
  lostLabel?: boolean
  raw: string
  source: 'soh-a' | 'soh-f' | 'soh-g' | 'soh-h'
}
```

状态转换：

- `paused`：`SOH B` 在暂停/非暂停间切换；`SOH C` 停止当前打印；软复位 `SOH #` 清状态。
- 查询失败分类：`unsupported`（端口不支持）、`timeout`、`error`（打印机返回非法/错误）、`ok`。

## 7. BPLA 资源

```ts
interface BplaResource {
  module: 'A' | 'B'                    // A=RAM, B=FLASH
  kind: 'image' | 'font' | 'format'
  name?: string                        // ≤8 字符
  id?: string                          // 图片 ID 0001–0999
  widthDots?: number
  heightDots?: number
  bytes?: Uint8Array
}
```

规则：

- 图片 ID 不得为 0013/0269/0525/0781。
- 文件名 ≤8 字符；字体名称 ≤8 字符。
- FLASH 不支持压缩；删除 FLASH 不释放空间（按手册）。

## 8. 校准档案

```ts
interface BplaCalibrationProfile {
  id: string                            // 'generic' | 机型/固件
  textAnchor: 'box-bottom' | 'baseline' | 'box-top'
  barcodeAnchor: 'bar-bottom' | 'hri-bottom'
  imageRowOrder: 'top-down' | 'bottom-up'
  imageInvert: boolean
  widthByteOrder: 'little-endian' | 'big-endian'
  speedMap?: number[]                   // 6 档 → A–T 索引
  densityMap?: number[]                 // 15 档 → 0–30
}
```

`generic` 为手册默认；真机校准结果写入独立 profile，通过 `PrinterConfig.profile` 选择。禁止按品牌在业务层写条件分支。
