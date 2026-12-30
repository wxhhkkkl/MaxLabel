# Windows 原生打印

主线使用 x64，Win7 分支使用 ia32。两者从相同的 C++ 源码生成独立的 MaxLabelPrint.exe。程序每次只处理一个作业，驱动阻塞或崩溃时可以单独结束该进程。GDI 提交和 USB RAW 发送只使用系统库，不要求用户安装 PowerShell、.NET、C++ 运行库或 Zig。打印机发现、设备查询、串口及可选的小字位图功能仍保留各自的实现。

## Windows 开发和打包

在 app 目录安装 npm 依赖。若 PATH 中没有 Zig 0.13.0，执行一次 `npm run setup:print`。它通过 Python 和 pip 将编译器安装到 node_modules 下的本地缓存。执行 npm ci 后需要重新准备该缓存。也可设置 ZIG 环境变量指向 zig.exe。

```powershell
npm run build:print -- ia32
npm run build:print -- x64
npm run test:integration -- windows-print print-executor print-ipc-errors printing-transport
npm run build
```

开发启动和构建会编译当前分支的目标。electron-builder 的 beforePack 依据实际目标再构建并将程序放在 resources 目录，位于 app.asar 外。Win7 打包必须指定 --ia32。在 64 位 Windows 上可分别运行两种架构的离屏测试。离屏测试不会提交作业，只有真实目标机才能验证纸张、边距、驱动和实际出纸。

## 协议与故障处理

- printPacket.ts 写入小端 MLP3 数据包。包头是 4 字节负载大小。UTF-16LE 字符串包括结尾零，位图为自顶向下、每行四字节对齐的单色像素，图片操作还可带一张尺寸相同的彩色 PNG（仅彩色打印机使用，单色打印机继续用单色位图）。程序通过匿名管道读取数据，无打印内容临时文件。
- 文本按 GDI+ 绘制：字体族没有安装粗体字形（如宋体/黑体）时用同色路径描边模拟粗体；换行按排版度量折行，避免 GDI+ 布局矩形的额外字距让刚好放得下的文字提前换行。
- GDI 根据指定的 Windows 队列名直接打开打印机，优先使用匹配的纸型。若驱动替换为不同尺寸，提交前返回 PaperSize。USB RAW 根据本地端口映射查找队列，核对原始字节数。
- 程序在 StartDoc 或 StartDocPrinter 前输出 READY，主进程先标记不可重试再写入授权字节 1。只有确认没有授权且可回退的 GDI 失败才可切到 Chromium。用户取消、回执冲突、结果未知均不自动重试。
- 准备阶段总限时 8 秒。授权后每个驱动操作限时 30 秒。EndDoc 成功代表已提交到系统，不能证明纸张已输出。
- --preview 在内存中渲染并返回每页的深色像素数和校验值。--probe 只初始化指定的驱动和纸张，返回 AREA（可打印区左、上、宽、高，单位为设备点，以及横纵 DPI）并释放 DC。打印边框按各标签坐标绘制，适应可打印区域时由渲染端逐格计算。两种模式都禁止 RAW 发送。

## 纸张与绘制

- MLP3 的文本操作携带行间距和倍数，条码位图使用独立类型 6。更新时须同时打包对应架构的打印程序。
- 模板使用物理纸张坐标，打印 DC 按 PHYSICALOFFSETX/Y 补偿。打印边框仍沿可打印区域绘制。硬件无法覆盖的区域会被裁切。
- 多联平张的越界背景可延伸到相邻间隙中点。正式打印前检查数据库绑定，编辑器中的占位数据不作为生产数据。

## 现场排查

在应用 userData 目录查看 native-print.jsonl 和上一份 native-print.jsonl.old。日志记录每个阶段开始时相对作业起点的毫秒数、最终阶段、耗时、授权标记和结果，不含标签内容与打印机名称。Win7 版默认目录为 %APPDATA%\MaxLabelWin7。

| 阶段 | 排查方向 |
| --- | --- |
| Launch / GdiplusStartup | 程序缺失、系统加载或 GDI+ 初始化 |
| OpenPrinter / EnumPrinters | 队列名称、端口、共享打印机或后台服务 |
| DocumentProperties / DeviceCapabilities / ApplyPaper | 驱动读取配置与匹配纸型 |
| CreateDC / PaperSize | 驱动初始化、实际纸张尺寸 |
| StartDoc / StartPage / Draw / EndPage / EndDoc | 驱动提交、页面绘制或后台处理 |
| StartDocPrinter / WritePrinter / EndDocPrinter | RAW 提交、写入与收尾 |

如果 authorized 为 true 且 status 为 unknown，先核对打印队列和实际输出，再决定是否补打。
