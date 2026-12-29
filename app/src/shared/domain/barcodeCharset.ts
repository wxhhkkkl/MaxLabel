/**
 * 码制特性总表（帮助 `barcode_summary.html` 与各码制特殊选项专页）。
 *
 * 帮助原文要点（逐条落到本表）：
 * - 商品条码 EAN/UPC：EAN-13 13 位、EAN-8 8 位、UPC-A 12 位、UPC-E 7 位；
 *   无含义、定长、纯数字，最后一位是校验字符；中国商品以 690-699 开头；
 *   特殊选项「附加条码」可增加 2 位或 5 位附加码。
 * - Code 39：数字、英文字母以及 `-` `.` `/` `+` `%` `$` 空格和 `*` 共 44 个符号，
 *   `*` 仅作启始符和终止符，仅有两种单元宽度；1974 年由 Intermec 发明，对应 GB12908-2002。
 * - Code 128：ASCII 0 – ASCII 127 共 128 个字符；实际包含三个字符集（A/B/C），每组 102 个字符；
 *   特殊选项为「GS1/EAN-128」与「字符集（自动/字符集A/字符集B/字符集C/手动设置）」。
 * - Code 93：帮助明确「93码没有相关的特殊选项」。
 * - 交叉 25 码：识读率高、密度较高，同样标签大小与位数下窄条宽度更宽；
 *   25 码特殊选项「校验字符」包括 Code25、ITF25、Matrix25 和中国邮政码，MaxLabel 用模10校验。
 * - Codabar：数字 0-9 与 `$` `+` `-`，另有只能用作起始/终止符的 a、b、c、d；
 *   非连续性条码，每个字符 4 条 3 空；空白区比窄条宽 10 倍；可变长度、没有校验位。
 * - ITF 14：字符集与交叉二五码相同，连续型、定长、自带校验功能；
 *   由矩形保护框、左侧空白区、条码字符、右侧空白区组成；特殊选项为「检验字符」与「保护框」。
 * - RSS / GS1 DataBar：特殊选项为「保持 GS1 规格」「类型」「分隔符」。
 * - PDF417：每符号字符 4 条 4 空、总模块数一定为 17；每层最少三列；层高默认为 X 尺寸的三倍。
 * - QR Code：1994 年 9 月由日本 Denso 研制，正方形、3 个角落有「回」字定位图案；
 *   可放 1817 个汉字、7089 个数字、4200 个英文字母。
 * - Data Matrix：可编码全部 ASCII 及扩充 ASCII 共 256 个字元；最大 14 平方英寸、最小 0.0002 平方英寸；
 *   读取资料的 20% 即可辨读；最大储存量 2,000 bytes；只支持 ECC200。
 * - 汉信码：我国第一个制定国家标准的二维码；最多 7829 个数字、4350 个 ASCII 字符、
 *   2174 个汉字、3262 个 8 位字节。
 *
 * 本模块只做「用户可见的码制特性展示与校验」，供条码属性页显示与提示；
 * 渲染与指令输出仍由 `editor/barcode.ts` 的 `resolveBarcode` 统一解析。
 */

import { applyCharTemplate } from './datasource'

export interface BarcodeCharsetSpec {
  /** 帮助里的码制名 */
  name: string
  /** 数据字符集描述（属性页直接显示） */
  charset?: string
  /** 发明人/标准/来源 */
  origin?: string
  /** 符号的结构与组成 */
  structure?: string
  /** 存储容量 */
  capacity?: string
  /** 校验字符与纠错能力 */
  check?: string
  /** 密度与识读特性 */
  reading?: string
  /** 特殊选项（帮助原文的分组与选项名） */
  specialOptions?: string[]
  /** 帮助原文的附加说明（与其它码制的关系、标准提示等） */
  note?: string
  /** 定长数字码制的位数信息；非数字码制为 undefined */
  digits?: {
    /** 数据位数（不含校验字符） */
    dataChars: number
    /** 最终位数（含校验字符） */
    totalChars: number
  }
  /** 是否把最后一个输入字符当校验字符校验 */
  digitsOnly?: boolean
  /** 数字型码制的可变位数范围（用于 Pharmacode 等没有校验位的码制）。 */
  digitRange?: { min: number; max: number }
  /** 数据位可用字符集合；给定时用于逐字符判定 */
  allowed?: string
  /** 出现在数据里必须报错的字符（如 Code 39 的 `*`） */
  reserved?: { chars: string; message: string }
  /** 可接受的最大 ASCII 码（Code 128 为 127） */
  maxAscii?: number
}

/** `-` `.` `/` `+` `%` `$` 与空格加上数字与英文字母（`*` 单列为启止符） */
const CODE39_DATA_CHARS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ-. $/+%'

/** EAN/UPC 共用「附加条码」特殊选项（帮助 `label_object_page_barcode_ean13.html`） */
const EAN_ADDON_OPTIONS = ['附加条码：无 / 2 位附加码 / 5 位附加码']

/**
 * 共用同一组 25 码特殊选项的码制（帮助 `label_object_page_barcode.html`：
 * 「25 码的特殊选项（提示：包括Code25、ITF25、Matrix25和中国邮政码）」）。
 */
export const TWENTY_FIVE_CODE_SYMBOLOGIES = ['interleaved2of5', 'industrial2of5', 'matrix2of5', 'datalogic2of5']

const TWENTY_FIVE_OPTIONS = ['校验字符：是否在条码中添加校验字符（本组选项包括 Code25、ITF25、Matrix25 和中国邮政码）']

/** 25 码共用说明（帮助 `label_object_page_barcode_itl25.html`） */
const TWENTY_FIVE_NOTE =
  '25 码符号类型规范中并不包括校验符，但一般仍可使用校验字符来提高条码的安全性；此种条码的校验字符正确性需要用户程序自行检验。在MaxLabel 中，25 码使用模10校验字符；更多校验要求可通过脚本功能来实现。'

export const BARCODE_CHARSETS: Record<string, BarcodeCharsetSpec> = {
  // ———— 商品条码 EAN / UPC ————
  ean13: {
    name: 'EAN-13',
    charset: '数字 0-9，共 13 位（前 12 位为数据、最后 1 位为校验字符）',
    origin: '国际物品编码协会（EAN）在全球推广的商品条码标准版',
    structure: '无含义、定长、纯数字的条形码，主要用于商品标识',
    check: '最后一位是校验字符',
    note: '中国的商品以 690-699 开头，后面是厂商识别码和商品项目代码，最后一位是校验字符。',
    specialOptions: EAN_ADDON_OPTIONS,
    digits: { dataChars: 12, totalChars: 13 },
    digitsOnly: true
  },
  ean8: {
    name: 'EAN-8',
    charset: '数字 0-9，共 8 位（前 7 位为数据、最后 1 位为校验字符）',
    origin: 'EAN 码体系的缩短版',
    structure: '定长、纯数字的商品条码',
    check: '最后一位是校验字符',
    specialOptions: EAN_ADDON_OPTIONS,
    digits: { dataChars: 7, totalChars: 8 },
    digitsOnly: true
  },
  upca: {
    name: 'UPC-A',
    charset: '数字 0-9，共 12 位（前 11 位为数据、最后 1 位为校验字符）',
    origin: 'UPC 码的标准版，主要用于美国和加拿大地区',
    check: '最后一位是校验字符',
    specialOptions: EAN_ADDON_OPTIONS,
    digits: { dataChars: 11, totalChars: 12 },
    digitsOnly: true
  },
  upce: {
    name: 'UPC-E',
    charset: '数字 0-9，共 7 位（缩短版 UPC，含 1 位校验字符）',
    origin: 'UPC 码的缩短版，主要用于美国和加拿大地区',
    specialOptions: EAN_ADDON_OPTIONS,
    digits: { dataChars: 6, totalChars: 7 },
    digitsOnly: true
  },

  // ———— 一维码 ————
  code39: {
    name: 'Code 39',
    charset: '可表示数字、英文字母以及 - . / + % $ 空格，共 44 个符号；* 仅作启始符和终止符',
    origin: 'Intermec 公司于 1974 年发明，我国对应国家标准 GB12908-2002',
    structure: '仅有两种单元宽度',
    reading:
      '编码规则简单、误码率低、所能表示字符个数多，广泛应用于工业生产线、图书管理、快递物流、仓库管理等领域',
    specialOptions: [
      '启始符/终止符：是否在供人识读的字符中显示 39 码的启始符和终止符「*」',
      '校验字符：无 / 模10校验 / 模43校验 / 图书馆用校验码'
    ],
    allowed: CODE39_DATA_CHARS + 'abcdefghijklmnopqrstuvwxyz',
    reserved: { chars: '*', message: 'Code 39：「*」仅作为启始符和终止符，不能作为数据字符。' }
  },
  code128: {
    name: 'Code 128',
    charset: 'ASCII 0 – ASCII 127 共 128 个字符（数字、字母与符号）',
    origin: '1981 年引入的高密度条码',
    structure:
      '实际包含三个字符集，每个 102 个字符：字符集A 为全 ASCII 除 26 个小写字母、字符集B 为全 ASCII 除 26 个控制字符、字符集C 为双密度数字（100 个字符表示 00 到 99）',
    reading: '比 Code 39 能表现更多字符、单位长度的编码密度更高，但 Code 39 具有更好的试读性',
    specialOptions: [
      'GS1/EAN-128：勾选后自动添加字符并生成 UCC/EAN-128，可用 ^1 插入 FNC1 功能字符',
      '字符集：自动 / 字符集A / 字符集B / 字符集C / 手动设置（^A ^B ^C 表示 START A/B/C，^1–^4 表示 FNC1–FNC4）'
    ],
    note: '字符集默认设置为「自动」，应用程序自动选择最有效的字符集并可在字符集之间自动切换，以减少整个条码的尺寸。',
    maxAscii: 127
  },
  code93: {
    name: 'Code 93',
    charset: 'ASCII 0 – ASCII 127 共 128 个字符（47 个基本字符 + 4 个 shift 字符组合表示全 ASCII）',
    structure: '连续型：每个字符固定 9 个模块（3 条 3 空），起始符/终止符为 *',
    check: '内含两个校验字符（C 与 K），不需要用户设置',
    reading: '密度高于 Code 39、识读可靠性高，常用于工业与仓储标识',
    note: '93码没有相关的特殊选项。',
    specialOptions: []
  },
  codabar: {
    name: 'Codabar（库德巴码）',
    charset: '数字 0-9、字符 $、+、-，以及只能用作起始/终止符的 a、b、c、d 四个字符',
    structure: '非连续性条形码，每个字符表示为 4 条 3 空；空白区比窄条宽 10 倍',
    check: '可变长度，没有校验位',
    reading: '主要应用于物料管理、图书馆、血库血站和机场包裹发送跟踪管理',
    specialOptions: [
      '校验字符：无 / 模10校验 / 图书馆用校验码',
      '起始符：从 a – d 中选择一个作为起始符',
      '终止符：从 a – d 中选择一个作为终止符'
    ],
    reserved: {
      chars: 'abcdABCD',
      message: 'Codabar：a、b、c、d 只能用作起始符/终止符，请在「起始符」「终止符」选项里设置。'
    }
  },
  interleaved2of5: {
    name: 'Interleaved 25（交叉25 码）',
    digitsOnly: true,
    reading:
      '主要应用于商品批发、仓库、机场、生产/包装识别、工业中；条形码的识读率高，可适用于固定条码扫描器可靠扫描，在所有一维条形码中的密度较高',
    structure: '标签大小以及位数相同时窄条宽度更宽，因此即使打印机打印质量不好也可以打印，并允许从远距离读取条码',
    specialOptions: TWENTY_FIVE_OPTIONS,
    note: TWENTY_FIVE_NOTE
  },
  industrial2of5: {
    name: 'Code 25 码',
    digitsOnly: true,
    charset: '数字 0-9',
    structure: '非连续型：每个字符由 5 个条组成（2 个宽条表示信息、3 个窄条为分隔），字符之间用窄空隔开',
    check: '可变长度；规范未要求校验字符，可选用模10校验字符（正确性由用户程序检验）',
    reading: '结构比交叉 25 码松散、密度较低，常用于仓储、物流与内部物料管理',
    specialOptions: TWENTY_FIVE_OPTIONS,
    note: `与 ITF25、Matrix25 和中国邮政码共用同一组 25 码特殊选项。${TWENTY_FIVE_NOTE}`
  },
  matrix2of5: {
    name: 'Matrix 25 码',
    digitsOnly: true,
    charset: '数字 0-9',
    structure: '非连续型：每个字符由 5 个条组成（2 宽 3 窄），字符之间用窄空分隔',
    check: '可变长度；可选用模10校验字符',
    reading: '结构简单、对打印质量要求不高，常用于仓储、物流与工业标识',
    specialOptions: TWENTY_FIVE_OPTIONS,
    note: `与 Code25、ITF25 和中国邮政码共用同一组 25 码特殊选项。${TWENTY_FIVE_NOTE}`
  },
  datalogic2of5: {
    name: 'China Post 中国邮政码',
    digitsOnly: true,
    charset: '数字 0-9',
    structure: '采用 2 of 5 编码（每个字符 5 个条、2 宽 3 窄），中国邮政常用 11 位定长编码',
    check: '最后 1 位通常作为校验字符',
    reading: '用于中国邮政挂号信、包裹等内部作业标识',
    specialOptions: TWENTY_FIVE_OPTIONS,
    note: `归入 25 码特殊选项分组，与 Code25、ITF25、Matrix25 共用校验字符设置。${TWENTY_FIVE_NOTE}`
  },
  itf14: {
    name: 'ITF 14',
    charset: '条码字符集与交插二五码相同',
    structure: '连续型、定长、自带校验功能的双向条码，条与空都表示信息；由矩形保护框、左侧空白区、条码字符、右侧空白区组成',
    check: '标准中需要一个检验字符，因此建议总是选中校验字符项',
    reading:
      '主要用于商品运输包装上标识非零售的商品，比较适合直接印制（热转印或喷墨）于表面不够光滑、受力后尺寸易变形的包装材料，如瓦楞纸或纤维板上',
    specialOptions: ['检验字符：是否为 ITF14 加入一个校验字符（建议总是选中）', '保护框：粗细与空白区分别设置与 X 尺寸的比值'],
    note: '保护框用来防止打印压力直接集中在条码上并保持均匀的打印压力。'
  },
  pharmacode: {
    name: 'Pharmacode',
    charset: '数字 0-9，1 至 6 位',
    digitsOnly: true,
    digitRange: { min: 1, max: 6 },
    structure: '由粗细两种条组成的定长数字条码，只表示整数；可选单轨（1 轨）或双轨（2 轨）表示',
    reading: '制药行业包装线上的在线校验用码制',
    specialOptions: ['双轨（Two-track）：用两条轨道表示数据，在同样长度内容纳更多数值'],
    note: '帮助 `barcode_summary.html` 未单列该码制；真机「条码符号类型(码制)」下拉里存在（round-57 用 CB_GETLBTEXT 读回）。'
  },
  databaromni: {
    name: 'RSS GS1 DataBar',
    charset: '数字 0-9，共 13 或 14 位 GTIN',
    digits: { dataChars: 13, totalChars: 14 },
    digitsOnly: true,
    specialOptions: [
      '保持 GS1 规格：条码的尺寸比例保持 GS1 标准推荐的尺寸比例',
      '类型：全向式 / 截短式 / 层排式 / 全向层排式 / 限定式 / 扩展式 / 层排扩展式',
      '分隔符：分隔符尺寸与 X 尺寸的比值'
    ]
  },

  // ———— 二维码 ————
  pdf417: {
    name: 'PDF417（便携数据文件码）',
    origin: 'PDF 取英文 Portable Data File 三个单词的首字母，意为「便携数据文件」',
    structure:
      '组成条码的每一符号字符由 4 个条和 4 个空构成；将最窄条或空称为一个模块，4 个条和 4 个空的总模块数一定为 17；每层最少由三列（12 个条和 12 个空）信息组成',
    capacity: '本身可存储大量数据，应用于医院、驾驶证、物料管理、货物运输',
    check: '当条形码受一定破坏时，错误纠正能使条形码正确解码',
    reading: '每层高度默认设置为 X 尺寸的三倍；列数设为「自动」时层数与列数自动调整，使整个条码的宽度与高度的比值接近 2 : 1',
    specialOptions: ['截短型 PDF417：右侧终止符替换成一个竖条以节省空间', '纠错级别', '层数：每层的高度', '列数：数据区域中列的数目，范围 1 到 30']
  },
  qrcode: {
    name: 'QR Code',
    origin: '日本 Denso 公司于 1994 年 9 月研制的矩阵二维码符号',
    structure: '呈正方形，在 3 个角落印有像「回」字的定位图案；用户不需要对准，无论以任何角度扫描数据仍可正确被读取',
    capacity: '容量密度大，可以放入 1817 个汉字、7089 个数字、4200 个英文字母',
    check: '可靠性高、抗损毁能力强',
    specialOptions: ['GS1 模式', '纠错级别', '字符编码：ANSI / UTF-8', '图标区域：设置中间空白区位置，用于插入其他图标']
  },
  datamatrix: {
    name: 'Data Matrix',
    charset: '可编码字符集包括全部的 ASCII 字元及扩充 ASCII 字元，共 256 个字元',
    structure: '尺寸可任意调整，最大可到 14 平方英寸、最小可到 0.0002 平方英寸，尺寸与编入的资料量相互独立',
    capacity: '最大储存量为 2,000 bytes',
    check: '自动纠正错误的能力较低；MaxLabel 只支持 ECC200',
    reading: '只需要读取资料的 20% 即可精确辨读，特别适合在条码容易受损的场所',
    specialOptions: ['GS1 模式', '纠错级别：MaxLabel 只支持 ECC200', '字符编码：ANSI / UTF-8']
  },
  hanxin: {
    name: '汉信码',
    origin: '我国第一个制定了国家标准并且拥有自主知识产权的二维码',
    capacity: '最多可以表示 7829 个数字、4350 个 ASCII 字符、2174 个汉字、3262 个 8 位字节信息',
    check: '极高的二进制数据等信息的编码效率，纠错及抗污损变形能力强',
    reading: '汉字信息表示达到国际领先水平，识读速度快；支持照片、指纹、掌纹、签字、声音、文字等数字化信息的编码',
    specialOptions: ['纠错级别', '字符编码：ANSI / UTF-8', '版本：汉信码符号的版本，建议选择自动']
  },
  microqrcode: {
    name: 'Micro QR',
    structure: 'QR Code 的微型版本，只有一个定位图案，用于极小面积的标签',
    capacity: '容量小于标准 QR Code，适合短数字与短字符串',
    reading: '识读特性与 QR Code 相同，占用面积更小',
    note: '帮助 `barcode_summary.html` 未单列该码制；真机「条码符号类型(码制)」下拉里存在（round-57 用 CB_GETLBTEXT 读回）。',
    specialOptions: ['纠错级别', '字符编码：ANSI / UTF-8']
  }
}

/** 码制显示名（未知码制回落到输入串本身） */
export function barcodeCharsetName(symbology: string): string {
  return BARCODE_CHARSETS[symbology]?.name ?? symbology
}

/** 属性页「码制特性」提示文字：帮助写明该码制的字符集与位数 */
export function barcodeCharsetLabel(symbology: string): string {
  return BARCODE_CHARSETS[symbology]?.charset ?? ''
}

/**
 * 属性页「码制特性」面板的行（帮助 `barcode_summary.html` 逐条对应）。
 * 只输出帮助写明了的字段，文档未写的细节一律不补。
 */
export function barcodeSpecRows(symbology: string): Array<{ key: string; label: string; value: string }> {
  const spec = BARCODE_CHARSETS[symbology]
  if (!spec) return []
  const rows: Array<{ key: string; label: string; value: string }> = []
  const push = (key: string, label: string, value?: string) => {
    if (value && value.trim() !== '') rows.push({ key, label, value })
  }
  push('charset', '字符集', spec.charset)
  push('origin', '来源', spec.origin)
  push('structure', '符号结构', spec.structure)
  push('capacity', '容量', spec.capacity)
  push('check', '校验与纠错', spec.check)
  push('reading', '识读特性', spec.reading)
  return rows
}

/** 该码制的特殊选项清单（帮助原文选项名；空数组表示帮助写明「没有相关的特殊选项」） */
export function barcodeSpecialOptions(symbology: string): string[] {
  return BARCODE_CHARSETS[symbology]?.specialOptions ?? []
}

/** 该码制是否归入「25 码特殊选项」分组（Code25 / ITF25 / Matrix25 / 中国邮政码） */
export function usesTwentyFiveOptions(symbology: string): boolean {
  return TWENTY_FIVE_CODE_SYMBOLOGIES.includes(symbology)
}

export interface BarcodeContentCheck {
  ok: boolean
  /** 不合法时给出与帮助一致的说明；合法时为空串 */
  message: string
}

const OK: BarcodeContentCheck = { ok: true, message: '' }

/**
 * EAN/UPC 校验字符（帮助 `barcode_summary.html`：最后一位是校验字符）。
 * 权重自右向左 3、1 交替（UPC-A/EAN-13 口径），EAN-8 同法。
 */
export function eanCheckDigit(dataChars: string): string {
  const digits = dataChars.replace(/[^0-9]/g, '')
  let sum = 0
  for (let i = 0; i < digits.length; i++) {
    const d = parseInt(digits[digits.length - 1 - i], 10) || 0
    sum += i % 2 === 0 ? d * 3 : d
  }
  return String((10 - (sum % 10)) % 10)
}

/**
 * UPC-E 校验位：先按末位规则把 6 位压缩数据展开成 11 位 UPC-A 数据，再算 EAN 模 10 校验位。
 * 标准展示形式是「号制位 + 6 位数据 + 校验位」共 8 位。
 */
export function upceCheckDigit(numberSystem: string, data: string): string {
  const d = data.replace(/[^0-9]/g, '').padEnd(6, '0').slice(0, 6).split('')
  const last = d[5]
  let expanded: string
  if (last === '0' || last === '1' || last === '2') expanded = d[0] + d[1] + last + '0000' + d[2] + d[3] + d[4]
  else if (last === '3') expanded = d[0] + d[1] + d[2] + '00000' + d[3] + d[4]
  else if (last === '4') expanded = d[0] + d[1] + d[2] + d[3] + '00000' + d[4]
  else expanded = d[0] + d[1] + d[2] + d[3] + d[4] + '0000' + last
  return eanCheckDigit(`${numberSystem}${expanded}`)
}

/** 供人识读的完整文本：EAN/UPC 补校验位（帮助 `barcode_summary.html`）。 */
export function readableBarcodeText(symbology: string, text: string): string {
  if (symbology === 'upce') {
    const digits = (text ?? '').trim()
    if (!/^\d+$/.test(digits)) return text
    if (digits.length === 8) return digits
    // LabelShop：号制位固定 0；6 位输入全部当数据；7 位输入丢弃首位，后 6 位当数据。
    if (digits.length === 7) {
      const data = digits.slice(1)
      return `0${data}${upceCheckDigit('0', data)}`
    }
    if (digits.length === 6) return `0${digits}${upceCheckDigit('0', digits)}`
    return text
  }
  // GS1 DataBar 编码器需要 (01) 应用标识符；LabelShop 人读文字显示「数据 + 校验位」，
  // 并去掉补位用的前导 0（1234567890 → 0001234567890 + 校验 5 → 12345678905）。
  if (symbology === 'databaromni') {
    const digits = (text ?? '').replace(/^\(01\)/, '').trim()
    if (!/^\d+$/.test(digits)) return digits
    if (digits.length === 13) return `${digits}${eanCheckDigit(digits)}`.replace(/^0+(?=\d)/, '')
    if (digits.length === 14) return digits.replace(/^0+(?=\d)/, '')
    return digits
  }
  const dataLength = symbology === 'ean13' ? 12 : symbology === 'ean8' ? 7 : symbology === 'upca' ? 11 : symbology === 'itf14' ? 13 : undefined
  return dataLength !== undefined && text.length === dataLength && /^\d+$/.test(text) ? text + eanCheckDigit(text) : text
}

/** EAN/UPC 附加码的主码总位数（含校验位）与数据位数。 */
const EAN_ADDON_MAIN_LAYOUT: Record<string, { dataChars: number; totalChars: number }> = {
  ean13: { dataChars: 12, totalChars: 13 },
  ean8: { dataChars: 7, totalChars: 8 },
  upca: { dataChars: 11, totalChars: 12 },
  // UPC-E 按 8 位人读形式（号制位 + 6 位数据 + 校验位）计算。
  upce: { dataChars: 7, totalChars: 8 }
}

/**
 * EAN/UPC 附加码，按 LabelShop 的定长口径拆主码与附加码：
 * 整串先左补 0（或超长取末尾）到「主码总长 + 附加码长度」，末尾 2/5 位是附加码，
 * 主码再取前 dataChars 位。因此短输入中落到「校验位」位置的数字会被丢弃，
 * 例如 1234567890 + 2 位附加码 → 主码数据 000001234567、附加码 90。
 * 显式用空格分隔主码与附加码（`主码 90`）时，空格前按主码原样处理。
 */
export function splitEanAddon(
  symbology: string,
  text: string,
  addon?: 'none' | '2' | '5'
): { main: string; addon?: string } {
  if (!addon || addon === 'none') return { main: text }
  const layout = EAN_ADDON_MAIN_LAYOUT[symbology]
  if (!layout) return { main: text }
  const length = addon === '2' ? 2 : 5
  const raw = (text ?? '').trim()
  const space = raw.search(/\s/)
  if (space > 0) {
    const main = raw.slice(0, space).replace(/\s+/g, '')
    const tail = raw.slice(space + 1).replace(/\s+/g, '')
    if (/^\d+$/.test(main) && new RegExp(`^\\d{${length}}$`).test(tail)) return { main, addon: tail }
  }
  if (!/^\d+$/.test(raw)) return { main: raw }
  const total = layout.totalChars + length
  const fixed = raw.length > total ? raw.slice(-total) : raw.padStart(total, '0')
  return { main: fixed.slice(0, layout.dataChars), addon: fixed.slice(-length) }
}

/**
 * 原生 EAN/UPC 附加码指令的数据：打印指令要的是「主码数据 + 附加码」，
 * 场景值里带的主码校验位在这里去掉（EAN-13 → 12+2，UPC-E → 7+2）。
 */
export function nativeEanAddonValue(
  symbology: string,
  value: string,
  addon?: 'none' | '2' | '5'
): string {
  if (!addon || addon === 'none') return value
  const layout = EAN_ADDON_MAIN_LAYOUT[symbology]
  if (!layout || !/^\d+$/.test(value)) return value
  const length = addon === '2' ? 2 : 5
  if (value.length !== layout.totalChars + length) return value
  return value.slice(0, layout.dataChars) + value.slice(-length)
}

const CODE39_CHARS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ-. $/+%'

/** Code 39 模 43 校验字符（帮助 label_object_page_barcode_code39.html）。 */
export function code39Mod43CheckDigit(text: string): string {
  let sum = 0
  for (const char of text.toUpperCase()) {
    const index = CODE39_CHARS.indexOf(char)
    if (index < 0) return ''
    sum += index
  }
  return CODE39_CHARS[sum % CODE39_CHARS.length] ?? ''
}

/** Code 39 模 43：数据末尾是否已经带了正确的校验字符（避免再补一个）。 */
export function code39HasMod43Check(text: string): boolean {
  if (text.length < 2) return false
  return code39Mod43CheckDigit(text.slice(0, -1)) === text.slice(-1)
}

/**
 * 供人识读的文字：EAN/UPC 补校验位；CodaBar 可按选项隐藏起始符/终止符；
 * Code 39 按「启始符/终止符」选项决定是否显示 `*`，模 43 校验字符也画进人读文字。
 * 注意隐藏的只是**文字**——条码本身仍按起始符/终止符编码，否则码制不合法。
 * 画布、矢量/位图打印与原生指令的 TEXT 输出必须共用这一份口径。
 */
export function displayBarcodeText(
  symbology: string,
  encodedText: string,
  bo?: Pick<import('./objects').BarcodeOptions, 'codabarShowStartStop' | 'codabarStart' | 'codabarStop' | 'code39Stars' | 'code39Check' | 'rssType'>,
  charTemplate?: string
): string {
  // GS1 DataBar 扩展式/层排扩展式：LabelShop 人读只显示原始数据（去掉补位 0 和 GTIN 校验位），
  // 例如编码 (01)00012345678905 → 1234567890；RSS-14 系列仍显示 数据+校验位。
  if (symbology === 'databaromni' && (bo?.rssType === 'expanded' || bo?.rssType === 'expandedstacked')) {
    const digits = (encodedText ?? '').replace(/^\(01\)/, '').trim()
    if (/^\d{14}$/.test(digits)) return applyCharTemplate(digits.slice(0, -1).replace(/^0+(?=\d)/, ''), charTemplate)
    if (/^\d{13}$/.test(digits)) return applyCharTemplate(digits.replace(/^0+(?=\d)/, ''), charTemplate)
    return applyCharTemplate(digits, charTemplate)
  }
  let text = readableBarcodeText(symbology, encodedText)
  if (symbology === 'codabar' && bo?.codabarShowStartStop === false) {
    const start = bo.codabarStart ? bo.codabarStart.toUpperCase() : 'A'
    const stop = bo.codabarStop ? bo.codabarStop.toUpperCase() : 'A'
    if (text.length > 2 && text.startsWith(start) && text.endsWith(stop)) text = text.slice(1, -1)
  }
  if (symbology === 'code39') {
    // '*' 只作为起止符：数据里带了也先剥掉，否则会显示成 **123**。
    text = text.replace(/^\*+|\*+$/g, '')
    if (text) {
      // 模 10 / 图书馆校验已在编码阶段拼进 encodedText；模 43 由 bwip 加在条码里，
      // 人读文字要把校验字符补在数据后面（例如 12345678 → *12345678-*）。
      // 数据末尾已经带了正确校验字符时不再重复追加（如 12345678-）。
      if (bo?.code39Check === 'mod43' && !code39HasMod43Check(text)) text += code39Mod43CheckDigit(text)
      text = applyCharTemplate(text, charTemplate)
      if (bo?.code39Stars !== false) text = `*${text}*`
    }
    return text
  }
  return applyCharTemplate(text, charTemplate)
}

/**
 * 定长数字码制的标准位数（含校验位）。ITF14 的帮助表没有 digits 元数据，单独补上。
 * 不足 dataChars 位时左侧补 0；超过 totalChars 位时保留前 dataChars 位并重算校验位。
 */
const FIXED_LENGTH_DIGITS: Record<string, { dataChars: number; totalChars: number }> = {
  ean13: { dataChars: 12, totalChars: 13 },
  ean8: { dataChars: 7, totalChars: 8 },
  upca: { dataChars: 11, totalChars: 12 },
  upce: { dataChars: 6, totalChars: 7 },
  databaromni: { dataChars: 13, totalChars: 14 },
  itf14: { dataChars: 13, totalChars: 14 }
}

function normalizeFixedDigits(
  value: string,
  spec: { dataChars: number; totalChars: number },
  checkDigit: boolean
): string {
  if (value.length < spec.dataChars) return value.padStart(spec.dataChars, '0')
  if (value.length <= spec.totalChars) return value
  // 超长：保留前部；校验位必须按保留的数据重算，否则定长码会整体校验失败。
  const data = value.slice(0, spec.dataChars)
  return checkDigit ? data + eanCheckDigit(data) : data
}

/**
 * Pharmacode 取值范围：单轨 3–131070，双轨 3–999999。
 * LabelShop 对超出范围的值会规整到边界值（例如 131071/更长数字显示为 131070）。
 */
export function normalizePharmacodeValue(value: string, twoTrack = false): string {
  const digits = (value ?? '').trim()
  if (!/^\d+$/.test(digits)) return value
  const number = Number(digits)
  if (!Number.isFinite(number)) return digits
  const max = twoTrack ? 999999 : 131070
  return String(Math.max(3, Math.min(max, Math.trunc(number))))
}

/**
 * 打印/编码前的码制级规范化（不改用户看到的内容语义）：
 * - Code 39 只允许大写字母；LabelShop 模板里存在小写内容，打印机按大写编码。
 * - 定长数字码制（EAN/UPC/ITF14/GS1 DataBar）按标准位数补前导 0 或保留前部，
 *   避免同一列里长短不一的数据直接被校验拦下。
 * - Pharmacode 按单轨/双轨范围规整，避免超范围值直接让编码器报错。
 * 画布与原生指令必须共用这一份口径，否则预览和打印机会编出两种码。
 */
export function normalizeBarcodeValue(
  symbology: string,
  value: string,
  options?: { pharmacodeTwoTrack?: boolean }
): string {
  let text = symbology === 'code39' && /[a-z]/.test(value) ? value.toUpperCase() : value
  // Code 39 的 '*' 只是起止符，编码器会自己加；数据里带了不能当数据字符重复编码。
  if (symbology === 'code39') text = text.replace(/^\*+|\*+$/g, '')
  const charset = BARCODE_CHARSETS[symbology]
  if (charset?.digitsOnly) text = text.trim()
  if (symbology === 'pharmacode') return normalizePharmacodeValue(text, options?.pharmacodeTwoTrack === true)
  // LabelShop 的 UPC-E 最多按 7 位处理：6 位是数据，7 位及以上保留前 7 位；
  // 号制位固定 0，后续由 readableBarcodeText 丢弃首位、取后 6 位数据并重算校验位。
  if (symbology === 'upce') {
    if (!/^\d+$/.test(text)) return text
    if (text.length < 6) return text.padStart(6, '0')
    if (text.length === 6) return text
    return text.slice(0, 7)
  }
  const spec = FIXED_LENGTH_DIGITS[symbology]
  if (!spec || !/^\d+$/.test(text)) return text
  // GS1 DataBar 允许模板里带 AI "01" 前缀；只规范化后面的 GTIN，不把前缀当数据。
  if (symbology === 'databaromni') {
    const prefixed = /^01(\d+)$/.exec(text)
    if (prefixed) return '01' + normalizeFixedDigits(prefixed[1], spec, true)
  }
  return normalizeFixedDigits(text, spec, true)
}

/** 校验条码内容是否符合该码制的字符集与位数（帮助 `barcode_summary.html`） */
export function validateBarcodeContent(symbology: string, text: string): BarcodeContentCheck {
  const spec = BARCODE_CHARSETS[symbology]
  if (!spec) return OK
  let value = (text ?? '').trim()
  if (value === '') return OK
  // Code 39 数据里带起止符 * 是常见输入（.lsdx 也这样存）：外层 * 视为起止符，
  // 去掉后再校验；中间的 * 仍按「仅作启始符/终止符」报错。
  if (symbology === 'code39') value = value.replace(/^\*+|\*+$/g, '')
  if (symbology === 'databaromni' && value.startsWith('(01)')) value = value.slice(4)

  // UPC-E 的合法输入：6 位数据（号制位按 0）、7 位号制位+数据、8 位号制位+数据+校验位。
  if (symbology === 'upce') {
    if (!/^[0-9]+$/.test(value)) return { ok: false, message: 'UPC-E 只能使用数字 0-9，当前内容含非数字字符。' }
    if (value.length === 6) return OK
    // LabelShop：7 位输入丢弃首位，后 6 位当数据（号制位固定 0），不在这里校验首位。
    if (value.length === 7) return OK
    if (value.length === 8) {
      if (value[0] !== '0' && value[0] !== '1') return { ok: false, message: 'UPC-E 号制位只能是 0 或 1。' }
      const expected = upceCheckDigit(value[0], value.slice(1, 7))
      if (value[7] !== expected) {
        return { ok: false, message: `UPC-E 校验字符错误：应为 ${expected}，当前为 ${value[7]}。` }
      }
      return OK
    }
    return { ok: false, message: `UPC-E 需要 6 位数据（或 7/8 位含号制位/校验位），当前 ${value.length} 位。` }
  }

  if (spec.reserved) {
    for (const ch of spec.reserved.chars) {
      if (value.includes(ch)) return { ok: false, message: spec.reserved.message }
    }
  }

  if (spec.digitsOnly && spec.digits) {
    if (!/^[0-9]+$/.test(value)) {
      return { ok: false, message: `${spec.name} 只能使用数字 0-9，当前内容含非数字字符。` }
    }
    const { dataChars, totalChars } = spec.digits
    if (value.length === dataChars) return OK
    if (value.length === totalChars) {
      const expected = eanCheckDigit(value.slice(0, dataChars))
      const actual = value.slice(-1)
      if (actual !== expected) {
        return { ok: false, message: `${spec.name} 校验字符错误：应为 ${expected}，当前为 ${actual}。` }
      }
      return OK
    }
    return {
      ok: false,
      message: `${spec.name} 需要 ${dataChars} 位数据（可再补 1 位校验字符，共 ${totalChars} 位），当前 ${value.length} 位。`
    }
  }

  if (spec.digitsOnly && !spec.digits && !spec.digitRange) {
    if (!/^[0-9]+$/.test(value)) {
      return { ok: false, message: `${spec.name} 只能使用数字 0-9，当前内容含非数字字符。` }
    }
  }

  if (spec.digitsOnly && spec.digitRange) {
    if (!/^[0-9]+$/.test(value)) {
      return { ok: false, message: `${spec.name} 只能使用数字 0-9，当前内容含非数字字符。` }
    }
    if (value.length < spec.digitRange.min || value.length > spec.digitRange.max) {
      return { ok: false, message: `${spec.name} 需要 ${spec.digitRange.min} 至 ${spec.digitRange.max} 位数字，当前 ${value.length} 位。` }
    }
  }

  if (spec.allowed) {
    const bad = [...value].find((ch) => !spec.allowed!.includes(ch))
    if (bad) return { ok: false, message: `${spec.name} 不支持字符「${bad}」。可用：${spec.charset}` }
  }

  if (spec.maxAscii !== undefined) {
    const bad = [...value].find((ch) => ch.charCodeAt(0) > spec.maxAscii!)
    if (bad) return { ok: false, message: `${spec.name} 只能表示 ASCII 0 – ASCII 127，「${bad}」超出范围。` }
  }

  return OK
}
