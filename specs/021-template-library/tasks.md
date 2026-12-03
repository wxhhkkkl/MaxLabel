---

description: "Task list for template library open, batch upload, and save-to-cloud prompt"
---

# Tasks: 模板库打开、批量上传与本地保存云同步

**Input**: Design documents from `/specs/021-template-library/`

**Prerequisites**: plan.md, spec.md, research.md, data-model.md, contracts/template-library-contract.md, quickstart.md

**Tests**: REQUIRED — 本特性遵循项目宪法 I（TDD）。每个行为先写会失败的测试，确认失败原因正确，再实现。没有自动化的 UI 交互用 E2E 覆盖；真机/人工检查写入 quickstart。

**Organization**: 任务按用户故事分组；P1（US1/US2）优先，P2（US3/US4）随后。共享文件（`App.tsx`、`StartSpacePanel.tsx`、`ShareSpaceDialog.tsx`、i18n）不得并行修改。

## Format: `[ID] [P?] [Story] Description`

- **[P]**: 可并行（不同文件、无未完成依赖）
- **[Story]**: 对应用户故事 US1–US4
- 所有路径相对仓库根 `app/`（文档路径除外）

## Path Conventions

- 主进程：`src/main/`
- preload/共享契约：`src/preload/`、`src/shared/`
- 渲染层：`src/renderer/src/`
- 测试：`tests/unit/`、`tests/integration/`、`tests/contracts/`、`tests/e2e/`
- 文档：`specs/021-template-library/`

---

## Phase 1: Setup (Shared Test Infrastructure)

**Purpose**: 建立可重复的模板库/批量上传测试夹具与 IPC stub，供各故事复用。

- [x] T001 [P] Add test fixtures for valid `.msdx`, legacy `.lsdx`, corrupt template, and same-name files under `app/tests/fixtures/template-library/`; reuse existing fixtures where possible
- [x] T002 [P] Add reusable share-space IPC stub helper covering overview/folders/content page/create/update/delete under `app/tests/helpers/shareIpcStub.ts`
- [x] T003 [P] Extend `app/tests/e2e/fixtures/electron-app.ts` and README notes to support `MAXLABEL_PICK_PATHS` multi-select paths for E2E
- [x] T004 [P] Add test helpers for `AppOptions` with `cloudUploadPromptDisabled` under `app/tests/helpers/factories.ts` (or nearest existing options factory)

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: 共享库浏览、目标选择、多选 IPC、偏好字段与 i18n 基础；完成前任何用户故事不能完整交付。

**⚠️ CRITICAL**: 共享文件改动必须串行；先完成测试骨架再实现。

### Tests first

- [x] T005 [P] Write failing integration tests for `dialog:pickFiles` multi-select, cancel, per-path grant success/failure (`failures` payload), and invalid path handling in `app/tests/integration/main/template-file-picker.test.ts`
- [x] T006 [P] Write failing unit tests for `useShareLibrary` overview/folders/page/error/loading and enterprise permission states in `app/tests/unit/renderer/share-library.test.ts`
- [x] T007 [P] Write failing unit tests for `templateDestination` scope/folder validation, personal root vs enterprise folder, read-only/quota rejection in `app/tests/unit/renderer/template-destination.test.ts`
- [x] T008 [P] Write failing tests for `AppOptions.cloudUploadPromptDisabled` and `AppOptions.lastOpenTemplateSource` default/normalize/persistence in `app/tests/unit/renderer/app-options.test.ts`

### Implementation

- [x] T009 Add `IPC_CHANNELS.pickFiles`/`pickFiles` types in `app/src/shared/ipcContract.ts`, preload binding in `app/src/preload/index.ts`, and multi-select handler with per-path `grantPath`, `failures` payload, and `MAXLABEL_PICK_PATHS` in `app/src/main/ipc/registerFileIpc.ts`; verify T005
- [x] T010 Implement `app/src/renderer/src/features/cloud/useShareLibrary.ts` for overview/folders/pagination/error/loading; verify T006
- [x] T011 Implement `app/src/renderer/src/features/cloud/templateDestination.ts` plus `TemplateLibraryDestinationPicker.tsx` under `app/src/renderer/src/features/cloud/`; treat personal `folderId=null/0` as root and enterprise folder as required; verify T007
- [x] T012 Add `cloudUploadPromptDisabled` and `lastOpenTemplateSource` to `AppOptions` defaults/normalize/save in `app/src/renderer/src/dialogs/OptionsDialog.tsx` (no UI toggle yet); verify T008
- [x] T013 Add `openTemplate` and `cloudUploadPrompt` modal variants to `app/src/renderer/src/features/shell/modalTypes.ts` and `ModalHost.tsx` (placeholders allowed until story implementation)
- [x] T014 Add all new i18n keys and template-library terminology to `app/src/shared/i18n/messages.zh-CN.ts`, `messages.en-US.ts`, `property.en-US.ts`, `menu.en-US.ts`, and `help.ts`

**Checkpoint**: 基础类型、IPC、偏好、i18n 与测试骨架完成；用户故事可开始。

---

## Phase 3: User Story 1 — 从个人/企业模板库打开模板 (Priority: P1) 🎯 MVP

**Goal**: File > Open/起始页“打开”进入统一打开页，提供本机文件、个人模板库、企业模板库；可从库中打开模板，权限/空库/错误状态明确。

**Independent Test**: 在已登录、未登录、企业席位有效/失效四种环境打开“打开模板”，确认三入口与状态说明；从个人/企业库各打开一份模板；本机文件打开行为不回归。

### Tests first

- [x] T015 [P] [US1] Add failing E2E tests for open-template tabs, default last-used tab, login/enterprise states, empty/error states, open-in-new-tab action, and SC-001 action-count/5s budget in `app/tests/e2e/open-template.spec.ts`
- [x] T016 [P] [US1] Add failing unit tests for open-template state helpers (default tab, permission message selection, source labels) in `app/tests/unit/renderer/open-template-state.test.ts`
- [x] T017 [P] [US1] Extend `app/tests/e2e/start-space-panel.spec.ts` stubs/assertions for opening an item with `CloudOrigin`

### Implementation

- [x] T018 [P] [US1] Implement `app/src/renderer/src/features/cloud/openTemplateState.ts` (default tab, permission/labels) and verify T016
- [x] T019 [US1] Implement `app/src/renderer/src/dialogs/OpenTemplateDialog.tsx` with three tabs, local-file action, personal/enterprise library lists via `useShareLibrary` (show name/create-or-upload time/size/thumb), “旧版云模板” action (`onOpenLegacyCloud`), and open events
- [x] T020 [US1] Wire `OpenTemplateDialog` into `app/src/renderer/src/features/shell/ModalHost.tsx` and add `handleOpenTemplate`/`handleOpenLocalFile` in `app/src/renderer/src/App.tsx`; File > Open and Start page Open open the dialog; persist `lastOpenTemplateSource`
- [x] T021 [US1] Wire “旧版云模板” to `CloudTemplateDialog`; change the `cloudtpl` ModalHost branch to render without `activeDoc`, make `CloudTemplateDialog` accept no current document, and hide “上传当前模板” in read-only legacy mode
- [x] T022 [US1] Reuse existing `handleOpen`/`loadCloudContent` logic for local files and cloud-opened templates; preserve current `.lsdx` conversion/warnings and open-in-new-tab behavior (do not replace the current tab)
- [x] T023 [US1] Add local tab “浏览本机文件” and recent-template list in `app/src/renderer/src/dialogs/OpenTemplateDialog.tsx`
- [x] T024 [US1] Add test ids/styles/i18n for open page and update `app/src/renderer/src/pages/StartPage.tsx` Open action to open the dialog
- [x] T025 [US1] Make T015/T017 pass, including new-tab behavior, last-used tab persistence, legacy cloud-template entry, and SC-001 action/time assertions; run targeted `npx playwright test tests/e2e/open-template.spec.ts tests/e2e/start-space-panel.spec.ts`

**Checkpoint**: US1 可独立交付：打开页三入口、权限状态、库内打开。

---

## Phase 4: User Story 2 — 本地保存后按需上传到云模板库 (Priority: P1)

**Goal**: 保存本机文件成功后提示上传；可选个人/企业库与文件夹；支持“不再提示”持久偏好与系统设置恢复；本机保存永不因云上传失败回滚。

**Independent Test**: 保存本机文件后分别选择暂不上传/个人库/企业库文件夹/上传失败；保存到本机模板库不弹提示；云来源文档保存不重复提示；勾选不再提示后重启仍不弹，并在系统设置可恢复。

### Tests first

- [x] T026 [P] [US2] Add failing unit tests for `cloudUploadPrompt` trigger rules/preference (local file only, skip cloud-origin/local library, no-ask persistence) in `app/tests/unit/renderer/cloud-upload-prompt.test.ts`
- [x] T027 [P] [US2] Add failing E2E tests for save prompt, no prompt on local template library, no prompt on cloud-origin, no-ask persistence/re-enable in `app/tests/e2e/open-template.spec.ts`

### Implementation

- [x] T028 [P] [US2] Implement `app/src/renderer/src/features/cloud/cloudUploadPrompt.ts` pure helpers and verify T026
- [x] T029 [US2] Implement `app/src/renderer/src/dialogs/CloudUploadPromptDialog.tsx` with upload/暂不上传/不再提示 and destination picker; use `share.content.create`
- [x] T030 [US2] Modify `app/src/renderer/src/App.tsx` `saveTab`: after successful local-file save, trigger the prompt only for non-cloud-origin documents; never trigger for `template:saveToLib`
- [x] T031 [US2] Add the `OptionsDialog.tsx` UI toggle to re-enable the prompt and persist `cloudUploadPromptDisabled=false` (field/default work is T012)
- [x] T032 [US2] Handle upload failure/retry without changing local file or `cloudOrigin`; show actionable error
- [x] T033 [US2] Make T027 pass; run targeted `npx playwright test tests/e2e/open-template.spec.ts`

**Checkpoint**: US2 可独立交付：保存提示、目标选择、偏好恢复、失败不回滚。

---

## Phase 5: User Story 3 — 批量上传模板并自动转换 lsdx (Priority: P2)

**Goal**: 个人/企业模板库一次选择多个 `.msdx`/`.lsdx`；`.lsdx` 自动转 `.msdx`；逐文件成功/失败/跳过；同目标文件夹同名逐个询问。

**Independent Test**: 选择 5 个 `.msdx` + 5 个 `.lsdx` 上传到个人/企业文件夹，确认 10 个 `.msdx` 结果与转换警告；混入损坏文件和同名文件，确认其余成功、每个冲突弹窗出现。

### Tests first

- [x] T034 [P] [US3] Add failing unit tests for `templateUploadBatch` with 5 `.msdx` + 5 `.lsdx` (10-file SC-002 case), conversion order, per-item statuses, partial failure, cancel, `success+failure+skipped=total`, quota preflight, and `retryable` retry semantics in `app/tests/unit/renderer/template-upload-batch.test.ts`
- [x] T035 [P] [US3] Extend failing integration tests for `dialog:pickFiles` + `share.content.page/create/update` call order and duplicate scope in `app/tests/integration/main/template-batch-upload.test.ts`
- [x] T036 [P] [US3] Add failing E2E tests for 5 `.msdx` + 5 `.lsdx` multi-select upload (10-file SC-002 case), `.lsdx` conversion, duplicate prompts, partial failure, quota-error preflight, and retry summary in `app/tests/e2e/start-space-panel.spec.ts`

### Implementation

- [x] T037 [P] [US3] Implement `app/src/renderer/src/features/cloud/templateUploadBatch.ts` (sequential state machine, conflict callback, cancel, result counts) and verify T034
- [x] T038 [US3] Implement per-file read/convert: `template:openPath` + `importLsdx` + `toMsdx`; `targetName` must end `.msdx`; preserve warnings
- [x] T039 [US3] Implement same-folder duplicate detection via paginated `share.content.page` and overwrite (`share.content.update`)/skip/rename (`share.content.create`) per contract
- [x] T040 [US3] Update template-category upload in `app/src/renderer/src/pages/start/StartSpacePanel.tsx` to use `pickFiles` + batch; keep non-template categories single-file
- [x] T041 [US3] Update only template upload (`contentType=1`, personal/enterprise) in `app/src/renderer/src/dialogs/ShareSpaceDialog.tsx` to use the batch flow and destination picker; leave platform and non-template uploads unchanged
- [x] T042 [US3] Add batch progress/result summary and per-conflict prompt UI (reuse a shared dialog under `app/src/renderer/src/dialogs/`)
- [x] T043 [US3] Refresh overview/list after success/partial failure; show success/failure/skip counts and retry only `retryable` failed items; surface quota/permission preflight errors
- [x] T044 [US3] Make T036 pass; run targeted `npx playwright test tests/e2e/start-space-panel.spec.ts`

**Checkpoint**: US3 可独立交付：批量选择、lsdx 转换、逐文件结果、同名处理。

---

## Phase 6: User Story 4 — 移除文件菜单分享入口与统一命名 (Priority: P2)

**Goal**: 文件菜单不再有“分享(T)...”及等价命令；个人/企业空间在全应用统一改名为模板库，总入口“模板库”，平台保留“平台共享空间”；既有云端数据仍可访问。

**Independent Test**: 打开文件菜单确认无分享；打开页/起始页/菜单/帮助无旧称；个人/企业既有模板仍可打开/上传。

### Tests first

- [x] T045 [P] [US4] Add failing unit test for File menu items not containing share/cloud template share action in `app/tests/unit/renderer/app-menu.test.ts`
- [x] T046 [P] [US4] Add failing E2E assertions for no file-menu share; no standalone “共享空间” total/personal/enterprise labels; exact platform label “平台共享空间” remains, in `app/tests/e2e/open-template.spec.ts`

### Implementation

- [x] T047 [US4] Remove the `分享(T)...` item (and equivalent menu command) from `app/src/renderer/src/features/commands/appMenus.ts`
- [x] T048 [US4] Rename UI component labels to “模板库/个人模板库/企业模板库/平台共享空间” in `app/src/renderer/src/pages/StartPage.tsx`, `pages/start/StartSpacePanel.tsx`, `dialogs/ShareSpaceDialog.tsx`, and `dialogs/CloudTemplateDialog.tsx`
- [x] T049 [US4] Update all i18n/help/menu labels in `app/src/shared/i18n/*` to the new terms; keep the exact platform label “平台共享空间”; remove standalone “共享空间” total/personal/enterprise labels and “个人空间/企业空间/个人共享空间/企业共享空间/个人云空间/企业云空间” old names
- [x] T050 [US4] Make T045/T046 pass; verify both `share.*` personal/enterprise templates and `mall.templates` legacy cloud templates remain openable/save-as via their entries; `mall.templates` current-template upload is available only when a current document exists

**Checkpoint**: US4 可独立交付：文件菜单无分享、命名统一、数据保留。

---

## Phase 7: Polish & Cross-Cutting Concerns

- [x] T051 [P] Update `app/tests/INDEX.md` and `app/tests/README.md` with new open-page/batch-upload/save-prompt test mappings and `MAXLABEL_PICK_PATHS`
- [x] T052 [P] Update `specs/021-template-library/quickstart.md` if actual commands/paths differ; record manual validation results
- [x] T053 Run `npm run typecheck` and targeted Vitest suites (`app/tests/unit/renderer/template-*.test.ts`, `app/tests/unit/renderer/open-template-*.test.ts`, `app/tests/integration/main/template-*.test.ts`); fix regressions
- [x] T054 Run targeted E2E: `npx playwright test tests/e2e/open-template.spec.ts tests/e2e/start-space-panel.spec.ts tests/e2e/template-roundtrip.spec.ts` (do NOT run full E2E)
- [x] T055 Manual quickstart validation per `specs/021-template-library/quickstart.md`: three-tab open, batch msdx+lsdx, duplicate prompts, save prompt/no-ask/re-enable, local library no prompt, share absent, naming
- [x] T056 Final constitution self-check across `app/src` and `app/tests`: TDD evidence, no duplicate lsdx parsing, no new service/process, no old names/leftover share menu; clean orphan imports/tests

---

## Dependencies & Execution Order

### Phase Dependencies

- **Setup (Phase 1)**: 无依赖，立即开始。
- **Foundational (Phase 2)**: 依赖 Setup；阻塞 US1–US4 完整交付。
- **US1 (Phase 3)**: 依赖 Foundational；MVP。
- **US2 (Phase 4)**: 依赖 Foundational；与 US1 共享 `App.tsx`，需串行或协调。
- **US3 (Phase 5)**: 依赖 Foundational（`pickFiles`、destination）；与 US4 共享 `StartSpacePanel`/`ShareSpaceDialog`，需串行。
- **US4 (Phase 6)**: 依赖 Foundational 的 i18n；与 US3 共享文件，需串行。
- **Polish (Phase 7)**: 依赖全部目标故事。

### User Story Dependencies

- US1 独立；US2/US3/US4 可在 Foundational 后启动，但共享文件必须串行。
- US2 不依赖 US1，但 `App.tsx` 修改需在 US1 的打开入口之后或合并处理。
- US3 不依赖 US1/US2；US4 不依赖 US3 的功能，但命名与上传入口在同一批 UI 文件，需协调。

### Within Each User Story

- 先写测试并确认失败原因正确 → 实现 → 目标测试全绿 → 下一故事。
- 共享文件同一时间只改一个任务：`App.tsx`、`StartSpacePanel.tsx`、`ShareSpaceDialog.tsx`、i18n 文件。

### Parallel Opportunities

- Setup T001–T004 可并行。
- Foundational T005–T008 测试可并行；T009–T014 中不同文件可并行（`ipcContract`/preload/main、useShareLibrary、destination、OptionsDialog、i18n）。
- US1 T015–T017 测试可并行；T018 可与之并行；T019–T025 串行。
- US2 T026–T027 可并行；T028 单独文件；T029–T033 串行（`App.tsx`/选项/i18n）。
- US3 T034–T036 可并行；T037–T044 中 `templateUploadBatch.ts`、`StartSpacePanel.tsx`、`ShareSpaceDialog.tsx` 串行。
- US4 T045–T046 可并行；T047–T050 串行。
- Polish T051/T052 可并行；T053/T054 依赖实现完成。

---

## Parallel Example: Foundational

```bash
# 同时写失败测试（不同文件）：
Task: "T005 dialog:pickFiles integration tests"
Task: "T006 useShareLibrary unit tests"
Task: "T007 templateDestination unit tests"
Task: "T008 AppOptions preference tests"
```

## Parallel Example: User Story 1

```bash
Task: "T015 open-template E2E tests"
Task: "T016 openTemplateState unit tests"
Task: "T017 start-space-panel open/CloudOrigin tests"
```

---

## Implementation Strategy

### MVP First (US1)

1. Setup + Foundational。
2. US1：统一打开页与个人/企业库打开。
3. **STOP and VALIDATE**：三入口、权限状态、库内打开、本机打开不回归。
4. 可交付“模板库可作为打开来源”的 MVP。

### Incremental Delivery

1. US1 → 打开页可用。
2. US2 → 保存后上传提示可用。
3. US3 → 批量上传与 lsdx 转换可用。
4. US4 → 文件菜单分享移除与命名统一。
5. Polish → 回归与文档。

### Notes

- 每个任务完成后运行描述中的验证命令；不要等最后。
- 批量上传必须逐文件串行；不要并发压商城接口。
- `.lsdx` 只复用 `importLsdx`，不得在新链复制解析。
- 保存提示只在本地文件保存后出现；本机模板库与云来源文档按契约跳过/走现有流程。
- 打开模板在新标签页进行，不替换当前页；`lastOpenTemplateSource` 持久化上次入口。
- `mall.templates` 旧云模板库保留“旧版云模板”入口，不迁移、不删除。
- 功能期只跑相关 E2E；全量 `npm run test:e2e` 只在发版前。

---

## Phase 8: Convergence

- [x] T057 Localize the new template-library flows (dialog copy, progress/status summary, batch notices and access messages) in `app/src/renderer/src/dialogs/CloudUploadPromptDialog.tsx`, `OpenTemplateDialog.tsx`, `TemplateUploadProgressDialog.tsx`, `app/src/renderer/src/pages/start/StartSpacePanel.tsx`, `app/src/renderer/src/dialogs/ShareSpaceDialog.tsx`, and `app/src/shared/i18n/*` per FR-002/US1/US2/US3 (partial)
- [x] T058 Add an integration test covering `runTemplateLibraryUpload` + `dialog:pickFiles` + `share.content.page/create/update` ordering and same-folder duplicate scope in `app/tests/integration/main/template-batch-upload.test.ts` per plan batch-upload decision / T035 (missing)
- [x] T059 Make the running-state close/cancel semantics of `TemplateUploadProgressDialog` explicit (disable close or treat close as cancel) and update its callers in `app/src/renderer/src/pages/start/StartSpacePanel.tsx` / `app/src/renderer/src/dialogs/ShareSpaceDialog.tsx` per FR-015/US3 (partial)
- [x] T060 Add E2E coverage for the “旧版云模板” `mall.templates` entry and `ShareSpaceDialog` batch template upload in `app/tests/e2e/open-template.spec.ts` / `app/tests/e2e/template-batch-upload.spec.ts` per FR-032/T040/T050 (missing)

---

## Phase 9: Convergence

- [x] T061 Add E2E/unit coverage for the successful and failed `CloudUploadPromptDialog` upload paths, including retry and the OptionsDialog “re-enable prompt” flow, in `app/tests/e2e/open-template.spec.ts` / `app/tests/unit/renderer/template-library.test.ts` per FR-021/FR-023/FR-027 (partial)
- [x] T062 Add E2E coverage for enterprise library opening and the legacy `mall.templates` read-only mode hiding “上传当前模板”, in `app/tests/e2e/open-template.spec.ts` per FR-003/FR-032 (partial)
- [x] T063 Reconcile the `ShareSpaceDialog` batch template upload: either expose a user-facing entry and add E2E, or remove the dead batch UI (the component currently has no `setModal('shareSpace')` entry), in `app/src/renderer/src/dialogs/ShareSpaceDialog.tsx` / `app/src/renderer/src/App.tsx` per T040/T060 (partial)
