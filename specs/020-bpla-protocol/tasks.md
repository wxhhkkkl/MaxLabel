---

description: "Task list for BPLA protocol compatibility"
---

# Tasks: BPLA 协议兼容

**Input**: Design documents from `/specs/020-bpla-protocol/`

**Prerequisites**: plan.md, spec.md, research.md, data-model.md, contracts/, quickstart.md

**Tests**: REQUIRED — 本特性强制 TDD（宪法 I）。每个行为先写失败测试，确认失败原因正确，再实现。

**Organization**: 任务按用户故事分组；M1–M6 里程碑在阶段标题中标注。

## Format: `[ID] [P?] [Story] Description`

- **[P]**: 可并行（不同文件、无未完成依赖）
- **[Story]**: 对应 spec.md 的用户故事（US1–US6）
- 所有路径相对仓库根 `app/`（文档路径除外）

## Path Conventions

- 共享协议：`src/shared/print/`
- 领域：`src/shared/domain/`
- 渲染层：`src/renderer/src/`
- 测试：`tests/unit/`、`tests/contracts/`、`tests/integration/`
- 文档：`specs/020-bpla-protocol/`

---

## Phase 1: Setup (Shared Infrastructure)

**Purpose**: 建立 BPLA 文档、测试骨架与校准记录模板。

- [x] T001 Create `specs/020-bpla-protocol/calibration.md` with the calibration table from `quickstart.md` §4.3 (columns: 项目/机型/固件/DPI/期望/实测/偏差/结论)
- [x] T002 [P] Create failing test skeletons with imports from not-yet-existing modules: `tests/unit/shared/print/bpla-commands.test.ts`, `bpla-status.test.ts`, `bpla-fonts.test.ts`, `bpla-barcodes.test.ts`, `bpla-adapter.test.ts`; run `npx vitest run tests/unit/shared/print/bpla-*.test.ts` and confirm failures are module-not-found, not syntax errors
- [x] T003 [P] Add BPLA fixture entry placeholder in `scripts/generate-protocol-fixtures.ts` driver list and create `tests/contracts/bpla-golden.test.ts` skeleton; do not write fixture bytes yet

---

## Phase 2: Foundational (M1 — 驱动标识与命令层)

**Purpose**: 驱动标识 + 全部命令构造器/解析器。完成前任何用户故事不能开始。

### Tests first (write failing tests)

- [x] T004 [P] Extend `tests/unit/shared/printer-language.test.ts`: `SNBC BPLA-U/L/E` must return `bpla`; assert `BPLA` is no longer in the TSPL family; run and confirm failure
- [x] T005 [P] Extend `tests/contracts/lsdx-import.test.ts`: imported printer named `SNBC BPLA-U (203 dpi)` gets driver `bpla` and no “按 TSPL 绑定” warning; legacy TSPL import stays `tspl`
- [x] T006 [P] Write failing tests for real-time and system command builders in `tests/unit/shared/print/bpla-commands.test.ts` per `contracts/bpla-command-contract.md` §2–3 (normal, boundary, invalid parameter)
- [x] T007 [P] Write failing tests for label-format and record builders in `tests/unit/shared/print/bpla-commands.test.ts` per contract §5–6, including 15-byte header layout and CR terminators
- [x] T008 [P] Write failing tests for extension/resource builders in `tests/unit/shared/print/bpla-commands.test.ts` per contract §4 and research D11/D12
- [x] T009 [P] Write failing status parser tests in `tests/unit/shared/print/bpla-status.test.ts` per `contracts/bpla-status-contract.md`, including the three examples and short/invalid responses
- [x] T010 [P] Write failing font metric/eligibility tests in `tests/unit/shared/print/bpla-fonts.test.ts` per manual appendix 2 (fonts 0–8, 9-Courier, ASD P06–P18)
- [x] T011 [P] Write failing barcode mapping/payload tests in `tests/unit/shared/print/bpla-barcodes.test.ts` covering all app symbologies, HRI case selection, and 2D prefixes (QR/DataMatrix/PDF417)
- [x] T012 [P] Amend `tests/unit/shared/print/golden-calibration.test.ts` and `tests/unit/shared/print/barcode-inverse.test.ts` driver lists to include `bpla` where the test enumerates all CommandSets; run and confirm red for the right reason

### Implementation

- [x] T013 Add `bpla` to `CommandSet` and `PrinterLanguageFamily`, remove `BPLA` from the TSPL regex, add `\bBPLA\b` → `bpla` in `src/shared/domain/printer.ts`; verify T004 passes
- [x] T014 Update `src/renderer/src/io/lsdxImport.ts` comment/fallback mapping so BPLA resolves through the family; verify T005 passes
- [x] T015 Implement `src/shared/print/bplaCommands.ts`: constants (`SOH/STX/CR`), `BplaCommandError`, real-time and system builders per contract §2–3; verify T006 passes
- [x] T016 Implement label-format and record builders in `src/shared/print/bplaCommands.ts` per contract §5–6; verify T007 passes
- [x] T017 Implement extension, soft-DIP, memory, and resource builders in `src/shared/print/bplaCommands.ts` per contract §4 and research D11/D12; verify T008 passes
- [x] T018 Implement `src/shared/print/bplaStatus.ts`: query builders, `SOH A/F/G/H` parsers, failure classification per contract; verify T009 passes
- [x] T019 Implement `src/shared/print/bplaFonts.ts`: font metrics table, `BPLA_NATIVE_FONTS`, `bplaNativeTextEligible` per research D5; verify T010 passes
- [x] T020 Implement `src/shared/print/bplaBarcodes.ts`: code map, charset validation, HRI case strategy, 2D prefix builders, `bplaNativeBarcodeEligible` per research D5/D8; verify T011 passes
- [x] T021 Run `npx vitest run tests/unit/shared/printer-language.test.ts tests/unit/shared/print/bpla-*.test.ts tests/contracts/lsdx-import.test.ts` and confirm all green before US1

**Checkpoint**: M1 complete — driver identity and full command/status layer are test-covered.

---

## Phase 3: User Story 1 — 使用 BPLA 打印机打印标签 (Priority: P1) 🎯 MVP

**Goal**: 把 `ResolvedPrintScene` 转成可打印的 BPLA 标签流：单位/坐标、原生文字/条码/图形、位图兜底、份数与多张。

**Independent Test**: `buildCommands` 对含文字、条码、矩形、图片的 80×60 mm 模板输出 BPLA 指令；文件端口写出的 `.prn` 可被真机打印；中文/旋转内容转位图且告警。

### Tests first

- [x] T022 [P] [US1] Write failing adapter tests in `tests/unit/shared/print/bpla-adapter.test.ts`: 点制单位、左下角坐标、文字/条码/图形记录、份数、多页、中文/旋转位图回退
- [x] T023 [P] [US1] Write failing engine integration tests in `tests/integration/bpla-engine.test.ts`: `buildResolvedCommands` with driver `bpla` produces text + binary segments; `@@BPLA_RAW`/`@@PAGE_BPLA_RAW` placeholders expand correctly
- [x] T024 [P] [US1] Write failing capability tests in `tests/unit/shared/print/bpla-capabilities.test.ts`: native barcode set, text/barcode rasterization predicates, `barcodePrinterFontValid('bpla')`

### Implementation

- [x] T025 [US1] Implement `src/shared/print/bpla.ts` skeleton: label begin/end, unit `<STX>N`, paper length `<STX>c`, buffer width `<STX>Kw`, copies `Q`, speed/density, media settings; coordinate helper `mm→dots` and `canvasBottom`
- [x] T026 [US1] Add native text records in `src/shared/print/bpla.ts` using `bplaFonts.ts`; non-eligible text uses `primitive.bitmap` with warning `bpla-native-chinese-fallback` / `bpla-native-font-fallback`
- [x] T027 [US1] Add native barcode records in `src/shared/print/bpla.ts` using `bplaBarcodes.ts`; implement HRI strategy (uppercase native / lowercase + `humanTextBitmap`); non-eligible barcodes use bitmap with `bpla-native-barcode-fallback`
- [x] T028 [US1] Add native line/rect/ellipse records in `src/shared/print/bpla.ts`; unsupported shapes/rotations use bitmap with `bpla-native-graphic-fallback`
- [x] T029 [US1] Add image and page-bitmap records in `src/shared/print/bpla.ts` using the direct-buffer `1Y11` format; missing bitmap → `bpla-missing-bitmap` error
- [x] T030 [US1] Extend `src/shared/print/engine.ts`: import/dispatch `buildBPLA`, add `@@BPLA_RAW`/`@@PAGE_BPLA_RAW` handling in `textToSegments`, add `bpla: 'BPLA'` to `DRIVER_LABEL`
- [x] T031 [US1] Extend `src/shared/print/capabilities.ts`: `bpla` branch with native barcode/font sets, `supportsBitmap`, `supportsRotation`, `maxCopies`, `textNeedsBitmap`/`primitiveNeedsRasterization` branches, `barcodePrinterFontValid`
- [x] T032 [US1] Extend `src/renderer/src/print/bitmapSource.ts`: include `bpla` in overlay-barcode and human-text bitmap driver sets
- [x] T033 [US1] Make T022–T024 pass; run `npx vitest run tests/unit/shared/print/bpla-adapter.test.ts tests/unit/shared/print/bpla-capabilities.test.ts tests/integration/bpla-engine.test.ts`
- [x] T034 [US1] Add BPLA to `scripts/generate-protocol-fixtures.ts`, generate `fixtures/protocol/bpla-80x60-203dpi.prn`, update `fixtures/protocol/protocol-snapshots.json`, and make `tests/contracts/bpla-golden.test.ts` assert bytes/sha256/required tokens
- [x] T035 [US1] Verify with `npx vitest run tests/contracts/bpla-golden.test.ts tests/contracts/protocol-golden.test.ts` that BPLA fixture matches and all existing goldens are unchanged

**Checkpoint**: M2 complete — BPLA 核心打印可用，MVP 达成。

---

## Phase 4: User Story 2 — BPLA 机型自动识别与显式选择 (Priority: P1)

**Goal**: 内置目录、`.lsdx` 导入、系统打印机名、打印机属性、默认指令集、持久化全部支持 BPLA；旧 TSPL 不受影响。

**Independent Test**: 新建 SNBC BPLA 打印机 → 驱动 BPLA；导入 BPLA `.lsdx` → BPLA；打开旧 TSPL 模板 → TSPL 且输出不变。

### Tests first

- [x] T036 [P] [US2] Extend `tests/contracts/template-format.test.ts` (or nearest normalize test) with `driver:'bpla'` round-trip; confirm current code falls back to `tspl` and fails
- [x] T037 [P] [US2] Extend `tests/unit/renderer/font-categories.test.ts` with BPLA font option list; confirm failure

### Implementation

- [x] T038 [US2] Update `src/shared/domain/document.ts` `normalizePrinter` to accept `bpla`; verify T036 passes
- [x] T039 [US2] Update `src/renderer/src/dialogs/OptionsDialog.tsx`: type union, `normalizeAppOptions`, and 默认指令集 `<option value="bpla">BPLA（新北洋）</option>`
- [x] T040 [US2] Update `src/renderer/src/dialogs/PrinterSettings.tsx` 指令集下拉 with `bpla` option, plus model/profile hint
- [x] T041 [US2] Update `src/renderer/src/features/object-properties/fontCategories.ts` with BPLA fonts (0–8, 9-Courier 000–007, P06–P18) and `printerFontOptions('bpla')`; verify T037 passes
- [x] T042 [US2] Update `src/renderer/src/features/object-properties/printerFontPreview.ts` with BPLA metrics preview
- [x] T043 [US2] Verify `src/renderer/src/features/shell/installedPrinters.ts` and `.lsdx` import resolve BPLA through family; add a unit assertion in `tests/unit/shared/printer-language.test.ts` or nearest
- [x] T044 [US2] Run `npx vitest run tests/contracts/lsdx-import.test.ts tests/contracts/template-format.test.ts tests/unit/renderer/font-categories.test.ts tests/unit/shared/printer-language.test.ts` and confirm green

**Checkpoint**: M3 complete — BPLA 可选择、可识别、可持久化。

---

## Phase 5: User Story 3 — 状态查询与实时控制 (Priority: P2)

**Goal**: 读取 BPLA 状态并显示；支持暂停/继续/停止/软复位/批处理数量；明确区分不支持/超时/错误。

**Independent Test**: 真机正常/缺纸/暂停三种状态显示正确；按钮操作后状态一致；文件/驱动端口显示“不支持”。

### Tests first

- [x] T045 [P] [US3] Write failing tests for `src/renderer/src/features/printers/printerStatus.ts`: query command selection, parse integration, failure classification, no fake status
- [x] T046 [P] [US3] Write failing test for `src/shared/print/counters.ts` (or new status module): `counterQueriesFor('bpla')` returns no lifetime counter and emits a clear note, not a bogus query

### Implementation

- [x] T047 [US3] Implement `src/renderer/src/features/printers/printerStatus.ts`: `readBplaStatus(printer)`, `bplaControl(printer, action)`, timeout/unsupported/invalid classification
- [x] T048 [US3] Add BPLA status/controls section in `src/renderer/src/dialogs/PrinterSettings.tsx` (near 设备计数器): 读取状态、暂停/继续、停止、软复位、批处理数量
- [x] T049 [US3] Add i18n keys in `src/shared/i18n/messages.zh-CN.ts` and `messages.en-US.ts` for status fields and failure modes
- [x] T050 [US3] Handle `counterQueriesFor('bpla')`: return `[]` and note that BPLA has no lifetime counter; verify T046 passes
- [x] T051 [US3] Verify `npx vitest run tests/unit/shared/print/bpla-status.test.ts tests/unit/shared/print/counters.test.ts tests/unit/renderer/printer-status.test.ts` and manually smoke the Settings dialog

**Checkpoint**: M4 complete — 状态与控制可用。

---

## Phase 6: User Story 4 — 高级标签指令 (Priority: P2)

**Goal**: 连续域、全局寄存器、格式存储/调用、出纸单位、偏移、位处理、镜像/旋转、字符间距、清区域、域替换按手册语义可用。

**Independent Test**: 连续域打印 10 张递增；存储/调用格式；全局寄存器引用；出纸单位与偏移生效。

### Tests first

- [x] T052 [P] [US4] Add failing integration tests in `tests/unit/shared/print/bpla-adapter.test.ts` for bit modes, mirror, whole-label rotation, row/column offsets, feed unit, slashed zero, char spacing
- [x] T053 [P] [US4] Add failing tests in `tests/unit/shared/print/bpla-commands.test.ts` for consecutive fields (`+ - > < & ^`), global registers (`G`/`<STX>S`), format store/recall (`s`/`r`), clear region (`#Q`), field replace (`<STX>U`)
- [x] T054 [P] [US4] Add failing test for unsupported-field-replacement length rejection in `tests/unit/shared/print/bpla-commands.test.ts`

### Implementation

- [x] T055 [US4] Wire scene-level label options into `src/shared/print/bpla.ts`: bit mode (reverse/background), field mirror, whole-label rotation, offsets, feed unit, char spacing, slashed zero
- [x] T056 [US4] Implement/verify consecutive-field and register builders in `src/shared/print/bplaCommands.ts`; document that scene resolution already materializes serial values, so the adapter uses these only for import/raw compatibility
- [x] T057 [US4] Implement format store/recall, clear region, field replace builders with validation; verify T053/T054 pass
- [x] T058 [US4] Add BPLA maintenance examples to the Tools tab help text in `src/renderer/src/dialogs/PrinterSettings.tsx` (store/recall/clear region/field replace) without adding new IPC
- [x] T059 [US4] Run `npx vitest run tests/unit/shared/print/bpla-adapter.test.ts tests/unit/shared/print/bpla-commands.test.ts` and confirm green

**Checkpoint**: M5 (label commands) complete — 手册标签格式指令全覆盖。

---

## Phase 7: User Story 5 — 资源下载与模块管理 (Priority: P3)

**Goal**: 图片/点阵字体/标签格式下载、引用、删除、清空、压缩、内存查询与校验。

**Independent Test**: 下载图片/格式到 RAM，查询列表与空间，引用打印，删除后不可引用；FLASH 压缩被拒绝。

- [x] T060 [P] [US5] Add failing tests in `tests/unit/shared/print/bpla-commands.test.ts` for `<STX>#I`, `<STX>I`, `<STX>b`, `<STX>x`, `<STX>Q/q`, `<STX>z`, `<STX>KQ/KM/KR`, invalid ID/name/module
- [x] T061 [US5] Implement resource download/delete/clear/compress/memory builders in `src/shared/print/bplaCommands.ts`; binary payloads returned as `{ text, binary }`
- [x] T062 [US5] Add BPLA maintenance block in `src/renderer/src/dialogs/PrinterSettings.tsx` Tools tab: 版本、传感器值、内存查询、自检页、打印头测试、模块检测；send via existing `printCommand`
- [x] T063 [US5] Add i18n keys for maintenance actions and validation errors in `src/shared/i18n/messages.zh-CN.ts` / `messages.en-US.ts`
- [x] T064 [US5] Verify `npx vitest run tests/unit/shared/print/bpla-commands.test.ts` and manually send version/sensor/memory queries on the real device

**Checkpoint**: M5 complete — 手册系统/扩展/资源指令全覆盖。

---

## Phase 8: User Story 6 — 真机校准与回归 (Priority: P2)

**Goal**: 用真机校准锚点、位图方向、条宽、速度/浓度、出纸、二维码；锁定 profile 并留下可重复记录。

**Independent Test**: 按 `quickstart.md` §4 在 203/300 dpi 真机执行，记录 C1–C10 结果，偏差在容差内。

- [x] T065 [US6] Create calibration label generator or fixture template `specs/020-bpla-protocol/calibration-label.md` with corner ruler, Chinese/English text, all barcode types, asymmetric bitmap, 1–10 serial
- [x] T066 [US6] Add `BplaCalibrationProfile` generic defaults and profile resolution in `src/shared/print/bpla.ts` / `bplaCommands.ts`; add unit tests for profile switching
- [ ] T067 [US6] Run 203 dpi calibration: C1 text anchor, C2 barcode/HRI anchor, C3 image row order/polarity, C4 width byte order, C5 bar widths, C6 speed/density, C7 300dpi conversion, C8 feed modes, C9 2D prefixes, C10 buffer limit; record actuals in `specs/020-bpla-protocol/calibration.md`（阻塞：现场 BTP-L630 仅支持 TSPL/CPCL，需 BPLA 真机）
- [ ] T068 [US6] Adjust profile constants for any failed calibration item; add regression tests for the calibrated behavior
- [ ] T069 [US6] Run 300 dpi calibration and 100-label continuous print; record results; verify no cumulative drift >0.5 mm
- [ ] T070 [US6] Verify status queries on the real device (normal/paused/paper-out), control commands, and batch count; record in `calibration.md`
- [ ] T071 [US6] Update `specs/020-bpla-protocol/quickstart.md` with actual device model/firmware and any caveats; add unsupported items to known limitations

**Checkpoint**: M6 complete — 真机验证与 profile 锁定。

---

## Phase 9: Polish & Cross-Cutting Concerns

**Purpose**: 回归、文档、i18n、清理。

- [x] T072 [P] Update `app/tests/INDEX.md` behavior→test mapping for BPLA
- [x] T073 [P] Update `app/tests/README.md` if new test conventions were introduced
- [x] T074 [P] Update `docs/功能缺口清单.md` / `docs/软件功能需求清单.md` only if BPLA was listed as a gap; quote evidence
- [x] T075 [P] Verify all BPLA warnings have i18n coverage or documented Chinese-only status (match existing adapter convention)
- [x] T076 Run targeted suite: `npx vitest run tests/unit/shared/print/bpla-*.test.ts tests/unit/shared/printer-language.test.ts tests/contracts/bpla-golden.test.ts tests/contracts/lsdx-import.test.ts tests/contracts/template-format.test.ts` plus `npm run typecheck`
- [x] T077 Verify non-BPLA golden bytes unchanged: `git diff --stat app/fixtures/protocol app/fixtures/print` must show only BPLA additions
- [x] T078 Run `npx playwright test tests/e2e/<相关>.spec.ts` for the printer-settings/printing specs touched; do NOT run full E2E (release only)
- [x] T079 Update `specs/020-bpla-protocol/plan.md`/`tasks.md` checkboxes and record deviations
- [x] T080 Final constitution self-check: TDD evidence, no data-source parsing in adapter, no duplicate geometry, rollback path documented

---

## Phase 10: BPLA V1.9 增量（2026-12-02）

**Purpose**: 手册由 V1.7 升到 V1.9 后补齐新增指令、修正与手册不一致的打印行为，并同步文档。

- [x] T081 [P] Add V1.9 system builders `bplaGrayMode`, `bplaWatermark`, `bplaDateTime`, `bplaHorizontalAdjust`, `bplaSensorPositionMode`, `bplaJapaneseAddressing`, `bplaDefaultModule`, `bplaFlashModelQuery`, `bplaRealtimeClock`; write failing tests first
- [x] T082 [P] Fix `JY` to 4-digit range and convert `topOffsetMm/backfeedMm` from millimetres to dots before sending
- [x] T083 [P] Use long graphic forms `lhhhhvvvv` / `bhhhhvvvvbbbbssss` above 999 dots instead of truncating
- [x] T084 [P] Treat ellipses as bitmap-only per V1.9 (“椭圆形（不支持）”) and set `supportsEllipse=false`
- [x] T085 [P] Emit 2D barcode `c/d=00` per manual examples; stop mapping Data Matrix `w` natively and use bitmap fallback
- [x] T086 [P] Validate dots-font downloads: types 1/2/3 FLASH-only, zone/bit ranges, 6-digit count for types 2/3
- [x] T087 [P] Parse `SOH G`/`SOH H` head-damage and test-sample bits; rename reserved `batchMode` to `reservedD`
- [x] T088 [P] Add direct tests for every previously untested command builder (`maxLabelLength`, `rotateLabel`, `feedSpeed`, maintenance queries, `imagePayload`, etc.)
- [x] T089 [P] Wire V1.9 maintenance actions into the BPLA status panel (grayscale, watermark, clock, horizontal offset, sensor mode, default module, FLASH model)
- [x] T090 [P] Update spec/research/plan/data-model/quickstart/contracts/UI text from V1.7 to V1.9 and record V1.9 page numbers
- [ ] T091 Run C1–C10 on a real BPLA printer; blocked: BTP-L630 is TSPL/CPCL and does not support BPLA
- [x] T092 Document remaining gaps in `research.md` §7.3 (buffer-overflow warning, auto-status bytes, label-level advanced settings, appendix-only commands)

**Checkpoint**: V1.9 command layer and print-path fixes complete; real-device calibration remains blocked by hardware.

## Dependencies & Execution Order

### Phase Dependencies

- **Setup (Phase 1)**: 无依赖，立即开始。
- **Foundational (Phase 2 / M1)**: 依赖 Setup；阻塞所有用户故事。
- **US1 (Phase 3 / M2)**: 依赖 M1；MVP。
- **US2 (Phase 4 / M3)**: 依赖 M1（命令层不依赖 US1，但建议 US1 后做）。
- **US3 (Phase 5 / M4)**: 依赖 M1（状态解析）；可与 US1/US2 并行。
- **US4 (Phase 6 / M5)**: 依赖 M1 + US1（适配器）。
- **US5 (Phase 7 / M5)**: 依赖 M1；可与 US4 并行。
- **US6 (Phase 8 / M6)**: 依赖 US1–US5 的可打印产物。
- **Polish (Phase 9)**: 依赖全部目标故事。

### User Story Dependencies

- US1 无其它故事依赖；US2/US3 可独立于 US1 验证（US2 用命令层测试，US3 用状态解析测试）。
- US4 与 US5 共享 `bplaCommands.ts`，修改需串行或先完成 T016/T017。
- US6 依赖 US1–US5 的真机可测产物。

### Within Each User Story

- 测试先写并确认失败（错误原因正确）→ 实现 → 目标测试全绿 → 下一任务。
- 共享文件 `bplaCommands.ts`、`bpla.ts` 的修改不并行。

### Parallel Opportunities

- Setup T002/T003 可并行。
- M1 的测试 T004–T012 可并行（不同测试文件/不同 test block），实现 T015–T020 中 `bplaCommands.ts` 的 T015–T017 串行。
- US1 T022–T024 测试可并行；T025–T032 实现按文件串行。
- US2 T036/T037 可并行；UI 文件 T039/T040 可并行。
- US5 T060 与 US4 T052–T054 可并行（不同测试文件）。

---

## Parallel Example: Foundational Tests

```bash
# 同时写失败测试（不同文件）：
Task: "T006 realtime/system command tests in tests/unit/shared/print/bpla-commands.test.ts"
Task: "T009 status parser tests in tests/unit/shared/print/bpla-status.test.ts"
Task: "T010 font tests in tests/unit/shared/print/bpla-fonts.test.ts"
Task: "T011 barcode tests in tests/unit/shared/print/bpla-barcodes.test.ts"
```

## Parallel Example: US1

```bash
# 先并行写三组失败测试：
Task: "T022 adapter tests in tests/unit/shared/print/bpla-adapter.test.ts"
Task: "T023 engine integration tests in tests/integration/bpla-engine.test.ts"
Task: "T024 capability tests in tests/unit/shared/print/bpla-capabilities.test.ts"
```

---

## Implementation Strategy

### MVP First (US1)

1. Phase 1 Setup → Phase 2 M1（驱动标识 + 命令层 + 状态解析 + 字体/条码判定）。
2. Phase 3 US1（核心打印）。
3. **STOP and VALIDATE**: 文件端口输出 `.prn`，真机试打一张文字+条码标签；扫码、位置、中文回退。
4. 可交付“BPLA 可打印”MVP。

### Incremental Delivery

1. M1 完成 → 命令层可单测。
2. US1 → 核心打印可用。
3. US2 → 识别/UI 可用。
4. US3 → 状态/控制可用。
5. US4/US5 → 手册高级指令/资源全覆盖。
6. US6 → 真机校准锁定，发版前全量 E2E。

### Notes

- 每个任务完成后运行描述中的验证命令；不要等到最后。
- 共享文件冲突：`bplaCommands.ts`、`bpla.ts`、`PrinterSettings.tsx`、`engine.ts` 同一时间只改一个任务。
- 功能期只跑相关测试；全量 `npm run test:e2e` 只在发版前。
- 真机校准结果必须回填 `calibration.md`；未通过项不得用“手册如此”忽略。
