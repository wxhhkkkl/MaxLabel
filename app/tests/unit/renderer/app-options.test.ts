import { afterEach, describe, expect, it } from 'vitest'
import { DEFAULTS, FIXED_MALL_ORIGIN, FIXED_SERVER_URL, MALL_PURCHASE_PATH, loadOptions, normalizeAppOptions, saveOptions } from '@/dialogs/OptionsDialog'
import { installMemoryStorage } from '../../helpers/storage'

let restore: (() => void) | null = null
afterEach(() => { restore?.(); restore = null })

describe('AppOptions normalisation and persistence', () => {
  it('returns defaults for missing values', () => {
    expect(normalizeAppOptions(undefined)).toEqual(DEFAULTS)
    expect(DEFAULTS.defaultPrintMode).toBe('command')
    expect(DEFAULTS.updateCheckOnStartup).toBe(true)
    expect(normalizeAppOptions({}).updateCheckOnStartup).toBe(true)
    expect(normalizeAppOptions({ updateCheckOnStartup: false }).updateCheckOnStartup).toBe(false)
    // 显示标签外内容：新默认勾选；已安装用户显式保存的 false 保持不变。
    expect(DEFAULTS.showOutsideLabel).toBe(true)
    expect(normalizeAppOptions({}).showOutsideLabel).toBe(true)
    expect(normalizeAppOptions({ showOutsideLabel: false }).showOutsideLabel).toBe(false)
    expect(normalizeAppOptions({ showOutsideLabel: true }).showOutsideLabel).toBe(true)
    // 双击空白画布打开标签格式设置：新默认开启，旧配置没有字段时也保持开启，只有显式 false 才关闭。
    expect(DEFAULTS.dblClickBlankOpensLabelFormat).toBe(true)
    expect(normalizeAppOptions({}).dblClickBlankOpensLabelFormat).toBe(true)
    expect(normalizeAppOptions({ dblClickBlankOpensLabelFormat: false }).dblClickBlankOpensLabelFormat).toBe(false)
    // 小字清晰打印（GDI）：默认关闭，只有显式 true 才开启。
    expect(DEFAULTS.gdiText).toBe(false)
    expect(normalizeAppOptions({}).gdiText).toBe(false)
    expect(normalizeAppOptions({ gdiText: true }).gdiText).toBe(true)
    expect(normalizeAppOptions({ gdiText: 'yes' }).gdiText).toBe(false)
    // 原生GDI打印：新默认勾选；已安装用户显式保存的 false 保持不变。
    expect(DEFAULTS.nativeGdiPrint).toBe(true)
    expect(normalizeAppOptions({}).nativeGdiPrint).toBe(true)
    expect(normalizeAppOptions({ nativeGdiPrint: false }).nativeGdiPrint).toBe(false)
    expect(normalizeAppOptions({ nativeGdiPrint: true }).nativeGdiPrint).toBe(true)
    // 打开模板上次入口：缺失/非法值回落默认。
    expect(DEFAULTS.lastOpenTemplateSource).toBe('local')
    expect(normalizeAppOptions({ lastOpenTemplateSource: 'enterprise' }).lastOpenTemplateSource).toBe('enterprise')
    expect(normalizeAppOptions({ lastOpenTemplateSource: 'bogus' }).lastOpenTemplateSource).toBe('local')
    // 「超出标签范围」提醒默认开启；勾选「以后不再提醒」后存为 true。
    expect(DEFAULTS.skipOutOfBoundsWarning).toBe(false)
    expect(normalizeAppOptions({}).skipOutOfBoundsWarning).toBe(false)
    expect(normalizeAppOptions({ skipOutOfBoundsWarning: true }).skipOutOfBoundsWarning).toBe(true)
    expect(normalizeAppOptions({ skipOutOfBoundsWarning: 'yes' }).skipOutOfBoundsWarning).toBe(false)
    // 「不打印输出」默认生效：新装不输出非打印对象，只有显式勾选「输出非打印对象」才覆盖。
    expect(DEFAULTS.printNonPrintable).toBe(false)
    expect(normalizeAppOptions({}).printNonPrintable).toBe(false)
    expect(normalizeAppOptions({ printNonPrintable: true }).printNonPrintable).toBe(true)
  })

  it('turns the legacy checked 输出非打印对象 setting off once', () => {
    const installed = installMemoryStorage({
      'maxlabel.options': JSON.stringify({ ...DEFAULTS, printNonPrintable: true })
    })
    restore = installed.restore

    // 旧版本默认勾选：升级后一次性改成不勾选，预览/打印才会跳过「不打印输出」对象。
    expect(loadOptions().printNonPrintable).toBe(false)
    // 迁移之后用户重新勾选仍会保留，不再被强制改回。
    saveOptions({ ...loadOptions(), printNonPrintable: true })
    expect(loadOptions().printNonPrintable).toBe(true)
  })

  it('keeps valid enums, booleans and colours', () => {
    const options = normalizeAppOptions({
      language: 'en-US',
      unit: 'inch',
      printNonPrintable: false,
      deselectNonPrintable: true,
      allowScript: true,
      workspaceBg: '#ABCDEF',
      serverUrl: ' https://cloud.example.com ',
      labelShape: 'ellipse',
      defaultPrintMode: 'command',
      defaultCommandSet: 'zpl',
      defaultDpi: 300,
      useMultipleDatabaseConnections: true,
      startWithWizard: true,
      showRulers: false,
      showGrid: true,
      autoRotateOutput: true,
      autoOpenObjectProps: true,
      tableKeepSizeOnResize: true
    })
    expect(options).toMatchObject({
      language: 'en-US',
      unit: 'inch',
      printNonPrintable: false,
      deselectNonPrintable: true,
      allowScript: true,
      workspaceBg: '#ABCDEF',
      serverUrl: FIXED_SERVER_URL,
      labelShape: 'ellipse',
      defaultPrintMode: 'command',
      defaultCommandSet: 'zpl',
      defaultDpi: 300,
      useMultipleDatabaseConnections: false,
      startWithWizard: true,
      showRulers: false,
      showGrid: true,
      autoRotateOutput: true,
      autoOpenObjectProps: true,
      tableKeepSizeOnResize: true
    })
  })

  it('accepts only same-site purchase paths', () => {
    expect(normalizeAppOptions({ mallPurchasePath: '/mall/purchase?plan=1' }).mallPurchasePath)
      .toBe('/mall/purchase?plan=1')
    expect(normalizeAppOptions({ mallPurchasePath: 'https://evil.test/purchase' }).mallPurchasePath)
      .toBe(MALL_PURCHASE_PATH)
    expect(normalizeAppOptions({ mallPurchasePath: 'javascript:alert(1)' }).mallPurchasePath)
      .toBe(MALL_PURCHASE_PATH)
    // 旧默认值是商城首页；个人购买/续费应落到会员购买页。
    expect(MALL_PURCHASE_PATH).toBe('/membership')
    expect(normalizeAppOptions({ mallPurchasePath: '/mall' }).mallPurchasePath)
      .toBe('/membership')
  })

  it('clamps numeric ranges and rejects invalid enum/colour values', () => {
    const options = normalizeAppOptions({
      language: 'fr-FR',
      unit: 'cm',
      workspaceBg: 'red',
      defaultLabelW: 0,
      defaultLabelH: 99999,
      labelRows: 0.9,
      labelCols: 250,
      rowGapMm: -5,
      colGapMm: 5000,
      labelShape: 'disc',
      defaultPrintMode: 'other',
      defaultCommandSet: 'other',
      defaultDpi: 600
    })
    expect(options.language).toBe('zh-CN')
    expect(options.unit).toBe('mm')
    expect(options.workspaceBg).toBe(DEFAULTS.workspaceBg)
    expect(options.defaultLabelW).toBe(1)
    expect(options.defaultLabelH).toBe(10000)
    expect(options.labelRows).toBe(1)
    expect(options.labelCols).toBe(100)
    expect(options.rowGapMm).toBe(0)
    expect(options.colGapMm).toBe(1000)
    expect(options.labelShape).toBe('rect')
    expect(options.defaultPrintMode).toBe('command')
    expect(options.defaultCommandSet).toBe('tspl')
    expect(options.defaultDpi).toBe(600)
  })

  it('normalises toolbar groups and layout', () => {
    const options = normalizeAppOptions({
      toolbarGroups: { file: false, unknown: false },
      toolbarLayout: { order: ['help'], hidden: ['save'], keys: { print: 'Ctrl+Shift+P' } }
    })
    expect(options.toolbarGroups.file).toBe(false)
    expect(options.toolbarGroups.edit).toBe(true)
    expect(options.toolbarLayout.order[0]).toBe('help')
    expect(options.toolbarLayout.hidden).toEqual(['save'])
    expect(options.toolbarLayout.keys).toEqual({ print: 'Ctrl+Shift+P' })
  })

  it('round-trips through localStorage and mirrors the server URL', () => {
    const installed = installMemoryStorage()
    restore = installed.restore
    saveOptions({ ...DEFAULTS, language: 'en-US', unit: 'inch', serverUrl: 'https://cloud.example.com', mallBaseUrl: 'https://custom.example.com' })

    expect(JSON.parse(installed.storage.map.get('maxlabel.options')!).language).toBe('en-US')
    expect(installed.storage.map.get('maxlabel_server_url')).toBe(FIXED_SERVER_URL)

    const loaded = loadOptions()
    expect(loaded.language).toBe('en-US')
    expect(loaded.unit).toBe('inch')
    expect(loaded.serverUrl).toBe(FIXED_SERVER_URL)
    expect(loaded.mallBaseUrl).toBe(FIXED_MALL_ORIGIN)
  })

  it('falls back to defaults for corrupt stored JSON', () => {
    const installed = installMemoryStorage({ 'maxlabel.options': '{not json' })
    restore = installed.restore
    expect(loadOptions()).toEqual(DEFAULTS)
  })
})
