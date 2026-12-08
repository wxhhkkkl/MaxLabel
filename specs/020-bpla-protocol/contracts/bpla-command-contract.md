# Contract: BPLA 指令构造

**Feature**: `020-bpla-protocol` | **Version**: 2 | **Date**: 2026-12-02（BPLA V1.9）

本契约定义 `shared/print/bplaCommands.ts` 对外暴露的纯函数。所有函数：

- 不读取数据源、不访问 DOM/文件/端口；
- 参数非法时抛 `BplaCommandError`（含可读中文消息与字段名），或返回明确的 `undefined`（仅限“不能原生表达，应由调用方转位图”的判定函数）；
- 输出为字符串或 `{ text: string; binary?: Uint8Array }`，由 engine 转换为 `CommandSegment`。

## 1. 常量

```
SOH = 0x01, STX = 0x02, CR = 0x0D
```

## 2. 实时指令（手册 p8–11）

| 函数 | 输出 | 校验 |
|------|------|------|
| `bplaSoftReset()` | `\x01#` | — |
| `bplaStatusQueryA()` | `\x01A` | — |
| `bplaPause()` | `\x01B` | — |
| `bplaStop()` | `\x01C` | — |
| `bplaDisableRealtime()` | `\x01D` | — |
| `bplaBatchCountQuery()` | `\x01E` | — |
| `bplaStatusQueryF()` | `\x01F` | — |
| `bplaStatusQueryG()` | `\x01G` | — |
| `bplaStatusQueryH()` | `\x01H` | — |

## 3. 系统指令（手册 p12–30）

构造形式 `\x02<命令><参数>`，除特别说明不带 `<CR>`（手册中带 `<CR>` 的显式追加）。

| 函数 | 示例输出 | 参数校验 |
|------|----------|----------|
| `bplaInitFlag(n)` | `\x02#C1` | n∈{0,1} |
| `bplaPaperLength(dots)` | `\x02c0400` | 0–9999 |
| `bplaPrintCopies(n)` | `\x02E0050` | 1–9999 |
| `bplaFeedLabel()` | `\x02F` | — |
| `bplaPrintStored()` | `\x02G` | — |
| `bplaEnableRealtime()` | `\x02H` | — |
| `bplaHorizontalCopy(n, gapDots)` | `\x02h20040` | n 0–9；gap 0–9999 |
| `bplaEnterFormat()` | `\x02L` | — |
| `bplaMirrorLabel()` | `\x02l` | 切换 |
| `bplaUnit(unit)` | `\x02m` / `\x02N` / `\x02n` | 米制/点制/英制 |
| `bplaPrintPause()` | `\x02p` | — |
| `bplaClearAllModules()` | `\x02Q` | — |
| `bplaClearModule(m)` | `\x02qA` | A/B |
| `bplaTransmissiveSensor()` | `\x02e` | — |
| `bplaReflectiveSensor()` | `\x02r` | — |
| `bplaFeedSpeed(i)` | `\x02SA` | A–T |
| `bplaBufferWidth(dots)` | `\x02Kw0400` | 0–9999，≤打印头宽度 |
| `bplaRotateLabel(n)` | `\x02u1` | 0/1/缺省切换 |
| `bplaVersionQuery()` | `\x02v` | — |
| `bplaSensorValuesQuery()` | `\x02Y` | — |
| `bplaSelfTest()` | `\x02Z` | — |
| `bplaComment(text)` | `*text\r` | 不含 CR/LF |
| `bplaStopPosition(dots)` | `\x02f000` | 0–999 |
| `bplaVerticalAdjust(dots)` | `\x02JY+0016` | −9999–9999，带符号 4 位 |
| `bplaBufferWidthQuery()` | `\x02W` 系列 | 由维护入口使用 |
| `bplaFieldReplace(fieldNo, data)` | `\x02U01data\r` | 01–99，长度与原域一致（由调用方保证） |
| `bplaStoreFormat(module, name)` | `\x02sA12345678\r` | A/B，≤8 字符 |
| `bplaGrayMode(enabled)` | `\x02#D1` / `\x02#D0` | — |
| `bplaWatermark(name)` | `\x02#EWM001\r` | 文件名 1–8 字符 |
| `bplaDateTime(date)` | `\x02B3120220260930336` | 合法 Date；星期 1–7，儒略日自动计算 |
| `bplaHorizontalAdjust(dots)` | `\x02JX+1200` | −9999–9999，带符号 4 位 |
| `bplaSensorPositionMode('front'/'back')` | `\x02Js0` / `\x02Js1` | 前沿/后沿 |
| `bplaJapaneseAddressing(0/1)` | `\x02JJ1` | 0/1 |
| `bplaDefaultModule('A'/'B')` | `\x02XA\r` | A/B |
| `bplaFlashModelQuery()` | `\x02KU` | 手册无响应格式说明 |

## 4. 扩展指令（手册 p30–35）

| 函数 | 示例输出 | 校验 |
|------|----------|------|
| `bplaPrintOffset(dots)` | `\x02K+010` | −99–99，带符号 |
| `bplaFeedOffset(dots)` | `\x02Kf-010` | −99–99 |
| `bplaCalibrationMaxLength(dots)` | `\x02Kmnnnn` | 0–9999 |
| `bplaBufferWidthSet(dots)` | `\x02Kwnnnn` | 0–9999 |
| `bplaMemoryConfig({systemKb, widthDots})` | `\x02KMS0032:W0400\r` | 系统缓冲 ≥32KB |
| `bplaMemoryQuery()` | `\x02KQ` | — |
| `bplaFlashModelQuery()` | `\x02KU` | 查询 FLASH 型号（V1.9 扩展指令表） |
| `bplaSoftDip(dip, mask, value)` | `\x02j23020\r` / `\x02KD...` | dip 0–4，mask/value 两位十六进制 |

## 5. 标签格式指令（手册 p35–45）

| 函数 | 示例输出 | 说明 |
|------|----------|------|
| `bplaBeginLabel()` | `\x02L\r` | 进入格式模式 |
| `bplaEndPrint()` | `E\r` | 结束并打印 |
| `bplaEndNoFeed()` | `e\r` | 结束打印不出纸 |
| `bplaEndNoPrint()` | `X\r` | 结束不打印 |
| `bplaCopies(n)` | `Q0002\r` | 1–9999 |
| `bplaFeedEvery(n)` | `:0001\r` / `c01\r` | 1–9999 / 1–99 |
| `bplaBitMode(mode)` | `A1\r` | 1 异或/2 透明/3 不透明/4 反色 |
| `bplaColumnOffset(dots)` | `C0000\r` | 0–9999 |
| `bplaRowOffset(dots)` | `R0000\r` | 0–9999 |
| `bplaDarkness(n)` | `H20\r` | 0–30 |
| `bplaSpeed(i)` | `PA\r` | A–T |
| `bplaBackSpeed(i)` | `pA\r` | A–T |
| `bplaForwardSpeed(i)` | `SA\r` | A–T |
| `bplaCharSpacing(dots)` | `g+01\r` | −99–99 带符号 |
| `bplaMirrorFields()` | `M\r` | 切换 |
| `bplaUnitInFormat(unit)` | `m\r`/`N\r`/`n\r` | |
| `bplaSlashedZero()` | `z\r` | 切换 |
| `bplaOrientation(vertical)` | `t1\r` / `t0\r` | |
| `bplaFieldTerminator(hex)` | `T0D\r` | 00–FF |
| `bplaGlobalRegisterStore(name)` | `GA\r` | A–P |
| `bplaGlobalRegisterCall(name)` | `\x02SA\r` | A–P；二维码记录禁用 |
| `bplaConsecutive(direction, step)` | `+01\r` / `-01\r` / `>01\r` / `<01\r` | 00–99 |
| `bplaConsecutivePosition(start, length)` | `&0006\r` | 两位 + 两位 |
| `bplaConsecutiveCopies(n)` | `^01\r` | 01–99 |
| `bplaEnglishFont(code)` | `#A9B13\r` | 按手册取值 |
| `bplaEnglishOffset(dots)` | `#B+010\r` | −999–999 |
| `bplaClearRegion(x, y, w, h)` | `#Q0100020003000100\r` | 0–9999 |
| `bplaCommentLine(text)` | `*text\r` | |
| `bplaRealtimeClock(template)` | `\x02TRSTU/EF/PQ\r` | 1–128 个可打印 ASCII 字符 |

## 6. 记录（手册 p47–55）

### 6.1 文本

```
bplaTextRecord({ rotation, font, xScale, yScale, row, col, data })
=> `${rotation}9${xScale}${yScale}${font}${pad4(row)}${pad4(col)}${data}\r`
```

- `font`：`000`–`008`（点阵字体 0–8）、`000`–`007`（字体 9 Courier）、`P06`–`P18`（ASD）。
- 数据最大 1024 字符；不得含 CR/LF。

### 6.2 条码

```
bplaBarcodeRecord({ rotation, code, wideOrRatio, narrow, height, row, col, data })
=> `${rotation}${code}${wideOrRatio}${narrow}${pad3(height)}${pad4(row)}${pad4(col)}${data}\r`
```

- `code` 来自 `BPLA_BARCODE_CODES`，大写带 HRI、小写不带。
- 二维条码（QR/PDF417）按手册示例使用 `wide='0'`、`narrow='0'`；一维码使用 1–9/A–O。
- Data Matrix 在 V1.9 没有记录定义，不进入原生映射，必须位图兜底。
- `height` 001–999；数据必须通过码制字符集校验。

### 6.3 图形

```
直线: `${rotation}X11${pad3(thickness)}${pad4(row)}${pad4(col)}L${pad3(w)}${pad3(h)}\r`
      `${rotation}X11${pad3(thickness)}${pad4(row)}${pad4(col)}l${pad4(w)}${pad4(h)}\r`（任一 >999）
矩形: `${rotation}X11...B${pad3(w)}${pad3(h)}${pad3(topBottom)}${pad3(leftRight)}\r`
      `${rotation}X11...b${pad4(w)}${pad4(h)}${pad4(topBottom)}${pad4(leftRight)}\r`（任一 >999）
圆:   `${rotation}X11...C0010001${pad4(radius)}\r`
椭圆: 手册 V1.9 标注“不支持”，打印链路不使用，必须位图兜底。
```

### 6.4 图像（直接下载到打印缓冲区）

```
1Y11${pad3(001)}${pad4(row)}${pad4(col)}\r
+ uint16LE(width) + uint16LE(height) + 行编码字节
```

- 宽度按 8 位对齐；`bytes.length = ceil(width/8)*height`。
- `1`=黑点（与 `MonoBitmap` 一致），如真机校准发现反色则 profile 取反。

## 7. 错误

`BplaCommandError` 至少包含：

```ts
interface BplaCommandError extends Error {
  code: 'range' | 'format' | 'unsupported'
  field: string
  value: unknown
}
```

## 8. 契约测试要求

- 每个函数至少 1 个正常用例、1 个边界用例、1 个非法参数用例；V1.9 新增函数同样适用。
- 输出固定为 ASCII/拉丁 1，字节可快照。
- 状态解析器使用手册原文示例作为输入。
