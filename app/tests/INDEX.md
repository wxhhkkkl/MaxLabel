# Behavior → Test Index

**Feature**: `002-test-architecture` | **Date**: 2026-10-18

| Behavior | Test file | Layer |
|----------|-----------|-------|
| Units, DPI conversions, rounding | `unit/shared/units.test.ts` | unit |
| Table geometry / merges | `unit/shared/table.test.ts` | unit |
| Print scene resolution, filtering, auto-rotation | `unit/shared/print/scene.test.ts` | unit |
| Print plan counts, copies, slots, imposition (copies fill remaining multi-up slots; duplicate slots remapped; recordLabelIndex per record) | `unit/shared/print/plan.test.ts` | unit |
| Serial advances by physical labels vs records, and resets per record on demand | `unit/shared/domain/datasource.test.ts` | unit |
| Command-output printing uses the selected start label like driver printing (stale/invalid 0 still starts at slot 1) | `unit/renderer/start-slot.test.ts` | unit |
| TSPL output | `unit/shared/print/tspl.test.ts` | unit |
| ZPL output | `unit/shared/print/zpl.test.ts` | unit |
| CPCL output | `unit/shared/print/cpcl.test.ts` | unit |
| EPL2 output (native A/B, GW bitmaps, EPL 原点补偿) | `unit/shared/print/epl.test.ts` | unit |
| TPCL output (native PC/XB, SG bitmaps, `{…\|}` 帧) | `unit/shared/print/tpcl.test.ts` | unit |
| SATO SBPL output (native Code128/39/Codabar/93, SATO fonts, inline PCX) | `unit/shared/print/sato.test.ts` | unit |
| PGL output (PTX header, PCX LOGO form, dot scale) | `unit/shared/print/pgl.test.ts` | unit |
| PGL native Code128/Code39/Code93/Codabar BARCODE | `unit/shared/print/pgl.test.ts` | unit |
| TSC profile downloads bitmaps as PCX (`DOWNLOAD`/`PUTPCX`); HPRT keeps `BITMAP` | `unit/shared/print/tspl.test.ts` | unit |
| Zebra EPL downloads bitmaps with `GK`/`GM` and places with `GG` | `unit/shared/print/epl.test.ts` | unit |
| Single-label out-of-label objects clip as object bitmaps; native barcodes inside stay native | `unit/shared/print/page-bitmap-clipping.test.ts`, `unit/shared/print/overlapping-objects.test.ts` | unit |
| Multi-up `clipCell` objects clip as object bitmaps; opaque images skip page compositing on TSPL; semi-transparent images still compose | `unit/shared/print/page-bitmap-clipping.test.ts`, `unit/shared/print/overlapping-objects.test.ts` | unit |
| Page bitmap + native barcode overlay for topmost unoccluded barcodes | `unit/shared/print/page-bitmap-clipping.test.ts` | unit |
| Overlay occlusion by actual ink; TSPL rotated/out-of-box barcode placement uses centered bounds + LabelShop +1mm origin | `unit/shared/print/page-bitmap-clipping.test.ts` | unit |
| EPL rotated barcode uses B rotation + centered corner origin | `unit/shared/print/epl.test.ts` | unit |
| EPL/TPCL native Codabar with `codabarCheck=none` and A…A start/stop | `unit/shared/print/epl.test.ts`, `unit/shared/print/tpcl.test.ts` | unit |
| 1-bit PCX encoder for PGL/SATO bitmaps | `unit/shared/print/pcx.test.ts` | unit |
| LabelShop 真机指令 golden 校准（TSPL/ZPL/EPL/CPCL/TPCL/SATO/PGL） | `unit/shared/print/golden-calibration.test.ts` | unit |
| 打印机字体/HRI 选项保持原生条码；QR 超限自动缩放；UPC-E 6 位补前导 0；单标签输出尺寸 | `unit/shared/print/native-barcode-hri.test.ts`, `unit/renderer/barcode-codabar-display.test.ts`, `unit/shared/print/print-layout.test.ts` | unit |
| Device output: tables/ellipses/images/Chinese/RFID/fonts | `unit/shared/print/device-output.test.ts` | unit |
| ESC/POS builder: text/1D/raster/cut/drawer/QR/PDF417/DataMatrix | `unit/shared/print/escpos.test.ts` | unit |
| ESC/POS profiles and recommendations | `unit/shared/print/escposProfiles.test.ts` | unit |
| ESC/POS config normalization/round-trip | `unit/shared/domain/printer-escpos.test.ts` | unit |
| Data sources, serials, date/time, formatting | `unit/shared/domain/datasource.test.ts` | unit |
| Keyboard input order and saved-order merge | `unit/renderer/key-input-order.test.ts` | unit |
| Update service state machine, version compare, download/install guard | `unit/main/update-service.test.ts` | unit |
| Update feed config (packaged ignores runtime override) | `unit/main/update-config.test.ts` | unit |
| Startup check setting / skip / manual behavior | `unit/renderer/update-startup.test.ts`, `unit/renderer/app-options.test.ts` | unit |
| Update IPC channels | `contracts/update-ipc.test.ts` | contracts |
| Update start/download/cancel/error UI and install handshake | `e2e/update-flow.spec.ts` | e2e |
| Script interpreter, sandbox, lifecycle, quotas, fuzz | `unit/shared/domain/scriptRuntime.test.ts` | unit |
| Document migration, normalization, redaction | `unit/shared/domain/document.test.ts` | unit |
| Barcode charsets and symbology options | `unit/shared/domain/barcode-charset.test.ts`, `barcode-spec.test.ts` | unit |
| 条码属性页不再显示各码制的「码制特性」介绍面板；字符集/长度校验规则仍保留 | `e2e/double-click-props.spec.ts` | e2e |
| Code 39 / Codabar「图书馆用校验码」按 WH 0501—1995 附录 A：左起奇数位 ×2、乘积 ≥10 折成一位，求和后 10 补（标准示例 317940047 → 校验位 2） | `unit/renderer/barcode-encoding.test.ts` | unit |
| Code 128「字符集」：自动走 BWIPP 最优起始/切换；A/B/C 以所选集合起始（A/B 间按需切换、C 按两位数字），手动 `^A/^B/^C` = START/CODE、`^1–^4` = FNC1–FNC4，转成 raw 码字绘制并按数据生成人读文字 | `unit/renderer/barcode-encoding.test.ts` | unit |
| EAN-13/EAN-8/UPC-A/UPC-E 附加码：按 LabelShop 定长口径把整串补到「主码总长+附加码长度」，末尾 2/5 位是附加码、主码取前 dataChars 重算校验（EAN-13 1234567890+2 → 0000012345670+90；EAN-8 1234567890+2 → 12345670+90，BWIPP 需 permitaddon）；画布绘制附加码柱体与上方数字；打印场景值保留「主码(含校验)+附加码」，原生指令去掉校验位 | `unit/renderer/barcode-codabar-display.test.ts`, `unit/shared/print/scene.test.ts`, `e2e/ean-addon.spec.ts`, `e2e/ean8-addon.spec.ts` | unit / e2e |
| Interleaved 2 of 5 校验字符：勾选后追加模10校验位；交叉25按两位一组编码，总位数为奇数时前补 0（1234567890 + 校验 5 → 012345678905）；其它 25 码不补位 | `unit/shared/domain/barcode-spec.test.ts` | unit |
| ITF14 默认带方框（新建/切换码制或旧数据未设置保护框时按方框渲染；显式选「无」才无框）；ITF14 保护框：无 / 方框 / 保护条三档；保护条只画上下两条，方框再加左右两边；左右按「空白区」X 比值留白（默认 10X），方框竖条画在空白区**外侧**、不占空白宽度；粗细 = 「粗细」X 比值 × 实际窄条宽度（1X…15X），改比值画布与打印同步变粗/变细；BWIPP 默认整框关闭，由位图通路叠加 | `e2e/itf14-bearer.spec.ts` | e2e |
| 条码属性 → 缩减量：卷筒/平张等介质都显示（不再按介质隐藏）；阶梯 0/5/10…，基于当前 DPI 吸附后的最细条 X（600dpi X=15 → 0/5/10；203dpi X=15 实际 14.78 → 0/5），上限 = 最细条 − 5mil；按选中档位缩黑条（BWR），白空不缩、条码总宽不变；1D 缩减>0 强制走位图（原生指令无 BWR）；条码页按真机排版（尺寸一行三项、特殊选项 GS1+字符集一行、人读字符分组） | `e2e/barcode-reduction.spec.ts`, `unit/shared/print/barcode-inverse.test.ts`, `unit/shared/domain/barcode-spec.test.ts` | e2e / unit |
| 条码 X 尺寸：按当前打印机 DPI 生成档位（203dpi 4.93mil / 300dpi 3.33mil / 600dpi 1.67mil 步长，最多 100mil + 固定宽度）；属性页显示并吸附到支持档位；选具体 X 解除横向拉伸；横向拖动时**实时按 X 点阵阶梯吸附**（不再连续拉伸），对象框宽 = 该 X 下实际柱体宽，松开后回写 X；固定宽度仍锁对象框 | `e2e/barcode-x-size.spec.ts`, `e2e/barcode-resize.spec.ts`, `unit/renderer/resize-behavior.test.ts`, `unit/shared/domain/barcode-spec.test.ts` | e2e / unit |
| Code 39 人读文字按「显示起始符/终止符」显示/隐藏 `*`；数据自带的外层 `*` 先剥离（不会显示成 `**`），中间的 `*` 才报错；模 43 校验字符追加在人读文字数据后面（如 `12345678` → `*12345678-*`），数据末尾已带正确校验字符时不再重复追加（BWIPP validatecheck，编码结果与自动补校验一致）；画布、位图/矢量打印与原生 TEXT 共用同一口径 | `unit/renderer/barcode-codabar-display.test.ts`, `unit/renderer/barcode-encoding.test.ts`, `unit/shared/domain/barcode-charset.test.ts` | unit |
| Fixed-length numeric barcodes (EAN-13/8, UPC-A/E, ITF14, GS1 DataBar) normalize to their standard digit count: leading-zero padding when short; over-long data keeps the front and recomputes the check digit | `unit/shared/domain/barcode-charset.test.ts`, `unit/renderer/barcode-codabar-display.test.ts`, `unit/shared/print/barcode-fixed-length.test.ts` | unit |
| RSS / GS1 DataBar 人读文字：RSS-14 系列显示数据 + GTIN 校验位并去掉补位前导 0（1234567890 → 12345678905）；扩展式/层排扩展式只显示原始数据（1234567890） | `unit/renderer/barcode-codabar-display.test.ts` | unit |
| RSS / GS1 DataBar 类型：七档「全向式 / 截短式 / 层排式 / 全向层排式 / 限定式 / 扩展式 / 层排扩展式」；扩展式映射 databarexpanded、层排扩展式加 expandedstacked format（GTIN 补 14 位校验）；分隔符下拉 1X…10X 只在层排类显示，其它类型隐藏 | `e2e/rss-types.spec.ts`, `unit/shared/domain/barcode-spec.test.ts` | e2e / unit |
| PDF417 截短型：按 LabelShop 帮助只把最右侧 18 模块终止符裁成 1 模块竖条，保留右侧行指示符（不能直接用 BWIPP compact，它会连行指示符一起删）；编辑器/位图/矢量打印生效，ZPL/BPLA 原生仍用 truncated Y/T | `e2e/pdf417-truncated.spec.ts`, `unit/shared/domain/barcode-spec.test.ts` | e2e / unit |
| PDF417 字符编码 ANSI/UTF-8：ANSI 转 GBK 字节 + binarytext；UTF-8 保留 Unicode + parse/alttext；条宽比(W) = 条宽倍数：有效 X = X 尺寸 × W/3（3X 原尺寸、9X 3 倍），对象宽高随 W 比例缩放；1D 码仍用 w2n | `e2e/pdf417-encoding.spec.ts`, `e2e/pdf417-bar-ratio.spec.ts`, `unit/shared/domain/barcode-spec.test.ts` | e2e / unit |
| PDF417 压缩模式（复刻版调试）：自动 / 文本 Text / 字节 Byte / 数字 Numeric；强制模式生成 raw 数据码字交给 BWIPP，不适用时回退自动 | `e2e/pdf417-compaction.spec.ts`, `unit/shared/domain/barcode-spec.test.ts` | e2e / unit |
| PDF417 不提供码高：条码页/常规页高度控件隐藏，画布纵向拖拽锁高；高度由 X 尺寸、条宽比、层数决定（条宽比属性仍按比例改宽高） | `e2e/pdf417-no-height.spec.ts`, `unit/renderer/resize-behavior.test.ts` | e2e / unit |
| PDF417 纠错与自动列数：手动纠错 0…8 固定（`fixedeclevel`，BWIPP 不再机会性提高级别）；列数「自动」时按帮助把整个符号宽高比调到接近 2:1（BWIPP 自带公式小数据约 5:1），手动列数容量可行时优先；手动列数会导致超过 90 层（如纠错 8 + 3 列）时像 LabelShop 一样自动回退到 2:1 自动列数，不再报条码无效；层数/列数两项使用固定向下展开的自定义下拉列表（保留原生 select 值同步）；PDF417 渲染不向 BWIPP 传 height（由层数×层高×X 尺寸自然决定高度），避免列数/纠错放宽后宽高比失真被压成细条 | `unit/shared/print/pdf417.test.ts`, `unit/renderer/pdf417-auto-columns.test.ts`, `unit/shared/domain/barcode-spec.test.ts` | unit |
| 切换条码码制：丢弃上一个码制的全部 `barcodeOptions`（GS1、字符集、校验字符、附加码、纠错级别、符号版本、PDF417 行列/压缩、RSS 类型、ITF14 保护框等），恢复新码制默认（X=10mil、默认 HRI 位置、1D 显示 HRI/2D 关闭、PDF417 条宽比 3X、其它 2.00）；缩减量/横向拉伸/旧 1D 模块宽度一并清零；属性对话框与右侧数据源页的码制下拉共用同一规则 | `unit/renderer/barcode-type-reset.test.ts`, `e2e/barcode-type-reset.spec.ts` | unit / e2e |
| 条码数据源子串列表：＋/×/↑/↓ 之外支持复制/粘贴；复制当前主数据源或子串到进程内剪贴板，粘贴插到选中项之后（主数据源插到最前）并自动选中；深拷贝，重复粘贴互不影响；列表每一项（包括第一项主数据源）都能上下调整顺序，移动第一项时新的首项提升为 source、旧主数据源转为子串 | `e2e/barcode-source-copy-paste.spec.ts` | e2e |
| 连续 Ctrl+V 粘贴同一份剪贴板时，每个副本依次再错开 1mm（第 1 份 +1、第 2 份 +2…），不会叠在同一位置；重新复制或剪贴板内容变化后重新从 +1 开始 | `e2e/canvas-interaction.spec.ts`, `unit/renderer/object-clipboard.test.ts` | e2e / unit |
| 序列号数据源：类型/字符集/序列/步长（增量、减量）/初始值/重复/初始值来源；初始值同时写 `current` 和 `start`，列表示例与序列预览即时更新；边界值类型改用起点值/终点值 | `e2e/barcode-source-copy-paste.spec.ts` | e2e |
| EAN-13 / EAN-8 / UPC-A / UPC-E use the standard HRI layout: leading/check digit in the quiet zone, 6+6 / 5+5 / 4+4 groups, guard bars extended into the text area (the guard "feet" use the actual reduced bar width, so 缩减量 also narrows them); UPC-E follows LabelShop (6 digits = data, NS 0 + computed check; 7 digits drops the first digit and uses the next 6 as data; 8 = NS+data+check); bars stay native and the HRI is an overlay bitmap; EAN/UPC standard HRI always sits tight against the bars (effective vertical offset forced to 0 even for legacy templates with a stored offset; no forced 1mm minimum gap), digits fill the interval down to the guard-bar feet which extend to the digit ink bottom; EAN/UPC+addon source canvases are cropped to the main symbol bar height before scaling so main bars fill the symbol height and no blank gap opens below them; EAN/UPC standard layouts place each multi-digit group character at its own 7-module character-cell center so digits are evenly distributed across the interval between guard feet, and (with or without addon) auto-scale their HRI font size when X size changes (property dropdown or horizontal drag) so digit groups keep filling the interval between guard feet, increasing the object frame height by the text-block delta so bar height stays unchanged; other barcodes keep their original fixed font/size behavior on resize and X-size changes (alphabetic baseline places ink top exactly at bar bottom) | `e2e/barcode-ean-layout.spec.ts`, `unit/renderer/barcode-codabar-display.test.ts`, `unit/shared/domain/barcode-charset.test.ts` | e2e / unit |
| 1D barcode inverse (white-on-black) forces object bitmap on every driver | `unit/shared/print/barcode-inverse.test.ts` | unit |
| Colour-change modes and native capability | `unit/shared/domain/color-change.test.ts` | unit |
| Printer catalog / label formats（原版 125 行 + MaxLabel 补充机型，如 SNBC BTP-L630 → TSPL/rotate180） | `unit/shared/domain/printer-catalog.test.ts`, `label-formats.test.ts` | unit |
| Title / close guard / label spec | `unit/shared/appTitle.test.ts`, `close-guard.test.ts`, `label-spec.test.ts` | unit |
| Editor operations, groups, resize, availability | `unit/renderer/operations.test.ts` | unit |
| 双击对象开对象属性；条码（含二维码）双击默认落在「条码」属性页；空白双击开标签格式；缺图/未绘制对象、超出对象框的二维码可见码区，以及超出可调整对象框的文字左右溢出部分，仍按对象处理 | `e2e/double-click-props.spec.ts` | e2e |
| Fabric ↔ model geometry | `unit/renderer/editor-geometry.test.ts` | unit |
| Font size combo: common-size dropdown + free typing | `dom/font-size-input.test.ts`, `e2e/font-size-input.spec.ts` | dom / e2e |
| Document undo/redo and serial rebasing | `unit/renderer/document-history.test.ts` | unit |
| Save queue, duplicate paths, close confirmation | `unit/renderer/documentPersistence.test.ts` | unit |
| Delimited text import / BOM / GB18030 | `unit/renderer/dataImport.test.ts` | unit |
| IPC channels, payload/port validation, sender | `contracts/ipc-contract.test.ts` | contracts |
| `.msdx` envelope, legacy JSON, redaction | `contracts/template-format.test.ts` | contracts |
| LabelShop `.lsdx` import (saved values, GBK font names, pt→mm sizes, GDI font linking, text align 0/1/2/3 = 左/右/居中/撑满, text single/multi/circle, 圆形文字 circr/circstart/circradian/circway/circtw, 字间距 charextra, 多行垂直对齐 tvalign, 行距 spactype/spacing, 文字停靠 tpalign, 字符模板, object name, rotation none/right/invert/left = 0/90/180/270 and v1.5 index 0/1/2/3, drawobj style bits (1 锁/4 不打印/16 水平镜像/32 垂直镜像/256 背景不透明), font style bits (1 粗体 / 4 黑底白字), rect type/roundness/fill=solid+fillcolor, picture type/scale/keep/dbalign/onerr + 数据源图片, paper/page geometry, printer binding + global script, serial digits/repeat/basis/reset/charset + 13 位起始值 + 超安全整数降级固定文本, 卷筒 rows=255 哨兵, per-variable max length, script variables, bold rules, 真机码制编号 1-9/11/19/20/23 (Code39/Code128/EAN13/ITF25/Code93/UPCA/EAN8/UPCE/Codabar/QR/China Post/Data Matrix/ITF14), 保留原码制 + EAN/UPC/ITF14 校验位自动修正, 打印机驱动字体名映射（LabelShop.exe 内置名单：GP/Tsc/ZJ/XP/BY/RTA/JQTEK/Argox/Postek FontN → TSPL FontN、Zebra Font X/Scalable → ZPL、SATO/TEC/Datamax/Intermec/Printronix/HPRT 等识别告警）, 机型指令族别名（EZPL/GPLZ/BPLZ/APLZ/SPLZ/JPL→ZPL，PPLA/APL/MTPL/CLP/AMD→TSPL、BPLA→BPLA，CPCL，POS/ESCPOS，EPL/PPLB/BPLE/PPLE→EPL2，TPCL→TPCL；PGL/SATO 暂按 TSPL 绑定（导入时暂不弹打印机未绑定提醒））, EPL2 适配器（N/q/Q/D/S + 原生 A 文字（打印机字体 1–5）+ 原生 B 条码（Code39/128/93/Codabar/ITF25/EAN13/EAN8/UPC-A/UPC-E，含 E32/E35/E82/E85/UA2/UA5/UE2/UE5 附加码）+ HRI 位图叠加；其余文字/图形/2D 位图 GW + P）, TPCL 适配器（`{…\|}` 命令帧 + 原生 PC 文字（字库 A–F/K）+ 原生 XB 条码（数据内联，EAN8/ITF/Code39/NW7/EAN13/UPC-E/Code128/Code93/UPC-A，含 7/8/G/H/I/J/L/M 附加码）+ 其余 SG 位图 + XS 打印）, SATO 适配器（STX/ETX 帧 + 原生 Code128/Code39/Codabar/Code93 + 原生 SATO 字库文字 + 内联 PCX GP）, PGL 适配器（PTX 头 + 原生 Code128 + OCR-A/B ALPHA 文字 + PCX LOGO 表单）, BPLA 适配器（V1.9：STX L 标签格式 + 点制单位/左下角坐标 + 原生字体 0–9/条码 A–T/a–z/线框 X 记录 + 长格式 l/b 图形 + 直接缓冲区位图 1Y + 状态 SOH G→A→H→F 回退解析（含打印头损坏/测试样张）+ #D/#E/B/JX/Js/JJ/X/KU/STX T 命令 + 椭圆与 Data Matrix 位图兜底）, 2D codes without HRI, barwidth units, 条宽比 wide/100, barcode 码高 `high` → symbol height, barcode HRI font, HRI 位置/对齐/偏移 (`readable`/`ralign`/`ready`), 缩减量 `reduction`, rect type = ellipse, QR 纠错/版本 + codepage 65001 = UTF-8, EAN 附加码, Code128/Code39/Codabar/25码/ITF14 特殊选项) | `unit/main/lsdx-encoding.test.ts`, `contracts/lsdx-import.test.ts`, `unit/shared/print/bpla-*.test.ts`, `integration/bpla-engine.test.ts`, `contracts/bpla-golden.test.ts` | unit / contracts / integration |
| `.lsdx` 旋转：LabelShop 逆时针角度 → 顺时针、旋转后显示框 → 未旋转框；条码 HRI 字号上限 | `contracts/lsdx-import.test.ts`, `unit/renderer/barcode-codabar-display.test.ts` | contracts / unit |
| `.lsdx` 旋转标签显示 `<page viewrotate>`（0 正常/1 左旋90/2 180/3 右旋90）：编辑器画布用显示框尺寸（奇数档位宽高互换），打印由 `orientation` 转回物理标签 | `contracts/lsdx-import.test.ts` | contracts |
| 打印方向 90/270 只把对象框中心转到物理坐标、保留框尺寸（由 `rotation` 转向）；若再交换宽高会被渲染时二次旋转，预览里的矩形/文字方向与位置全错 | `unit/shared/print/scene.test.ts`, `e2e/render-harness.spec.ts` | unit / e2e |
| `.lsdx` page margins: `<page left/top>` is the label-grid origin (左空/上空, moves content), `<paper leftoffect/topoffect>` is the print fine-adjust offset added on top | `contracts/lsdx-import.test.ts`, `unit/shared/print/print-layout.test.ts` | contracts / unit |
| `.lsdx` text values treat a run of CR/LF (CR, LF, CRLF, CRLFCR, CRCRLF — RichEdit) as one line break | `contracts/lsdx-import.test.ts` | contracts |
| `.lsdx` `objvarlink` 中 `;分组id` 紧跟在变量 id 后（如 `145,26;177`）仍正确解析子对象数据源绑定，组内多行「中毒急救措施」等文字不再空白；超过 32MB 但不超过 40MP 的内嵌压缩 BMP 允许解压，并在浏览器转 PNG 后存入模板，右下角嵌入图片正常显示且不再报警解码失败 | `contracts/lsdx-import.test.ts`, `e2e/lsdx-large-embedded-image.spec.ts` | contracts / e2e |
| Multi-line CJK text wraps at the box width by grapheme (fabric's word split alone overflows a space-less Chinese line) | `unit/renderer/text-cjk-wrap.test.ts` | unit |
| 单行「撑满」以对象框宽度为边框（属性页「行宽度」可调，画布框宽=行宽度，高度仍贴合文字内容、不在底部留白）：文本短于框时不缩放、按左侧/中间/右侧停靠或两端补字间距；文本长于框时横向压缩撑满；单行+撑满也显示「文字停靠」；拖动缩放手柄后仍保持撑满，横向不折成字宽、纵向仍按字号缩放 | `unit/shared/print/justify-text.test.ts`, `unit/renderer/editor-geometry.test.ts`, `e2e/text-justify.spec.ts` | unit / e2e |
| 多行「撑满」按框宽折行，每行（含无空格中文与最后一行）按字符间隙均分剩余宽度撑满对象框；其它对齐方式不补间距 | `unit/renderer/editor-geometry.test.ts`, `e2e/multiline-justify.spec.ts` | unit / e2e |
| 多行/竖排「行距」为模式下拉：单倍 / 一倍半 / 两倍 / 自定义；只有自定义显示毫米输入，模式落文档并真实改变行高 | `e2e/multiline-line-spacing.spec.ts`, `e2e/text-vertical.spec.ts` | e2e |
| 打开本地模板时页签使用文件名（文档仍是「未命名标签」时），不再显示未命名；本地保存把文件名写入 `doc.name` 并同步页签，云端保存把云模板名写入文档/页签 | `e2e/template-name.spec.ts`, `e2e/open-template.spec.ts` | e2e |
| 单行文本切换对齐不改画布框：蓝框宽度至少等于对象框宽度（文字比框窄时），文字溢出对象框时仍按内容扩框以保持溢出可见/可双击；多行文本与含换行内容同样适用 | `e2e/multiline-align-size.spec.ts` | e2e |
| 单行文本切换水平对齐（居左/居中/居右，工具栏与属性页）时对象框（蓝框）就是模型框，位置和尺寸不变：文字相对模型框对齐，左对齐从框左边起、右对齐贴框右边、居中居中；超出框的字形画在框外并纳入命中/对齐/越界包围盒（溢出部分仍可点选、双击） | `unit/renderer/single-line-frame.test.ts`, `e2e/single-line-align-position.spec.ts`, `e2e/multiline-align-size.spec.ts`, `e2e/double-click-props.spec.ts` | unit / e2e |
| 圆形文本切到「圆形」默认弧度 360° 整圆，文字属性页不提供水平对齐（及撑满文字停靠）；自动半径按字符总宽贴合所设弧度并给字形留出内圈余量，字符按实际字宽沿弧长排布（整圆首尾同间距不重叠），圆环居中在对象框中心 | `unit/shared/print/arc-text.test.ts`, `e2e/circle-text.spec.ts` | unit / e2e |
| 单行文本修改文字内容/字体等排版属性时，对象框（宽高）按实测字形自动适配文字多少；单行撑满保留行宽度边框不自动缩放；竖排/圆形保留各自规则 | `unit/renderer/text-frame-fit.test.ts`, `e2e/text-frame-sizing.spec.ts` | unit / e2e |
| 多行文本宽度由行宽度/对象框宽设定，可拖左右手柄或角手柄横向拉伸并重新折行（不拉伸字体），高度随折行自动计算；下/上/角手柄纵向拖动不能拉伸高度，拉伸时顶边与对侧边保持不动 | `unit/renderer/text-frame-fit.test.ts`, `unit/renderer/resize-behavior.test.ts`, `e2e/text-frame-sizing.spec.ts`, `e2e/multiline-resize-persist.spec.ts` | unit / e2e |
| 文字对象类型为单行时不允许换行：常量内容编辑禁止 Enter/粘贴换行（回车等同点击属性对话框的确认按钮），画布与打印场景去掉 CR/LF（含 `<CR>/<LF>` 解码结果）；多行/圆形保留换行，数据源编辑框把回车换行显示/保存为 `<CR><LF>` 记号（粘贴换行同样转记号），列表显示记号、示例与画布按正常换行显示 | `unit/shared/domain/single-line-text.test.ts`, `unit/shared/control-chars.test.ts`, `dom/data-source-shared-name.test.ts`, `e2e/single-line-text.spec.ts`, `e2e/datasource-newline-token.spec.ts` | unit / dom / e2e |
| 多行文本拉宽后保存/重开宽度保留：fabric Textbox 横向拉手柄改的是 width（scaleX 不变），回写时按宽高变化识别为真实缩放，写回模型 w/h（含重排后的 h）；属性页「行宽度」/常用属性面板「宽度 W」与对象框宽度合并显示/编辑 w，改宽度时清除旧模板 lineWidth（避免仍按旧 lineWidth 折行导致页面不变化），之后仍可继续拖拽，保存与重开都不回弹 | `unit/renderer/editor-geometry.test.ts`, `e2e/multiline-resize-persist.spec.ts` | unit / e2e |
| Custom `.lsdx` line spacing (`spactype=3`) adds on top of the font's natural line height (Microsoft YaHei ≈1.30em, Arial ≈1.10em), matching LabelShop RichEdit pitch instead of using 1.0em | `unit/renderer/text-line-spacing-custom.test.ts` | unit |
| EAN/UPC object frames represent the full symbol including quiet zones: the image (bars + quiet) aligns to the frame, so bars are inset and the leading HRI digit stays inside; resizing keeps the frame left anchored and HRI follows the stretched bars | `unit/renderer/barcode-resize-persist.test.ts`, `unit/renderer/barcode-placement.test.ts` | unit |
| `.lsdx` 比例缩放图片：按对象框/原图尺寸反算百分比，显示与打印尺寸等于 LabelShop 保存框；内嵌图片支持 `img` 属性存法 | `unit/shared/print/image-bytes.test.ts`, `contracts/lsdx-import-image-scale.test.ts` | unit / contracts |
| 「比例缩放」图片拖动手柄后把新绘制尺寸折回 `widthPercent/heightPercent`，图片不会回弹 | `unit/renderer/image-resize-persist.test.ts` | unit |
| 图片勾选「保持长宽比」后拖动手柄按当前显示比例等比缩放（角手柄由变化更大的方向驱动，边手柄另一方跟随）；属性页改宽/高时另一维跟随，确定后适合边框与比例缩放两种方式的画布尺寸都同步变化 | `unit/renderer/resize-behavior.test.ts`, `unit/renderer/image-resize-persist.test.ts`, `e2e/image-resize-aspect.spec.ts` | unit / e2e |
| 图片缩放方式选「原始尺寸」时按 96dpi 原图像素还原对象宽高，打印/画布按原图大小绘制；属性页、常规页与常用属性面板的宽/高输入禁用，画布缩放锁定，切到比例缩放后可再编辑 | `e2e/image-resize-aspect.spec.ts` | e2e |
| 图片缩放方式选「保持边框尺寸」时可单独拉伸边框一边（属性页宽/高与画布手柄均不联动另一边）；内部图片保持长宽比时等比缩放到边框内，不保持时随边框拉伸 | `unit/renderer/image-fit.test.ts`, `unit/renderer/resize-behavior.test.ts`, `e2e/image-resize-aspect.spec.ts` | unit / e2e |
| 图片选择「数据源图片」后出现「数据源」页（子串列表/数据源选项/示例），图片页只读显示由数据源确定的图片地址；数据源给完整路径直接使用、给文件名拼到图片目录后，子串随文档保存 | `unit/renderer/image-datasource.test.ts`, `unit/renderer/object-properties.test.ts`, `e2e/image-datasource.spec.ts` | unit / e2e |
| 编辑器里链接图片丢失（如第二次打开时文件已移动）时，按对象框大小画「方框 + ×」占位，可选中、可重新绑定；打印输出仍按「无效图片」策略（中止/忽略/占位框） | `e2e/render-harness.spec.ts`, `e2e/double-click-props.spec.ts` | e2e |
| LabelShop 云图片 `labelshop:` 引用 → OSS `/li/`（失败回退 i.codingv.com）下载为内嵌图片，保留云文件名；失败保留占位并告警 | `unit/shared/domain/cloud-images.test.ts`, `unit/main/cloud-image-fetch.test.ts`, `contracts/lsdx-import-cloud.test.ts` | unit / contracts |
| 另存为 `.msdx`：云图片复制到客户选择的目录并写相对链接；打开模板时按模板目录还原相对路径 | `unit/renderer/cloud-image-export.test.ts`, `unit/renderer/msdx-local-save.test.ts`, `unit/renderer/document-image-paths.test.ts`, `integration/main/cloud-image-export-ipc.test.ts` | unit / integration |
| PDF import: the toolbar button next to Image reads a `.pdf` through IPC (header/size validated), shows a page selector with preview, and inserts the chosen page as an embedded image scaled proportionally into the current label | `unit/renderer/pdf-geometry.test.ts`, `unit/shared/domain/pdf.test.ts`, `integration/main/pdf-read-ipc.test.ts`, `e2e/pdf-import.spec.ts` | unit / integration / e2e |
| PDF pages import with an opaque background and Otsu threshold monochrome conversion, so thin document lines/text survive 1-bit printing; ordinary images keep Bayer dithering | `unit/renderer/mono-image-mode.test.ts`, `unit/shared/domain/document.test.ts`, `e2e/pdf-import.spec.ts` | unit / e2e |
| Printer/port enumeration is cached at startup and shared by the new-label dialog, printer settings and USB resolution; new-label confirm waits at most 1.2s for ports; `printers:list` skips PnP device enumeration unless the Windows queue list fails | `unit/renderer/ports-cache.test.ts`, `e2e/new-label-format.spec.ts` | unit / e2e |
| 云图片二进制下载（大小上限、非 200、Content-Type） | `integration/main/http-binary.test.ts` | integration |
| Protocol golden bytes/SHA/tokens | `contracts/protocol-golden.test.ts`, `contracts/escpos-golden.test.ts` | contracts |
| License activation/cache/offline | `integration/main/license.test.ts` | integration |
| Cloud offline + remote repository | `integration/main/cloud.test.ts` | integration |
| Template IPC and path capabilities | `integration/main/template-ipc.test.ts` | integration |
| Database connection strings + PowerShell bridge | `integration/main/db.test.ts` | integration |
| TCP/USB/serial/LPT transport | `integration/main/printing-transport.test.ts` | integration |
| Platform transport selection, enumeration, LPT unsupported | `unit/main/transport-adapter.test.ts` | unit |
| macOS/Linux build targets and native dependencies | `unit/main/build-targets.test.ts` | unit |
| Unix CUPS/serial/USB transports and ESC/POS via adapters | `integration/main/unix-transport.test.ts` | integration |
| Print executor driver/command/test/failure | `integration/renderer/print-executor.test.ts` | integration |
| Driver SVG allowlist and exact-one encoding | `contracts/driver-svg-validation.test.ts` | contracts |
| Driver HTML inline SVG, copies and CSP | `unit/main/driver-print-html.test.ts` | unit |
| Driver page paper clip composition | `unit/shared/print/driver-page-svg.test.ts` | unit |
| Vector pages, barcode SVG and raster fallback | `e2e/vector-render.spec.ts` | e2e |
| i18n translation, interpolation, fallback and missing-key reporting | `unit/shared/i18n/translate.test.ts` | unit |
| i18n catalog key/placeholder/help-section completeness | `unit/shared/i18n/completeness.test.ts` | unit |
| Renderer-wide lookup/dotted-key/raw-status coverage gate | `unit/shared/i18n/catalog-coverage.test.ts` | unit |
| Localized error catalog coverage for import/print/render | `unit/shared/i18n/error-coverage.test.ts` | unit |
| Language option normalization and OS detection | `unit/renderer/options-i18n.test.ts` | unit |
| Locale display formatting (dates/numbers) | `unit/renderer/i18n-format.test.ts` | unit |
| Localized IPC error keys and raw fallback | `contracts/i18n-ipc-errors.test.ts` | contracts |
| Localized IPC error resolution in the print executor | `integration/renderer/i18n-errors.test.ts` | integration |
| English core flow, HelpDialog, persistence and layout | `e2e/i18n.spec.ts` | e2e |
| First-launch OS language and English print preview | `e2e/i18n.spec.ts` | e2e |
| ESC/POS executor pipeline/log/serial | `integration/renderer/print-executor-escpos.test.ts` | integration |
| Electronic scale protocol parsing, stability and units | `unit/shared/scale/parse.test.ts`, `unit/shared/scale/units.test.ts` | unit |
| Scale configuration normalization (port/protocol/baud/unit/decimals) | `unit/shared/domain/document-scale.test.ts` | unit |
| Per-label scale value resolution and keyboard fallback | `unit/shared/scale/resolve.test.ts` | unit |
| Auto-print loop: one label per stable reading, stop cancels the read | `unit/renderer/scale/auto-print.test.ts` | unit |
| Weigh source defaults match the displayed serial settings | `unit/renderer/scale/config.test.ts` | unit |
| Scale connection diagnostics (bounded, sanitized raw frames) | `unit/renderer/scale/diagnostics.test.ts` | unit |
| Tab close cancels the print/scale operation that tab started | `unit/renderer/operation-tracking.test.ts` | unit |
| Scale IPC payload validation | `contracts/scale-ipc.test.ts` | contracts |
| Scale read/test/cancel lifecycle, timeout, busy and port release | `integration/main/scale.test.ts` | integration |
| Scale readings in the print executor (per label, no reuse, failure safety) | `integration/renderer/scale-print.test.ts` | integration |
| Simulated scale preview, disconnect error and auto-print control | `e2e/scale.spec.ts` | e2e |
| Label-format catalog filtering | `unit/renderer/label-formats-catalog.test.ts` | unit |
| Media follows the target printer class (built-in LabelShop printers and Windows drivers default to roll; only recognized page/virtual printers → sheet), both when creating a label and when the user changes the printer inside 标签格式设置; media stays manually overridable | `e2e/label-format-sticky.spec.ts`, `unit/renderer/media-support.test.ts` | e2e / unit |
| Custom label size validation and millimetre formatting | `unit/renderer/custom-label-format.test.ts` | unit |
| Paper shape/hole geometry and colour normalization | `unit/shared/domain/paper.test.ts` | unit |
| The separate 模板属性设置 window is gone: the toolbar 标签格式设置 button and File menu both open the unified label-format dialog; its 高级设置 holds page settings, hole and print-position fine tuning (persisted to `layout.offsetXMm/offsetYMm`) | `e2e/template-props-geometry.spec.ts`, `e2e/new-label-format.spec.ts`, `unit/renderer/label-format-entry-points.test.ts`, `integration/renderer/new-label-mapping.test.ts` | unit / integration / e2e |
| Preview annotation sizing and roll/sheet preview geometry; roll preview reserves a partial adjacent label above and below to show continuous stock (banner preview excluded) | `unit/renderer/preview-annotation.test.ts`, `unit/renderer/label-preview-geometry.test.ts`, `e2e/new-label-format.spec.ts` | unit / e2e |
| New-label selection → document mapping | `integration/renderer/new-label-mapping.test.ts` | integration |
| New/custom label formats and template geometry | `e2e/new-label-format.spec.ts`, `e2e/custom-label-format.spec.ts`, `e2e/template-props-geometry.spec.ts` | e2e |
| 选择标签格式/标签格式设置 keeps 形状 visible but hides 孔洞 and 页面设置 inside a collapsed 高级设置 section | `e2e/new-label-format.spec.ts` | e2e |
| 选择规格 offers only 常见品牌标签 and 用户自定义标签 on one row with its mode content, remembers the last mode, opens the brand picker with 去购买, and shows the saved-custom-format dropdown, the save button, and a 去定制 button that opens the mall customization page on the same row as the mode selector (including legacy `formatKind=custom` and empty-object templates, newly saved templates become immediately selectable, name prompt on save, save message above the 选择 button, no current-format hint); 标签/行列/间距/形状 stay read-only unless 用户自定义标签 is selected; 高级设置 shows 孔洞 for roll labels or 打印顺序 (起始位置 / 方向) for sheet labels next to 打印位置微调 | `e2e/new-label-format.spec.ts` | e2e |
| 平张标签 has no 每盒页数 and no 孔洞 settings; its 打印顺序 (起始位置 / 方向 on one row) drives the preview numbering (and the saved `layout.startPos` / `layout.printOrder`), and an A5 page smaller than the label grid still previews the whole grid (viewBox covers the grid, not just the paper) | `e2e/new-label-format.spec.ts`, `unit/renderer/label-preview-geometry.test.ts` | e2e / unit |
| Choosing a saved custom format whose media type differs switches 介质类型 automatically and applies its geometry, without asking the user to switch media first | `e2e/new-label-format.spec.ts` | e2e |
| 标签格式设置 dialog is draggable by its title bar and uses a compact 740px width / 88vh height | `e2e/label-format-dialog-drag.spec.ts` | e2e |
| All settings/property dialogs are draggable by their title bar (shared `Modal` plus the custom 系统设置 / 打印 / 高级打印选项 / 自定义标签格式 shells); the title bar stays inside the viewport | `e2e/settings-dialog-drag.spec.ts` | e2e |
| Dialog close rule: clicking the backdrop/background never closes a dialog; only Cancel/Close buttons or the title-bar × do. Covers the shared `Modal` (object properties, options, export, licence, mall, etc.) and custom shells (print, advanced print, change data, PDF import, keyboard input, preview notices) | `e2e/dialog-backdrop.spec.ts` | e2e |
| Editor menu structure, item shape and availability | `unit/renderer/editor-menus.test.ts`, `unit/renderer/editor-availability.test.ts` | unit |
| Keyboard shortcuts and editable-target guard | `unit/renderer/editor-shortcuts.test.ts` | unit |
| Toolbar registry, layout normalisation and key matching | `unit/renderer/toolbar-layout.test.ts` | unit |
| AppOptions defaults, clamps and localStorage round-trip | `unit/renderer/app-options.test.ts` | unit |
| View themes/defaults and fit-zoom calculation | `unit/renderer/view-preferences.test.ts`, `unit/renderer/fit-zoom.test.ts` | unit |
| Window title composition and MFC accelerator display | `unit/shared/app-title.test.ts`, `unit/shared/mfc-caption.test.ts` | unit |
| Editor shell menus/toolbar/options/views/tabs/title | `e2e/editor-shell.spec.ts` | e2e |
| Object colour modes, granularity and image eligibility | `unit/shared/domain/color-change.test.ts` | unit |
| Colour-change document normalization/migration | `unit/shared/domain/color-change-normalize.test.ts` | unit |
| Content/variable/input colour sources | `unit/shared/domain/color-change-variables.test.ts` | unit |
| Shared/private colour index tables and persistence | `unit/shared/domain/color-index-table.test.ts` | unit |
| Dynamic colour forces native page rasterisation (text/rect/ellipse/barcode/line) | `integration/renderer/color-native.test.ts` | integration |
| Line dynamic colour in preview and native fallback | `integration/renderer/color-line.test.ts` | integration |
| 直线属性修改长度后画布立即更新（几何草稿与 w 同步），线型可选实线/虚线/点线/点划线/双点划线/长虚线并带示意图；直线常规页去掉宽高/线宽/变色设置，对齐与颜色置灰；线型随文档保存，编辑画布/位图/SVG/GDI 打印一致渲染，指令协议遇虚线自动退回对象位图 | `unit/renderer/line-dash.test.ts`, `e2e/line-properties.spec.ts`, `e2e/render-harness.spec.ts` | unit / e2e |
| Vector barcode block/gradient fallback | `integration/renderer/color-vector.test.ts` | integration |
| Object bitmap bounds cover 1D barcodes wider than their frame (GS1 DataBar not clipped) | `integration/renderer/barcode-object-bitmap.test.ts` | integration |
| Pre-print barcode data check (skip invalid records or abort) | `integration/renderer/print-executor-preflight.test.ts`, `unit/renderer/barcode-preflight.test.ts` | integration |
| Colour property modes, granularity and table scopes | `e2e/color-change.spec.ts` | e2e |
| Print log payload validation ranges/snapshots | `unit/main/log-validation.test.ts` | unit |
| Print history status/physical-count/sort helpers | `unit/renderer/print-history.test.ts` | unit |
| Print log append/list/corrupt-line handling | `integration/main/log-ipc.test.ts` | integration |
| Log open/clear/delete and serialized writes | `integration/main/log-maintenance.test.ts` | integration |
| Log compaction, corruption and atomic rewrite | `integration/main/log-capacity.test.ts` | integration |
| CSV export headers/quoting/BOM/CRLF | `integration/main/log-export.test.ts` | integration |
| Executor logging rules and log-failure isolation | `integration/renderer/log-executor.test.ts` | integration |
| Print history dialog list/detail/delete/clear | `e2e/print-history.spec.ts` | e2e |
| Canvas pointer normalisation, rotation and fit zoom | `unit/renderer/canvas-coordinates.test.ts`, `unit/renderer/fit-zoom.test.ts` | unit |
| Drag-create preview box tracks the pointer; line tool drags out a horizontal/vertical line without a frame | `e2e/canvas-create-preview.spec.ts` | e2e |
| Click-created objects stay inside the label; 1D barcode frame matches its rendered size | `e2e/canvas-create-preview.spec.ts`, `e2e/new-object-bounds.spec.ts` | e2e |
| Out-of-bounds hint follows the rendered content bounds (text can overflow its model box) | `e2e/new-object-bounds.spec.ts` | e2e |
| Printing warns when objects extend outside the label | `e2e/object-out-of-bounds.spec.ts` | e2e |
| View option shows content outside the label with an editor-only margin; print/document/output clipping unchanged | `unit/renderer/editor-viewport.test.ts`, `e2e/outside-label-view.spec.ts` | unit / e2e |
| Sheet paper defaults to A4 and never grows with label settings; roll paper follows rows/cols; banner hides page/shape/hole | `e2e/new-label-format.spec.ts`, `e2e/label-banner-category.spec.ts` | e2e |
| View rotation rotates only the editor view; label settings/print orientation stay unchanged | `e2e/editor-shell.spec.ts` | e2e |
| 标签格式设置 / status-bar label size edits the current label in place | `e2e/template-props-geometry.spec.ts` | e2e |
| Print-time USB port fallback when a template has none | `unit/renderer/usb-port-fallback.test.ts` | unit |
| Printer list startup prefetch cache and manual refresh | `unit/renderer/printer-cache.test.ts`, `e2e/new-label-format.spec.ts` | unit / e2e |
| Printer dropdown always selectable; direct ports stay direct, Windows printers switch to driver | `unit/renderer/printer-select-mode.test.ts`, `e2e/print-dock-keyboard-input.spec.ts` | unit / e2e |
| QR / Micro QR center icon: upload, monochrome conversion, geometry, rendering | `unit/renderer/qr-icon.test.ts`, `e2e/qr-icon.spec.ts` | e2e |
| QR / Micro QR / Hanxin / square Data Matrix object frame equals the actual printed code area (modules × X, integer printer dots); switching symbology / changing X / changing W-H / dragging / changing symbol version, EC level, encoding or GS1 re-syncs frame and X with printer-dot stepping | `unit/renderer/qr-frame.test.ts`, `unit/renderer/qr-geometry.test.ts`, `e2e/qr-square.spec.ts`, `e2e/datamatrix-x-size.spec.ts`, `e2e/hanxin-version-frame.spec.ts` | unit / e2e |
| QR / Data Matrix GS1 mode: FNC1 is the first codeword (`^FNC1` parsed by BWIPP `parsefnc`), HRI keeps the original data; toggling GS1 re-syncs the square frame because the module count changes; GS1 forces raster output | `unit/shared/domain/barcode-spec.test.ts`, `e2e/datamatrix-x-size.spec.ts` | unit / e2e |
| Resize steps/minimums, Shift squares and text ratio | `unit/renderer/resize-behavior.test.ts` | unit |
| Fabric↔model text/barcode/group sync | `unit/renderer/editor-geometry.test.ts` | unit |
| Frame selection, arrange/group/lock and clipboard | `unit/renderer/frame-selection.test.ts`, `unit/renderer/operations.test.ts`, `unit/renderer/object-clipboard.test.ts` | unit |
| Right-clicking a selected member keeps the whole multi-selection (image + barcode can be grouped from the context menu); a left click still collapses to one object | `e2e/context-menu-multiselect.spec.ts`, `e2e/selection-click.spec.ts` | e2e |
| Layer panel object rows: the ↑/↓ arrows move objects in displayed (top-first) z-order, including the bottom-most row | `e2e/layer-management.spec.ts` | e2e |
| Locked objects can be grouped (members lose position lock per LabelShop help); the group can move and can be locked as a whole; the 位置锁定 menu item turns into 解除锁定 for a locked selection and back after unlocking; locked objects are not mouse-selectable, use Ctrl+A or the layer panel; the third-row format bar ends with a lock toggle button that shows a closed-lock icon normally and switches to an open-lock (unlock) icon when the selected element is locked, locked elements remain click/box selectable, ignore mouse dragging, and show a small lock badge at the top-right only while selected | `e2e/group-locked.spec.ts` | e2e |
| 解除组合（Ctrl+U/菜单/工具栏）后保持选中原组合展开出的全部子对象（多选不丢失），而不是掉选或只剩主对象 | `e2e/ungroup-selection.spec.ts` | e2e |
| 不打印输出 only affects printing: the object stays fully opaque in the editor and can still be selected and moved (unless the 不选中非打印对象 option is on) | `e2e/suppress-print.spec.ts`, `unit/renderer/suppress-print.test.ts` | e2e / unit |
| Group frame covers the model group box and every member's rendered bounds (grown symmetrically), so glyphs that differ from their frames are not clipped by the group cache | `e2e/group-frame.spec.ts` | e2e |
| Copying objects writes human-readable text to the system clipboard, objects live in a hidden HTML marker | `e2e/clipboard-text.spec.ts`, `unit/renderer/object-clipboard.test.ts` | e2e / unit |
| New-object defaults and property geometry | `unit/renderer/object-factory.test.ts`, `unit/renderer/object-properties.test.ts` | unit |
| Shape library categories and shared path geometry | `unit/shared/domain/shapes.test.ts` | unit |
| Shape tool gallery, shape selection and drag creation | `e2e/shape-tool.spec.ts` | e2e |
| Rotated table/rect keeps its position and still drags from the centre | `e2e/rotation-position.spec.ts` | e2e |
| Object info popup shows the object note; arrange/view menus render command icons | `e2e/object-info.spec.ts` | e2e |
| 对象附加说明 (first line) is drawn at the object's top-left in the editor, hidden while the object/group is selected, and never included in printed output | `e2e/object-info.spec.ts`, `e2e/render-harness.spec.ts` | e2e |
| Text background colour switches the object to opaque and renders on canvas | `e2e/text-background.spec.ts` | e2e |
| Image objects default to a transparent background (常规 → 背景 = 透明, including legacy templates without the flag); choosing 不透明 fills a transparent PNG's empty pixels with white, while 透明 flood-fills a uniform corner-coloured opaque background to transparent (photos with non-uniform corners are left untouched) | `e2e/image-background.spec.ts`, `e2e/render-harness.spec.ts`, `unit/renderer/object-factory.test.ts` | e2e / unit |
| Default label size applies to new labels; server/mall/report/edit settings are hidden | `e2e/default-label-size.spec.ts` | e2e |
| Banner/streamer single/double, centre joint clipped from editing and printing | `e2e/label-banner-category.spec.ts` | e2e |
| Text tab keeps only type/properties; case conversion and extended fields are hidden | `e2e/text-tab-hidden-extensions.spec.ts` | e2e |
| Double-click object opens properties | `e2e/double-click-props.spec.ts` | e2e |
| Ctrl+A only selects canvas objects (start page/dialog gating) | `e2e/select-all.spec.ts`, `unit/renderer/editor-shortcuts.test.ts` | e2e / unit |
| Ctrl+drag duplicates the whole selection: multi-selection copies every member, starting on an unselected object first adds it, and Ctrl+click without dragging still toggles the member | `e2e/ctrl-drag-duplicate.spec.ts` | e2e |
| 1D barcode inverse checkbox persists in barcode properties | `e2e/barcode-inverse.spec.ts` | e2e |
| Canvas fit/rotation/zoom/geometry/clipboard/group | `e2e/canvas-interaction.spec.ts` | e2e |
| DB refresh cancellation and field rename | `integration/renderer/data-management.test.ts` | integration |
| Dataset source path kept with the template, imported file path captured | `unit/shared/domain/document.test.ts`, `unit/renderer/dataImport.test.ts` | unit |
| Dataset "view file" path validation and system open | `unit/main/validation.test.ts`, `integration/main/dataset-source-ipc.test.ts` | integration |
| Serial boundary value (end) aborts the job and pads on demand | `unit/shared/print/serial-bounds.test.ts`, `integration/renderer/print-executor-serial-boundary.test.ts` | integration |
| Print label border follows paper shape in every output path | `unit/shared/print/print-border.test.ts`, `integration/renderer/print-executor-border.test.ts` | integration |
| Start-label selection can be cleared back to label 1 | `unit/renderer/print-start-label.test.ts` | unit |
| 打印对话框「选取起始标签」按标签格式的行列/起始角/打印顺序排版（仅平张显示，驱动与命令输出方式都可选）；「自动跟踪起始标签位置」在正式打印（驱动/命令输出）后按实际输出枚数推进槽位，打满一张回到第 1 个 | `dom/print-dialog-start-labels.test.ts`, `unit/renderer/start-slot.test.ts`, `integration/renderer/print-executor.test.ts`, `e2e/print-start-label-layout.spec.ts` | unit / dom / integration / e2e |
| Print range shows the dataset total only when a dataset is attached | `unit/renderer/print-record-total.test.ts` | unit |
| Print dialog and the right-hand print dock share one print count and one copies value (editing either side updates the other), and the dialog is compact (≤880px wide, ≤88vh tall) | `e2e/print-dialog-sync.spec.ts` | e2e |
| 「打印标签边框」is never remembered: opening the print dialog resets it to unchecked and it returns to unchecked after a job starts; other advanced print options still restore from the template/local preference | `e2e/print-border-default.spec.ts` | e2e |
| Copy-count field is a dropdown of dataset columns (keeps a saved-but-missing field); advanced print options persist in `.msdx` (and as a local fallback) | `unit/renderer/print-copy-field.test.ts`, `unit/renderer/print-advanced-preferences.test.ts`, `unit/shared/domain/document.test.ts`, `e2e/print-copy-field.spec.ts` | unit / e2e |
| Windows driver printing preferences entry: a driver-port queue opens the driver's **printing preferences** (`printui /e`) directly, falling back to the default printer; only built-in/direct/missing queues use the in-app settings page | `unit/renderer/windows-driver-settings.test.ts` | unit |
| Printer font lists per driver (TSPL / ZPL / CPCL) and notices | `unit/renderer/font-categories.test.ts` | unit |
| Cross-brand printer-font catalog per driver and brand (TSPL GP/Tsc/XP/ZJ/RTA/SPRT/HPRT/Argox/Leden incl. TSS/TST/ROMAN, ZPL Zebra/GoDEX, TPCL TEC A–R, EPL Postek, CPCL JQTEK/ZICOX/AIYIN/iZM/REGO/Weiting/HPRT/QIRUI, BPLA SNBC, SATO, PGL) with a printer-font → simulated Windows display-font mapping; the font page filters entries by the current printer brand like LabelShop, switching a printer font switches the canvas/preview font (the canvas, HRI and font-page sample use LabelShop device-specific substitute families, with dot-grid scaling for supported bitmap fonts), and catalog values are accepted by the native print pipelines (TSPL firmware font names/CJK, ZPL OCR-A/OCR-B as fonts H/E, TPCL A–R, EPL 1–6, CPCL numeric ids, PGL Courier Bold via FONT;FACE 93952, ESC/POS EPOS Font 0/1/3 via ESC M) | `unit/shared/print/printer-font-catalog.test.ts`, `unit/shared/print/tspl.test.ts`, `e2e/printer-font-preview.spec.ts` | unit / e2e |
| 2D barcodes do not offer printer fonts (whole-code bitmap) | `unit/renderer/font-categories.test.ts` | unit |
| Multi-selection survives canvas rebuilds after align/size/distribute/rotate; snap-to-edge moves the selection as one group | `unit/renderer/selection-ids.test.ts`, `unit/renderer/operations.test.ts`, `e2e/alignment-multiselect.spec.ts` | unit / e2e |
| Align uses rendered bounds and selection-union edges (not first-selected model frames) | `unit/renderer/operations.test.ts`, `e2e/alignment-visual-bounds.spec.ts` | unit / e2e |
| Clicking a member of a multi-selection collapses to that object; centering then moves only it | `e2e/selection-click.spec.ts` | e2e |
| Multi-selection shows each member's own frame and no group frame; a single selection keeps its frame | `e2e/selection-click.spec.ts` | e2e |
| Shift+clicking an object when nothing is selected selects it; Shift+clicking the only selected object still clears the selection | `e2e/selection-click.spec.ts` | e2e |
| Printer lifetime counters: TSPL `~!@`, Zebra SGD, local print-log estimate; TCP query round-trip; settings UI fallback | `unit/shared/print/counters.test.ts`, `integration/main/printer-query.test.ts`, `e2e/printer-counters.spec.ts` | unit / integration / e2e |
| Barcode human text uses a selected printer font (TSPL `TEXT` / ZPL `^A` / CPCL `BARCODE-TEXT`) | `unit/shared/print/tspl.test.ts`, `zpl.test.ts`, `cpcl.test.ts` | unit |
| TSPL font `0` is the built-in 8×12 bitmap font and scales by integer multiples (not point size) | `unit/shared/print/tspl.test.ts`, `e2e/printer-font-preview.spec.ts` | unit / e2e |
| TSPL barcode human text is a canvas-font bitmap overlay while bars stay native (printer-independent placement) | `unit/shared/print/barcode-human-bitmap.test.ts`, `e2e/render-harness.spec.ts` | unit / e2e |
| GDI/page-bitmap printing keeps the canvas-font HRI overlay for native barcode bars, so disabling 打印标签边框 does not shrink the human-readable text | `e2e/printer-hri-overlay.spec.ts` | e2e |
| 1D barcode raster uses whole printer dots (code width = modules × X dots); HRI starts at native bar bottom + offset and follows the code area | `unit/renderer/barcode-1d-geometry.test.ts`, `e2e/render-harness.spec.ts` | unit / e2e |
| Dragging a 1D barcode wider stretches it continuously (barcodeStretch, print as object bitmap; no integer-dot jump/snap-back) | `unit/renderer/barcode-resize-persist.test.ts`, `unit/shared/print/native-barcode-hri.test.ts`, `e2e/barcode-resize.spec.ts`, `e2e/render-harness.spec.ts` | unit / e2e |
| New barcode object: bar height 10.00mm + HRI block, left alignment (LabelShop defaults) | `unit/renderer/object-factory.test.ts`, `unit/shared/domain/barcode-spec.test.ts` | unit |
| Barcode printer font falls back to raster for invalid fonts, rotation and unsupported styles | `unit/shared/print-mode-hint.test.ts` | unit |
| Double-clicking blank canvas opens Label Format Settings (system option, default on) | `e2e/blank-dblclick-page-setup.spec.ts`, `e2e/double-click-props.spec.ts`, `unit/renderer/app-options.test.ts` | e2e / unit |
| In-app print progress bar overlays the editor and disappears when the print job finishes (submitted/failed/cancelled) | `dom/print-progress-overlay.test.ts`, `integration/renderer/print-executor.test.ts` | dom / integration |
| Launch and create a label | `e2e/app-launch.spec.ts` | e2e |
| Open/save template roundtrip | `e2e/template-roundtrip.spec.ts` | e2e |
| Print preview | `e2e/print-preview.spec.ts` | e2e |
| 不打印输出 objects are omitted from preview and printing by default; the legacy checked 输出非打印对象 setting is migrated to unchecked once, after which users can re-enable the override | `e2e/print-preview.spec.ts`, `unit/renderer/app-options.test.ts` | e2e / unit |
| Print preview omits the output-only 打印标签边框 object and the preview label outline; actual printing still includes the border | `e2e/print-preview.spec.ts` | e2e |
| Numeric inputs keep empty/`-`/trailing-dot drafts while editing, do not commit incomplete values, restore the last valid value on blur, and let negative-capable fields accept a typed minus sign | `dom/number-input-draft.test.ts` | dom |
| Data import preview recomputes when the delimiter, encoding, 首行包含字段名称 or Excel worksheet changes | `e2e/import-preview.spec.ts` | e2e |
| Single-database mode: importing a second text/Excel/ODBC database shows a replace warning and keeps only one dataset, reattaching same-name bindings；原版无名默认列（字段 N）遇到同样排除首行的新数据集（列1/列2…）时按列序号自动绑定，带表头的新数据集不按位置硬绑 | `e2e/single-database-import.spec.ts`, `e2e/database-binding.spec.ts`, `unit/renderer/operations.test.ts`, `integration/renderer/data-management.test.ts` | e2e / unit / integration |
| Single-database mode hides the dataset picker in object data sources and the print dock; the only dataset is used implicitly, and historical/missing dataset names fall back to it | `e2e/database-binding.spec.ts`, `e2e/print-dock-record-nav.spec.ts` | e2e |
| Print dock shows the database record position on its own line, with first/previous/input/Go/next/last in one row, and supports direct record-number jump | `e2e/print-dock-record-nav.spec.ts` | e2e |
| After a formal database print, the current record advances past the last printed record and the canvas re-renders it; test prints do not advance, and the last row stays put | `integration/renderer/print-executor.test.ts`, `e2e/print-dock-record-nav.spec.ts` | integration / e2e |
| Manual 「更新数据库」re-queries every SQL connection regardless of its print auto-refresh flag (print-time refresh still obeys it) and re-reads CSV/TXT/Excel datasets from their stored sourcePath/sourceFormat; it reports when nothing is refreshable and keeps the current record cursor (import/replace/delete still reset to the first row) | `integration/renderer/data-management.test.ts`, `integration/main/dataset-read-source-ipc.test.ts`, `e2e/data-refresh-file.spec.ts`, `e2e/print-dock-record-nav.spec.ts` | integration / e2e |
| File datasets persist their import options (`sourceFormat`: delimiter/encoding/header/sheet) so a later refresh parses the source file exactly like the original import | `unit/shared/domain/document.test.ts`, `unit/renderer/dataImport.test.ts` | unit |
| Data source database bindings show the current record field value in the 示例 preview box (and list preview), updating when the database record pointer changes, with dataset.field fallback only when no dataset/row exists | `e2e/database-binding.spec.ts` | e2e |
| Database import lets the operator set 「单个标签上使用数据条数」 (default 1; file and ODBC imports); datasets normalize/preserve `recordsPerLabel` and refresh/reload keeps it; when >1, database data sources show 第几条记录 next to the field selector and store `recordOffset`; print plans step `recordsPerLabel` records per label, resolve each object offset within the label group, auto-count rounds up labels, and advance the record cursor past the whole group after printing | `e2e/database-multi-record.spec.ts`, `dom/data-source-shared-name.test.ts`, `unit/renderer/dataImport.test.ts`, `unit/shared/domain/document.test.ts`, `unit/shared/print/plan.test.ts`, `integration/renderer/print-executor.test.ts` | e2e / unit / dom / integration |
| Changing a 1D barcode X size in properties recalculates the object frame width from the actual symbol module width × printer dots and updates the selection/ruler band together | `e2e/barcode-x-size.spec.ts` | e2e |
| Dragging a barcode height (first time too) preserves the model width and keeps the top ruler selection band width stable instead of snapping to the rendered symbol width | `e2e/barcode-height-ruler.spec.ts`, `e2e/barcode-resize.spec.ts` | e2e |
| File menu → 分享(S)... opens the share dialog, renders a template preview image and asks maxLabelMall to create a public share link containing template preview, software download URL and .msdx download URL (storefront `/share/template?token=...` public page + backend `/member/template-share/*` API) | `e2e/share-template-menu.spec.ts` | e2e |
| Keyboard input fields show 「提示」(label) as the label in the print dock and print input popup, while 「文字内容提示」(placeholder) is shown as the input box placeholder and in the data-source example preview; keyboard settings hide gray helper-hint text; keyboard input values are cleared after every print operation so each print requires re-entry (panel clears and placeholder hint returns; next print opens the input popup); invalid serial-number keyboard inputs are flagged inline inside the input box (red border + message) in both the print dock and popup, blocking printing without a bottom status message | `unit/renderer/keyboard-inputs.test.ts`, `e2e/print-dock-keyboard-input.spec.ts`, `e2e/keyboard-input-reset.spec.ts` | unit / e2e |
| Data source type selector shows the same colored kind badge as the left substring list both in the trigger and in every option of the expanded custom list | `dom/data-source-shared-name.test.ts`, `e2e/barcode-source-page.spec.ts` | dom / e2e |
| Locate-record field search supports 从头查找 and cyclic directions, so a matching record before the current position is still found | `e2e/locate-record.spec.ts` | e2e |
| Text import character set list matches LabelShop/.NET: 自动检测 + 本机默认 + 140 Windows code pages; single-byte tables decode OEM/MAC/ISO/EBCDIC, multibyte pages map to text decoders | `unit/shared/data-import-encoding.test.ts`, `e2e/import-preview.spec.ts` | unit / e2e |
| Offline license editing/saving | `e2e/offline-license.spec.ts` | e2e |
| Electron launch/teardown probe | `e2e/spike.spec.ts` | e2e |
| Pixel parity, paper shapes, bitmap cache | `e2e/render-harness.spec.ts` | e2e |
| 左空/上空 and 打印位置微调 both move the label array and preview; the page keeps its explicit paper size so the shifted right edge is not clipped (single labels and impositions) | `unit/shared/print/print-layout.test.ts`, `unit/shared/print/plan.test.ts` | unit |
| Print preview outline stays on the shifted label's right edge; the explicit paper width keeps it inside the page | `e2e/render-harness.spec.ts` | e2e |
| Multi-up layouts skip text/barcode placed outside every label cell (with a print warning) instead of falling back to a full-page bitmap | `unit/shared/print/overlapping-objects.test.ts`, `integration/renderer/print-executor.test.ts` | unit / integration |
| Multi-line text wraps at its visible (width-scaled) box width; GDI-tight `.lsdx` boxes keep one line | `e2e/render-harness.spec.ts` | e2e |
| Workspace rulers, fit, zoom, clipping | `e2e/workspace-harness.spec.ts` | e2e |
| HTTP PUT + caller-supplied response cap | `unit/main/net.test.ts` | unit |
| Mall token encryption, device id and clear | `unit/main/mall-credentials.test.ts` | unit |
| Mall tenant/terminal/Bearer, errors, in-app auth (password/SMS/captcha/WeChat) and template/shared calls | `integration/main/mall-repository.test.ts` | integration |
| In-app mall login: password, SMS, WeChat scan states and session persistence | `unit/main/mall-auth.test.ts` | unit |
| One-time, 2-minute slider captcha secrets | `unit/main/mall-captcha.test.ts` | unit |
| Mall storefront window lifecycle and token sync | `integration/main/mall-service.test.ts` | integration |
| Mall IPC channel namespace/uniqueness | `contracts/mall-ipc.test.ts` | contracts |
| Software login dialog exposes SMS/password/WeChat methods | `e2e/start-page-entitlement.spec.ts` | e2e |
| Enterprise owners/admins renew in `/enterprise/center`; members see the administrator notice | `e2e/start-page-entitlement.spec.ts` | e2e |
| Edition/feature matrix and entitlement resolver | `unit/shared/entitlement.test.ts` | unit |
| Dongle volume parsing, matching, watcher | `unit/main/dongle.test.ts` | unit |
| Entitlement aggregation, offline snapshot, change events | `integration/main/entitlement-service.test.ts` | integration |
| Entitlement IPC channels | `contracts/entitlement-ipc.test.ts` | contracts |
| Read-only menu/context-menu gating | `unit/renderer/entitlement-menus.test.ts` | unit |
| Read-only print skips serial/auto-save | `unit/renderer/read-only-print.test.ts` | unit |
| Start page profile fields, renewal channel, thumbnails and space state | `unit/renderer/start-page.test.ts` | unit |
| Start page left-rail navigation defaults to recent and switches spaces | `e2e/start-page-entitlement.spec.ts` | e2e |
| Space panels expose template/image/data categories and platform category filter | `e2e/start-page-entitlement.spec.ts` | e2e |
| Personal cloud space folder tree scopes content by folder | `e2e/start-space-panel.spec.ts` | e2e |
| Personal cloud space opens `.lsdx` content in the editor | `e2e/start-space-panel.spec.ts` | e2e |
| Saving a cloud-opened template confirms cloud overwrite; declining saves locally; `.lsdx` overwrite becomes `.msdx` | `e2e/start-space-panel.spec.ts` | e2e |
| Personal/enterprise lists switch between icon and list views | `e2e/start-space-panel.spec.ts` | e2e |
| Folders with more than 30 files default to the list view; manual toggle resets per folder | `e2e/start-space-panel.spec.ts` | e2e |
| Cloud content classification (lsdx / legacy archive JSON / msdx) | `unit/msdx.test.ts` | unit |
| Save-as payload preserves raw text bytes | `unit/saveText.test.ts` | unit |
| Enterprise folder member defaults (all/read-only) and explicit permissions | `unit/shared/domain/shareFolderRules.test.ts` | unit |
| Folder member permission payload keeps the legacy visible-member list | `integration/main/mall-repository.test.ts` | integration |
| Read-only, edition, dongle, auth-loss and member start-page flows | `e2e/start-page-entitlement.spec.ts` | e2e |
| Template redaction of DB/RFID secrets | `unit/main/redaction.test.ts` | unit |
| Print report projection (no data snapshot) | `unit/main/print-report.test.ts` | unit |
| 新建标签 re-derives media from the saved printer class on reopen (LabelShop parity) and still remembers last confirmed page settings (left/top margins) | `e2e/label-format-sticky.spec.ts`, `unit/renderer/last-format.test.ts` | e2e / unit |
| Right-hand print panel and 标签格式设置/新建标签 share one printer setting (dock selection persists to preferences and the document; dialog selection flows back to the document) | `e2e/printer-selection-sync.spec.ts` | e2e |
| Print jobs shrink a page that is only slightly larger than the label grid back to the grid (roll backing margins) while A4 sheet formats keep their page and margins | `unit/shared/print/print-layout.test.ts` | unit |
| Windows printer lists only show real print queues: PnP devices without a queue and the app's own MaxLabel USB relay queues are hidden (they are picked under printer settings → USB port / the 直连打印机 entry) | `unit/renderer/printer-cache.test.ts`, `unit/main/printer-queue.test.ts` | unit |
| USB port candidates include queue-backed ports and PnP-only USB printers; generic command-set models (TSPL/ZPL/CPCL) are not used to match an entry to another brand's queue; picking a queue-less port creates a Generic / Text Only queue automatically | `unit/main/windows-usb-ports.test.ts`, `unit/shared/domain/printer-catalog.test.ts`, `dom/printer-port-queue-setup.test.ts` | unit / dom |
| Multi-selected text objects all receive format-bar patches (bold/font/size/colour) instead of only the first | `e2e/multi-select-format.spec.ts`, `unit/shared/domain/update-objects.test.ts` | e2e / unit |
| Selecting a barcode enables the format bar's text tools: font/size/bold/italic/underline/reverse/colour apply to the human-readable text, alignment maps to `barcodeOptions.humanAlign` without dropping other options | `e2e/format-bar-barcode.spec.ts`, `dom/format-bar-barcode.test.ts` | e2e / dom |
| Format bar font dropdown appends the selected printer's firmware fonts (driver + brand) as a bottom optgroup; selecting one sets `printerFont` and the mapped display family, selecting a system font clears `printerFont` | `dom/format-bar-barcode.test.ts`, `e2e/printer-font-preview.spec.ts` | dom / e2e |
| Barcode human-readable text supports 撑满: narrower text expands character spacing to the code width, wider text compresses font width; canvas raster, vector SVG/print and native HRI overlay share the same geometry | `unit/shared/print/barcode-hri-justify.test.ts`, `e2e/harness/render.ts`, `e2e/harness/vector-render.ts`, `e2e/format-bar-barcode.spec.ts` | unit / e2e |
| GDI print text: font stack, pt→ppem, eligibility, wrapping, anchor math, IPC payload validation | `unit/shared/print/native-text.test.ts`, `contracts/native-text.test.ts` | unit / contracts |
| GDI printing draws rounded-rect labels and the 打印标签边框 option as native stroke paths, so the border no longer becomes an opaque full-label bitmap that hides the content | `unit/renderer/gdi-roundrect.test.ts` | unit |
| 打印标签边框 frames the actual label size (not the larger paper/page width), follows 左空/上空 and 打印位置微调, and uses only a 0.2mm inset on all four sides (right/bottom may reach the printer's non-printable edge) | `unit/shared/print/print-border.test.ts`, `unit/renderer/gdi-roundrect.test.ts` | unit |
| GDI single-label print border is re-positioned to the driver's actual `PrintableArea` minus 0.2mm instead of drawing outside and being clipped; multi-up borders are not re-positioned | `unit/renderer/gdi-roundrect.test.ts` (op marker), main PowerShell `PrintableArea` probe | unit / manual |
| Driver print paper size: roll labels use the label/array size (e.g. 60×40, not the 62mm page with paper margins), sheets keep the page size; 左空/微调 still shift content inside that paper | `unit/shared/print/print-layout.test.ts`, `unit/renderer/gdi-roundrect.test.ts`, `integration/renderer/print-executor.test.ts` | unit / integration |
| Windows driver printing ignores the built-in TSPL `rotate180` flag, and switching to a Windows printer does not inherit it; confirming a label format without changing the printer keeps the document printer config | `unit/renderer/gdi-roundrect.test.ts`, `unit/renderer/printer-select-mode.test.ts` | unit |
| 原生 GDI 文字旋转绕模型框中心：旋转 180° 输出/对象自身旋转时锚点先绕框中心旋转，文字不再跑出标签或偏移裁切 | `unit/renderer/gdi-text-rotation.test.ts` | unit |
| 原生 GDI 单行文字支持字间距（charSpacing 毫米）：文本 op 下发 charSpacingMm，主进程逐字符绘制并保持对齐与原有排版边距 | `unit/renderer/gdi-text-spacing.test.ts` | unit |
| 撑满/字间距文字带下划线或删除线时避免逐字符装饰线断裂：SVG 驱动页与 GDI 文本路径整段回退位图（Fabric 画布），打印出连续直线 | `unit/shared/print/text-style.test.ts`, `e2e/harness/vector-render.ts` | unit / e2e |
| 旋转对象的包围盒绕对象框中心计算：旋转 180° 输出的图形/位图仍覆盖对象本身，不再因包围盒偏到框外而打印空白 | `unit/shared/print/bounds.test.ts`, `unit/renderer/rotated-graphics-bitmap.test.ts` | unit |
| GDI print text rasterizes 6pt Chinese at 203dpi as 1-bit (no grayscale), wraps by box width | `integration/main/gdi-text.test.ts` | integration |
| Multi-line line pitch is exactly fontSize × lineHeight: GDI uses ppem × factor (not TEXTMETRIC.tmHeight) and fabric must not apply its own 1.13 font-size multiplier | `unit/shared/print/native-text.test.ts`, `integration/main/gdi-text.test.ts`, `e2e/render-harness.spec.ts` | unit / integration / e2e |
| GDI text IPC is reachable from the renderer and rejects oversized payloads | `e2e/native-text-print.spec.ts` | e2e |
| GDI text bitmaps are stamped at the object anchor with 1:1 device pixels (small CJK pages go raster) | `e2e/render-harness.spec.ts` | e2e |
| Command printing (TSPL/ZPL/CPCL) reuses the GDI text bitmap and its absolute origin instead of canvas thresholding | `e2e/native-text-print.spec.ts`, `e2e/render-harness.spec.ts` | e2e |
| Editor canvas reproduces the GDI layout (line breaks, advance, ppem size) for GDI-eligible Chinese text while drawing smooth vector glyphs; print preview uses the same GDI bitmap as printing | `e2e/render-harness.spec.ts`, `e2e/native-text-print.spec.ts` | e2e |

| BPLA V1.9 command coverage, ellipse/Data Matrix fallback, long graphics and offset fixes | `unit/shared/print/bpla-*.test.ts`, `integration/bpla-engine.test.ts`, `contracts/bpla-golden.test.ts` | unit / contracts / integration |
| Template library open (local/personal/enterprise), batch msdx/lsdx upload, save-to-cloud prompt, naming/share removal | `unit/renderer/template-library.test.ts`, `integration/main/template-file-picker.test.ts`, `e2e/open-template.spec.ts`, `e2e/template-batch-upload.spec.ts` | unit / integration / e2e |
| Enterprise template open-element editing (editors configure allow-list; viewers edit only open elements; local saves keep restriction) | `unit/shared/domain/elementEditPolicy.test.ts`, `unit/renderer/element-editing.test.ts`, `e2e/element-open-editing.spec.ts` | unit / e2e |
All legacy P1 assertions are ported; the legacy suite was removed on 2026-10-18. See
`LEGACY-ASSERTIONS.md` for the mapping.
