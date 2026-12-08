import { describe, expect, it } from 'vitest'
import {
  BplaCommandError,
  bplaAutoCalibrate,
  bplaAutoStatus,
  bplaBackSpeed,
  bplaBatchCountQuery,
  bplaBitMode,
  bplaBarcodeRecord,
  bplaBinaryBitmapDownload,
  bplaBoxRecord,
  bplaBuzzer,
  bplaDateTime,
  bplaDefaultModule,
  bplaDisableRealtime,
  bplaEnableRealtime,
  bplaFlashModelQuery,
  bplaGrayMode,
  bplaHorizontalAdjust,
  bplaImageDownload,
  bplaJapaneseAddressing,
  bplaRealtimeClock,
  bplaSensorPositionMode,
  bplaSystemBuffer,
  bplaVerticalAdjust,
  bplaWatermark,
  bplaBufferWidthSet,
  bplaResetMemoryConfig,
  bplaCompressModule,
  bplaCalibrationGraph,
  bplaCircleRecord,
  bplaDoubleBuffer,
  bplaDownloadDotsFont,
  bplaEllipseRecord,
  bplaErrorReprint,
  bplaFeedBack,
  bplaLcdCount,
  bplaLcdLanguage,
  bplaLineRecord,
  bplaManualCalibrate,
  bplaPolygonRecord,
  bplaPositionAdjust,
  bplaPrintHeadTest,
  bplaRs232Test,
  bplaSingleBuffer,
  bplaSmoothScaling,
  bplaVectorTextRecord,
  bplaBufferWidth,
  bplaCalibrationMaxLength,
  bplaCharSpacing,
  bplaClearAllModules,
  bplaClearModule,
  bplaClearRegion,
  bplaColumnOffset,
  bplaCommentLine,
  bplaConsecutive,
  bplaConsecutiveCopies,
  bplaConsecutivePosition,
  bplaCopies,
  bplaDarkness,
  bplaDeleteFile,
  bplaEndNoFeed,
  bplaEndNoPrint,
  bplaEndPrint,
  bplaEnglishFont,
  bplaEnglishOffset,
  bplaEnterFormat,
  bplaFeedEvery,
  bplaFeedEveryShort,
  bplaFeedLabel,
  bplaFeedOffset,
  bplaFeedSpeed,
  bplaFieldReplace,
  bplaFieldTerminator,
  bplaForwardSpeed,
  bplaGlobalRegisterCall,
  bplaGlobalRegisterStore,
  bplaHorizontalCopy,
  bplaImageRecord,
  bplaInitFlag,
  bplaMemoryConfig,
  bplaMaxLabelLength,
  bplaMemoryFileList,
  bplaMemoryQuery,
  bplaMirrorFields,
  bplaMirrorLabel,
  bplaOrientation,
  bplaPaperLength,
  bplaPause,
  bplaPrintCopies,
  bplaPrintOffset,
  bplaPrintPaused,
  bplaPrintStored,
  bplaRecallFormat,
  bplaReflectiveSensor,
  bplaRotateLabel,
  bplaRowOffset,
  bplaSlashedZero,
  bplaSoftDip,
  bplaSoftReset,
  bplaSpeed,
  bplaStatusQueryA,
  bplaStatusQueryF,
  bplaStatusQueryG,
  bplaStatusQueryH,
  bplaStop,
  bplaStopPosition,
  bplaStoreFormat,
  bplaTextRecord,
  bplaTransmissiveSensor,
  bplaUnit,
  bplaUnitInFormat,
  bplaVersionQuery,
  bplaCutterTest,
  bplaRamTest,
  bplaFlashTest,
  bplaSelfTest,
  bplaSensorValuesQuery,
  bplaImagePayload
} from '@shared/print/bplaCommands'

const SOH = '\x01'
const STX = '\x02'

describe('BPLA real-time commands', () => {
  it('builds single-byte real-time commands without CR', () => {
    expect(bplaSoftReset()).toBe(`${SOH}#`)
    expect(bplaStatusQueryA()).toBe(`${SOH}A`)
    expect(bplaStatusQueryF()).toBe(`${SOH}F`)
    expect(bplaStatusQueryG()).toBe(`${SOH}G`)
    expect(bplaStatusQueryH()).toBe(`${SOH}H`)
    expect(bplaPause()).toBe(`${SOH}B`)
    expect(bplaStop()).toBe(`${SOH}C`)
  })
})

describe('BPLA system commands', () => {
  it('builds parameterised system commands with manual padding', () => {
    expect(bplaInitFlag(1)).toBe(`${STX}#C1`)
    expect(bplaPaperLength(400)).toBe(`${STX}c0400`)
    expect(bplaPrintCopies(50)).toBe(`${STX}E0050`)
    expect(bplaFeedLabel()).toBe(`${STX}F`)
    expect(bplaPrintStored()).toBe(`${STX}G`)
    expect(bplaHorizontalCopy(2, 40)).toBe(`${STX}h20040`)
    expect(bplaEnterFormat()).toBe(`${STX}L\r`)
    expect(bplaMirrorLabel()).toBe(`${STX}l`)
    expect(bplaPrintPaused()).toBe(`${STX}p`)
    expect(bplaClearAllModules()).toBe(`${STX}Q`)
    expect(bplaClearModule('A')).toBe(`${STX}qA`)
    expect(bplaTransmissiveSensor()).toBe(`${STX}e`)
    expect(bplaStopPosition(10)).toBe(`${STX}f010`)
  })

  it('sets units and speeds', () => {
    expect(bplaUnit('metric')).toBe(`${STX}m`)
    expect(bplaUnit('dot')).toBe(`${STX}N`)
    expect(bplaUnit('imperial')).toBe(`${STX}n`)
    expect(bplaFeedEvery(4)).toBe(':0004\r')
    expect(bplaFeedEveryShort(4)).toBe('c04\r')
  })

  it('sets buffer width and version query', () => {
    expect(bplaBufferWidth(400)).toBe(`${STX}Kw0400\r`)
    expect(bplaVersionQuery()).toBe(`${STX}v`)
    expect(bplaMemoryQuery()).toBe(`${STX}KQ`)
  })

  it('rejects out-of-range numbers with BplaCommandError', () => {
    expect(() => bplaPaperLength(10000)).toThrow(BplaCommandError)
    expect(() => bplaPrintCopies(0)).toThrow(BplaCommandError)
    expect(() => bplaInitFlag(2 as 0 | 1)).toThrow(BplaCommandError)
    expect(() => bplaBufferWidth(-1)).toThrow(BplaCommandError)
  })
})

describe('BPLA extension commands', () => {
  it('builds signed offsets and memory configuration', () => {
    expect(bplaPrintOffset(10)).toBe(`${STX}K+10`)
    expect(bplaPrintOffset(-10)).toBe(`${STX}K-10`)
    expect(bplaFeedOffset(-5)).toBe(`${STX}Kf-05`)
    expect(bplaCalibrationMaxLength(300)).toBe(`${STX}Km0300`)
    expect(bplaMemoryConfig({ systemKb: 32, widthDots: 400 })).toBe(`${STX}KMS0032:W0400\r`)
  })

  it('builds soft DIP commands for volatile and EEPROM modes', () => {
    expect(bplaSoftDip(2, 0x30, 0x20)).toBe(`${STX}j23020\r`)
    expect(bplaSoftDip(2, 0x30, 0x20, true)).toBe(`${STX}KD23020\r`)
    expect(() => bplaSoftDip(5, 0, 0)).toThrow(BplaCommandError)
  })
})

describe('BPLA label-format commands', () => {
  it('builds copies, offsets, density, speed, spacing', () => {
    expect(bplaCopies(2)).toBe('Q0002\r')
    expect(bplaColumnOffset(12)).toBe('C0012\r')
    expect(bplaRowOffset(34)).toBe('R0034\r')
    expect(bplaDarkness(20)).toBe('H20\r')
    expect(bplaSpeed('A')).toBe('PA\r')
    expect(bplaBackSpeed('T')).toBe('pT\r')
    expect(bplaForwardSpeed('C')).toBe('SC\r')
    expect(bplaCharSpacing(1)).toBe('g+01\r')
    expect(bplaCharSpacing(-1)).toBe('g-01\r')
  })

  it('builds mode switches and terminator', () => {
    expect(bplaBitMode(2)).toBe('A2\r')
    expect(bplaMirrorFields()).toBe('M\r')
    expect(bplaUnitInFormat('dot')).toBe('N\r')
    expect(bplaSlashedZero()).toBe('z\r')
    expect(bplaOrientation(true)).toBe('t1\r')
    expect(bplaFieldTerminator(0x0d)).toBe('T0D\r')
    expect(() => bplaBitMode(5 as 1 | 2 | 3 | 4)).toThrow(BplaCommandError)
  })

  it('builds end commands', () => {
    expect(bplaEndPrint()).toBe('E\r')
    expect(bplaEndNoFeed()).toBe('e\r')
    expect(bplaEndNoPrint()).toBe('X\r')
  })

  it('builds global registers, consecutive fields and format storage', () => {
    expect(bplaGlobalRegisterStore('A')).toBe('GA\r')
    expect(bplaGlobalRegisterCall('A')).toBe(`${STX}SA\r`)
    expect(bplaConsecutive('+', 99)).toBe('+99\r')
    expect(bplaConsecutive('-', 3)).toBe('-03\r')
    expect(bplaConsecutive('>', 1)).toBe('>01\r')
    expect(bplaConsecutive('<', 1)).toBe('<01\r')
    expect(bplaConsecutivePosition(0, 6)).toBe('&0006\r')
    expect(bplaConsecutiveCopies(1)).toBe('^01\r')
    expect(bplaStoreFormat('A', 'LABEL001')).toBe('sALABEL001\r')
    expect(bplaRecallFormat('LABEL001')).toBe('rLABEL001\r')
    expect(() => bplaStoreFormat('A', '123456789')).toThrow(BplaCommandError)
  })

  it('builds English font, offset, clear-region and field replacement', () => {
    expect(bplaEnglishFont('9B13')).toBe('#A9B13\r')
    expect(bplaEnglishOffset(10)).toBe('#B+010\r')
    expect(bplaClearRegion(100, 200, 300, 100)).toBe('#Q0100020003000100\r')
    expect(bplaFieldReplace(1, 'bar_a')).toBe(`${STX}U01bar_a\r`)
    expect(bplaCommentLine('note')).toBe('*note\r')
  })
})

describe('BPLA records', () => {
  it('builds internal dot-font text records with the 15-byte header', () => {
    expect(bplaTextRecord({ rotation: 1, font: '2', xScale: 1, yScale: 1, row: 5, col: 5, data: 'HOME' }))
      .toBe('121100000050005HOME\r')
  })

  it('builds smooth/download font records with b=9 and a font selector', () => {
    expect(bplaTextRecord({ rotation: 1, font: 'P12', xScale: 2, yScale: 2, row: 10, col: 20, data: 'ABC' }))
      .toBe('1922P1200100020ABC\r')
  })

  it('builds barcode records with HRI case', () => {
    expect(bplaBarcodeRecord({ rotation: 1, code: 'A', wide: '2', narrow: '1', height: 100, row: 20, col: 30, data: 'ABC123' }))
      .toBe('1A2110000200030ABC123\r')
    expect(bplaBarcodeRecord({ rotation: 1, code: 'a', wide: '2', narrow: '1', height: 100, row: 20, col: 30, data: 'ABC123' }))
      .toBe('1a2110000200030ABC123\r')
  })

  it('builds image records with little-endian width/height header', () => {
    const record = bplaImageRecord({ row: 0, col: 0, width: 8, height: 2, bytes: Uint8Array.from([0xff, 0x00]) })
    expect(record.text).toBe('1Y1100100000000\r')
    expect(Array.from(record.binary!)).toEqual([8, 0, 2, 0, 0xff, 0x00])
  })

  it('rejects invalid record fields', () => {
    expect(() => bplaTextRecord({ rotation: 5 as 1, font: '0', xScale: 1, yScale: 1, row: 0, col: 0, data: 'A' })).toThrow(BplaCommandError)
    expect(() => bplaTextRecord({ rotation: 1, font: '0', xScale: 9 as 1, yScale: 1, row: 0, col: 0, data: 'A' })).toThrow(BplaCommandError)
    expect(() => bplaTextRecord({ rotation: 1, font: '0', xScale: 1, yScale: 1, row: 0, col: 0, data: 'A\rB' })).toThrow(BplaCommandError)
    expect(() => bplaBarcodeRecord({ rotation: 1, code: 'A', wide: '2', narrow: '1', height: 0, row: 0, col: 0, data: 'A' })).toThrow(BplaCommandError)
    expect(() => bplaImageRecord({ row: 0, col: 0, width: 7, height: 2, bytes: new Uint8Array(1) })).toThrow(BplaCommandError)
  })
})

describe('BPLA full manual command coverage', () => {
  it('builds remaining system and calibration commands', () => {
    expect(bplaPositionAdjust()).toBe(`${STX}%`)
    expect(bplaFeedBack(10, 500)).toBe(`${STX}&00100500`)
    expect(bplaSmoothScaling(true)).toBe(`${STX}:0`)
    expect(bplaLcdCount(true)).toBe(`${STX}A1`)
    expect(bplaAutoStatus()).toBe(`${STX}a`)
    expect(bplaDoubleBuffer()).toBe(`${STX}d`)
    expect(bplaSingleBuffer()).toBe(`${STX}s`)
    expect(bplaAutoCalibrate(false)).toBe(`${STX}Jb1`)
    expect(bplaAutoCalibrate(true, true)).toBe(`${STX}JB0`)
    expect(bplaAutoCalibrate(true, false)).toBe(`${STX}Jb0`)
    expect(bplaManualCalibrate()).toBe(`${STX}JC`)
    expect(bplaLcdLanguage(true)).toBe(`${STX}JD1`)
    expect(bplaErrorReprint(true)).toBe(`${STX}JE1`)
    expect(bplaCalibrationGraph(false)).toBe(`${STX}JG0`)
    expect(bplaBuzzer(true)).toBe(`${STX}JZ1`)
    expect(bplaRs232Test()).toBe(`${STX}k`)
    expect(bplaPrintHeadTest()).toBe(`${STX}T`)
  })

  it('builds native graphic record builders', () => {
    expect(bplaLineRecord({ row: 8, col: 8, width: 623, height: 0 })).toBe('1X1100000080008L623000\r')
    expect(bplaBoxRecord({ row: 8, col: 8, width: 623, height: 464, topBottom: 2, leftRight: 2 }))
      .toBe('1X1100000080008B623464002002\r')
    expect(bplaCircleRecord({ thickness: 2, row: 100, col: 100, radius: 20 })).toBe('1X1100201000100C00100010020\r')
    expect(bplaPolygonRecord({ thickness: 1, row: 10, col: 20, points: [[30, 40], [50, 60]] }))
      .toBe('1X1100100100020P00100010030004000500060\r')
    expect(bplaEllipseRecord({ thickness: 2, row: 280, col: 160, radA: 80, radB: 40 }))
      .toBe('1X1100202800160E0080004050\r')
  })

  it('builds vector-font text records', () => {
    expect(bplaVectorTextRecord({ rotation: 1, xScale: 1, yScale: 1, fontType: 'S00', row: 10, col: 20, height: 50, width: 40, data: 'ABC' }))
      .toBe('1911S000010002000500040ABC\r')
  })
})

describe('BPLA V1.9 commands', () => {
  it('builds the new system commands', () => {
    expect(bplaGrayMode(true)).toBe(`${STX}#D1`)
    expect(bplaGrayMode(false)).toBe(`${STX}#D0`)
    expect(bplaWatermark('WM001')).toBe(`${STX}#EWM001\r`)
    expect(bplaSensorPositionMode('front')).toBe(`${STX}Js0`)
    expect(bplaSensorPositionMode('back')).toBe(`${STX}Js1`)
    expect(bplaJapaneseAddressing(1)).toBe(`${STX}JJ1`)
    expect(bplaDefaultModule('A')).toBe(`${STX}XA\r`)
    expect(bplaFlashModelQuery()).toBe(`${STX}KU`)
    expect(bplaHorizontalAdjust(1200)).toBe(`${STX}JX+1200`)
    expect(bplaVerticalAdjust(-1200)).toBe(`${STX}JY-1200`)
    expect(bplaRealtimeClock('RSTU/EF/PQ')).toBe(`${STX}TRSTU/EF/PQ\r`)
  })

  it('formats the real-time clock date with weekday and Julian day', () => {
    const date = new Date(2026, 11, 2, 9, 30)
    expect(bplaDateTime(date)).toBe(`${STX}B3120220260930336`)
  })

  it('validates V1.9 command parameters', () => {
    expect(() => bplaWatermark('123456789')).toThrow(BplaCommandError)
    expect(() => bplaSensorPositionMode('middle' as 'front')).toThrow(BplaCommandError)
    expect(() => bplaJapaneseAddressing(2 as 0 | 1)).toThrow(BplaCommandError)
    expect(() => bplaDefaultModule('C' as 'A')).toThrow(BplaCommandError)
    expect(() => bplaHorizontalAdjust(10000)).toThrow(BplaCommandError)
    expect(() => bplaDateTime(new Date('invalid'))).toThrow(BplaCommandError)
    expect(() => bplaRealtimeClock('A\rB')).toThrow(BplaCommandError)
  })

  it('uses the long graphic record forms above 999 dots', () => {
    expect(bplaLineRecord({ row: 8, col: 8, width: 1200, height: 0 })).toBe('1X1100000080008l12000000\r')
    expect(bplaBoxRecord({ row: 8, col: 8, width: 1200, height: 464, topBottom: 2, leftRight: 2 }))
      .toBe('1X1100000080008b1200046400020002\r')
  })

  it('allows 2D barcodes to use the manual c/d=00 header', () => {
    expect(bplaBarcodeRecord({ rotation: 1, code: 'v', wide: '0', narrow: '0', height: 100, row: 20, col: 30, data: 'ABC' }))
      .toBe('1v0010000200030ABC\r')
    expect(() => bplaBarcodeRecord({ rotation: 1, code: 'E', wide: 'P', narrow: '1', height: 100, row: 0, col: 0, data: 'A' }))
      .toThrow(BplaCommandError)
  })

  it('covers the remaining documented commands that had no direct test', () => {
    expect(bplaDisableRealtime()).toBe(`${SOH}D`)
    expect(bplaEnableRealtime()).toBe(`${STX}H`)
    expect(bplaBatchCountQuery()).toBe(`${SOH}E`)
    expect(bplaReflectiveSensor()).toBe(`${STX}r`)
    expect(bplaFeedSpeed('T')).toBe(`${STX}ST`)
    expect(bplaMaxLabelLength(3000)).toBe(`${STX}M3000`)
    expect(bplaRotateLabel(1)).toBe(`${STX}u1`)
    expect(bplaSelfTest()).toBe(`${STX}Z`)
    expect(bplaSensorValuesQuery()).toBe(`${STX}Y`)
    expect(bplaCutterTest()).toBe(`${STX}o`)
    expect(bplaRamTest()).toBe(`${STX}t`)
    expect(bplaFlashTest()).toBe(`${STX}w`)
    expect(Array.from(bplaImagePayload(8, 2, Uint8Array.from([0xff, 0x00])))).toEqual([8, 0, 2, 0, 0xff, 0x00])
  })
})

describe('BPLA resource commands', () => {
  it('builds dots-font download metadata and keeps glyph bytes binary', () => {
    const font = bplaDownloadDotsFont({
      module: 'A', type: 0, name: 'MYFONT', id: 5,
      width: 8, height: 8, startZone: '00', startBit: '41', count: 1,
      data: new Uint8Array(8).fill(0xaa)
    })
    expect(font.text).toBe(`${STX}bA005MYFONT\r0008000800410001`)
    expect(Array.from(font.binary)).toEqual([0xaa, 0xaa, 0xaa, 0xaa, 0xaa, 0xaa, 0xaa, 0xaa])
    expect(() => bplaDownloadDotsFont({
      module: 'A', type: 0, name: 'MYFONT', id: 5,
      width: 8, height: 8, startZone: '01', startBit: '41', count: 1,
      data: new Uint8Array(8)
    })).toThrow(BplaCommandError)
    // V1.9：类型 1/2/3 不能下载到 RAM，且区码/位码有范围限制。
    expect(() => bplaDownloadDotsFont({
      module: 'A', type: 1, name: 'MYFONT', id: 5,
      width: 16, height: 16, startZone: 'B0', startBit: 'A1', count: 1,
      data: new Uint8Array(32)
    })).toThrow(BplaCommandError)
    expect(() => bplaDownloadDotsFont({
      module: 'B', type: 1, name: 'MYFONT', id: 5,
      width: 16, height: 16, startZone: 'AF', startBit: 'A1', count: 1,
      data: new Uint8Array(32)
    })).toThrow(BplaCommandError)
    expect(() => bplaDownloadDotsFont({
      module: 'B', type: 2, name: 'GBFONT', id: 6,
      width: 16, height: 16, startZone: '01', startBit: '00', count: 1,
      data: new Uint8Array(32)
    })).toThrow(BplaCommandError)
    expect(() => bplaDownloadDotsFont({
      module: 'B', type: 3, name: 'CUSTOM', id: 7,
      width: 16, height: 16, startZone: '81', startBit: '00', count: 1,
      data: new Uint8Array(32)
    })).toThrow(BplaCommandError)

    // 类型 2/3 的 iicccc 是 6 位字符数量，不再单列起始位码。
    const gb = bplaDownloadDotsFont({
      module: 'B', type: 2, name: 'GBFONT', id: 6,
      width: 16, height: 16, startZone: '00', count: 2,
      data: new Uint8Array(64)
    })
    expect(gb.text).toBe(`${STX}bB206GBFONT\r0016001600000002`)
  })

  it('builds delete/compress/list commands', () => {
    expect(bplaDeleteFile('A', 'G', 'IMAGE1')).toBe(`${STX}xAGIMAGE1\r`)
    expect(bplaMemoryFileList('G')).toBe(`${STX}WG`)
    expect(bplaCompressModule('A')).toBe(`${STX}zA`)
    expect(bplaClearModule('A')).toBe(`${STX}qA`)
    expect(bplaClearAllModules()).toBe(`${STX}Q`)
    expect(() => bplaDeleteFile('C' as 'A', 'G', 'X')).toThrow(BplaCommandError)
    expect(() => bplaDeleteFile('A', 'Z' as 'G', 'X')).toThrow(BplaCommandError)
    expect(() => bplaCompressModule('B')).toThrow(BplaCommandError)
  })

  it('builds image/bitmap downloads and memory configuration', () => {
    const bitmap = bplaBinaryBitmapDownload(5, Uint8Array.from([8, 0, 8, 0, 0xff]))
    expect(bitmap.text).toBe(`${STX}#IAf0005\r`)
    expect(Array.from(bitmap.binary)).toEqual([8, 0, 8, 0, 0xff])
    expect(() => bplaBinaryBitmapDownload(13, Uint8Array.from([1, 0, 1, 0]))).toThrow(BplaCommandError)

    const image = bplaImageDownload('A', 'p', 'IMAGE1', Uint8Array.from([1, 2, 3]))
    expect(image.text).toBe(`${STX}IApIMAGE1\r`)
    expect(Array.from(image.binary)).toEqual([1, 2, 3])

    expect(bplaSystemBuffer(64)).toBe(`${STX}KS0064`)
    expect(bplaBufferWidthSet(320)).toBe(`${STX}KW0320`)
    expect(bplaResetMemoryConfig()).toBe(`${STX}KR`)
  })

  it('rejects field replacement whose data length differs from the original', () => {
    expect(() => bplaFieldReplace(1, 'abc', 4)).toThrow(BplaCommandError)
    expect(bplaFieldReplace(1, 'abcd', 4)).toBe(`${STX}U01abcd\r`)
  })
})
