import type { ModalKind } from '../shell/modalTypes'

/**
 * “标签格式设置”：打开同一套格式设置对话框，但确认后修改**当前标签**的几何，
 * 不新建文档（新建标签走工具栏「新建标签模版」/启动页）。
 */
export const LABEL_FORMAT_SETTINGS_MODAL: ModalKind = 'labelFormat'
