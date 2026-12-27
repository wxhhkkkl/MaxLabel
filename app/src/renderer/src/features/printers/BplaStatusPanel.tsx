import { useState } from 'react'
import type { PrinterConfig } from '../../../../shared/domain/printer'
import type { BplaStatus } from '../../../../shared/print/bplaStatus'
import {
  bplaDateTime,
  bplaDefaultModule,
  bplaGrayMode,
  bplaHorizontalAdjust,
  bplaSensorPositionMode,
  bplaWatermark
} from '../../../../shared/print/bplaCommands'
import { useI18n } from '../i18n/useI18n'
import { usePromptDialog } from '../../dialogs/PromptDialog'
import { bplaControl, bplaMaintenance, bplaSendMaintenance, readBplaStatus, type BplaControlAction, type BplaMaintenanceAction, type BplaStatusReading } from './printerStatus'

interface Props {
  printer: PrinterConfig
}

const STATUS_FIELDS: Array<[keyof BplaStatus, string]> = [
  ['interpreterBusy', 'printer.bpla.interpreterBusy'],
  ['paperOut', 'printer.bpla.paperOut'],
  ['ribbonOut', 'printer.bpla.ribbonOut'],
  ['testSamplePrinted', 'printer.bpla.testSamplePrinted'],
  ['printerBusy', 'printer.bpla.printerBusy'],
  ['paused', 'printer.bpla.paused'],
  ['labelMissing', 'printer.bpla.labelMissing'],
  ['commError', 'printer.bpla.commError'],
  ['initFlag', 'printer.bpla.initFlag'],
  ['headOverheat', 'printer.bpla.headOverheat'],
  ['headUp', 'printer.bpla.headUp'],
  ['cutterTimeout', 'printer.bpla.cutterTimeout'],
  ['lostLabel', 'printer.bpla.lostLabel'],
  ['headDamaged', 'printer.bpla.headDamaged']
]

const FAILURE_KEY: Record<string, string> = {
  unsupported: 'printer.bpla.statusUnsupported',
  timeout: 'printer.bpla.statusTimeout',
  invalid: 'printer.bpla.statusInvalid',
  error: 'printer.bpla.statusError'
}

export default function BplaStatusPanel({ printer }: Props) {
  const { t } = useI18n()
  const { prompt: ask, dialog: promptDialog } = usePromptDialog()
  const [reading, setReading] = useState<BplaStatusReading | null>(null)
  const [loading, setLoading] = useState(false)
  const [controlMessage, setControlMessage] = useState('')
  const [maintenanceText, setMaintenanceText] = useState('')

  const read = async () => {
    if (loading) return
    setLoading(true)
    setControlMessage('')
    try {
      setReading(await readBplaStatus(printer))
    } catch (error) {
      setReading({ ok: false, reason: 'error', message: error instanceof Error ? error.message : String(error) })
    } finally {
      setLoading(false)
    }
  }

  const control = async (action: BplaControlAction) => {
    if (action === 'reset' && !window.confirm(t('printer.bpla.resetConfirm'))) return
    setControlMessage(t('printer.bpla.sending'))
    try {
      const result = await bplaControl(printer, action)
      setControlMessage(result.ok
        ? t('printer.bpla.controlOk')
        : t('printer.bpla.controlFailed', { message: result.message ?? result.reason ?? '' }))
    } catch (error) {
      setControlMessage(t('printer.bpla.controlFailed', { message: error instanceof Error ? error.message : String(error) }))
    }
  }

  const maintenance = async (action: BplaMaintenanceAction) => {
    setMaintenanceText(t('printer.bpla.sending'))
    try {
      const result = await bplaMaintenance(printer, action)
      setMaintenanceText(result.ok
        ? (result.text || t('printer.bpla.controlOk'))
        : t('printer.bpla.controlFailed', { message: result.message ?? result.reason ?? '' }))
    } catch (error) {
      setMaintenanceText(t('printer.bpla.controlFailed', { message: error instanceof Error ? error.message : String(error) }))
    }
  }

  const sendAdvanced = async (text: string) => {
    setMaintenanceText(t('printer.bpla.sending'))
    try {
      const result = await bplaSendMaintenance(printer, text)
      setMaintenanceText(result.ok
        ? t('printer.bpla.controlOk')
        : t('printer.bpla.controlFailed', { message: result.message ?? result.reason ?? '' }))
    } catch (error) {
      setMaintenanceText(t('printer.bpla.controlFailed', { message: error instanceof Error ? error.message : String(error) }))
    }
  }

  const setWatermark = async () => {
    const name = await ask({ title: t('printer.bpla.advanced.watermarkPrompt') })
    if (!name) return
    try {
      void sendAdvanced(bplaWatermark(name.trim()))
    } catch (error) {
      setMaintenanceText(t('printer.bpla.controlFailed', { message: error instanceof Error ? error.message : String(error) }))
    }
  }

  const setHorizontalOffset = async () => {
    const input = await ask({ title: t('printer.bpla.advanced.horizontalPrompt') })
    if (input === null) return
    const value = Number(input)
    if (!Number.isInteger(value) || Math.abs(value) > 9999) {
      setMaintenanceText(t('printer.bpla.advanced.invalidNumber'))
      return
    }
    void sendAdvanced(bplaHorizontalAdjust(value))
  }

  const status = reading?.status
  const visibleFields = status
    ? STATUS_FIELDS.filter(([key]) => typeof status[key] === 'boolean')
    : []

  return (
    <div data-testid="printer-bpla-status" style={{ marginTop: 14, border: '1px solid #D8D6CF', borderRadius: 8, padding: '10px 12px', background: '#FAFAF8' }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
        <div style={{ fontWeight: 600, fontSize: 13 }}>{t('printer.bpla.title')}</div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button type="button" data-testid="bpla-status-read" disabled={loading} onClick={() => void read()} style={{ padding: '5px 14px', borderRadius: 6, border: '1px solid #C8C6BF', background: '#fff', cursor: loading ? 'wait' : 'pointer', fontSize: 12, color: loading ? '#9CA3AF' : '#2E6E93' }}>
            {loading ? t('printer.bpla.reading') : t('printer.bpla.read')}
          </button>
          <button type="button" data-testid="bpla-status-pause" onClick={() => void control('pause')} style={{ padding: '5px 14px', borderRadius: 6, border: '1px solid #C8C6BF', background: '#fff', cursor: 'pointer', fontSize: 12, color: '#2E6E93' }}>
            {t('printer.bpla.pause')}
          </button>
          <button type="button" data-testid="bpla-status-stop" onClick={() => void control('stop')} style={{ padding: '5px 14px', borderRadius: 6, border: '1px solid #C8C6BF', background: '#fff', cursor: 'pointer', fontSize: 12, color: '#B42318' }}>
            {t('printer.bpla.stop')}
          </button>
          <button type="button" data-testid="bpla-status-reset" onClick={() => void control('reset')} style={{ padding: '5px 14px', borderRadius: 6, border: '1px solid #C8C6BF', background: '#fff', cursor: 'pointer', fontSize: 12, color: '#B42318' }}>
            {t('printer.bpla.reset')}
          </button>
        </div>
      </div>

      {!reading && <div style={{ marginTop: 6, fontSize: 12, color: '#6B7280', lineHeight: 1.6 }}>{t('printer.bpla.hint')}</div>}

      {reading && !reading.ok && (
        <div data-testid="bpla-status-error" style={{ marginTop: 8, fontSize: 12, color: '#B42318', lineHeight: 1.6 }}>
          {t(FAILURE_KEY[reading.reason ?? 'error'] ?? 'printer.bpla.statusError', { message: reading.message ?? '' })}
        </div>
      )}

      {reading?.ok && status && (
        <div style={{ marginTop: 8, display: 'grid', gridTemplateColumns: 'auto 1fr', gap: '6px 14px', fontSize: 13, alignItems: 'baseline' }}>
          {visibleFields.map(([key, label]) => (
            <span key={key} data-testid={`bpla-status-${key}`} style={{ display: 'contents' }}>
              <span style={{ color: '#4B5563' }}>{t(label)}</span>
              <span style={{ color: status[key] ? '#B42318' : '#2F6B3D' }}>
                {status[key] ? t('printer.bpla.yes') : t('printer.bpla.no')}
              </span>
            </span>
          ))}
          {reading.batchCount !== undefined && (
            <>
              <span style={{ color: '#4B5563' }}>{t('printer.bpla.batchCount')}</span>
              <span data-testid="bpla-status-batch">{reading.batchCount}</span>
            </>
          )}
        </div>
      )}

      <div style={{ marginTop: 10, display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        {([
          ['version', 'printer.bpla.maintenance.version'],
          ['sensors', 'printer.bpla.maintenance.sensors'],
          ['memory', 'printer.bpla.maintenance.memory'],
          ['flash-model', 'printer.bpla.maintenance.flashModel'],
          ['self-test', 'printer.bpla.maintenance.selfTest'],
          ['head-test', 'printer.bpla.maintenance.headTest'],
          ['ram-test', 'printer.bpla.maintenance.ramTest'],
          ['flash-test', 'printer.bpla.maintenance.flashTest'],
          ['cutter-test', 'printer.bpla.maintenance.cutterTest']
        ] as Array<[BplaMaintenanceAction, string]>).map(([action, label]) => (
          <button key={action} type="button" data-testid={`bpla-maintenance-${action}`} onClick={() => void maintenance(action)} style={{ padding: '4px 10px', borderRadius: 6, border: '1px solid #D5D4CD', background: '#fff', cursor: 'pointer', fontSize: 12, color: '#2E6E93' }}>
            {t(label)}
          </button>
        ))}
      </div>

      <div style={{ marginTop: 8, display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        {([
          ['bpla-advanced-gray-on', 'printer.bpla.advanced.grayOn', () => void sendAdvanced(bplaGrayMode(true))],
          ['bpla-advanced-gray-off', 'printer.bpla.advanced.grayOff', () => void sendAdvanced(bplaGrayMode(false))],
          ['bpla-advanced-watermark', 'printer.bpla.advanced.watermark', () => void setWatermark()],
          ['bpla-advanced-datetime', 'printer.bpla.advanced.datetime', () => void sendAdvanced(bplaDateTime(new Date()))],
          ['bpla-advanced-horizontal', 'printer.bpla.advanced.horizontal', () => void setHorizontalOffset()],
          ['bpla-advanced-sensor-front', 'printer.bpla.advanced.sensorFront', () => void sendAdvanced(bplaSensorPositionMode('front'))],
          ['bpla-advanced-sensor-back', 'printer.bpla.advanced.sensorBack', () => void sendAdvanced(bplaSensorPositionMode('back'))],
          ['bpla-advanced-default-ram', 'printer.bpla.advanced.defaultRam', () => void sendAdvanced(bplaDefaultModule('A'))],
          ['bpla-advanced-default-flash', 'printer.bpla.advanced.defaultFlash', () => void sendAdvanced(bplaDefaultModule('B'))]
        ] as Array<[string, string, () => void]>).map(([testId, label, action]) => (
          <button key={testId} type="button" data-testid={testId} onClick={action} style={{ padding: '4px 10px', borderRadius: 6, border: '1px solid #D5D4CD', background: '#fff', cursor: 'pointer', fontSize: 12, color: '#2E6E93' }}>
            {t(label)}
          </button>
        ))}
      </div>

      {maintenanceText && (
        <pre data-testid="bpla-maintenance-output" style={{ marginTop: 8, padding: 8, borderRadius: 6, background: '#fff', border: '1px solid #E5E3DC', fontSize: 12, whiteSpace: 'pre-wrap', maxHeight: 180, overflow: 'auto' }}>{maintenanceText}</pre>
      )}

      {controlMessage && (
        <div data-testid="bpla-status-control-message" style={{ marginTop: 8, fontSize: 12, color: '#2E6E93' }}>{controlMessage}</div>
      )}

      {promptDialog}
    </div>
  )
}
