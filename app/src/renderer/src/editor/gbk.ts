/**
 * LabelShop 的「ANSI」编码 = Windows 简体中文代码页（CP936 / GBK）。
 *
 * 浏览器只有 GBK 解码器（`TextDecoder('gbk')`），没有编码器。这里用解码器反查
 * 一张「字符 → GBK 字节」表：首次使用时构建（约 2.4 万项，实测 ~18ms），之后复用。
 * 无法编码的字符按 Windows 的 ANSI 转换规则写成 `?`（与 LabelShop 一致）。
 */

let gbkTable: Map<string, number[]> | null = null

function buildGbkTable(): Map<string, number[]> {
  const decoder = new TextDecoder('gbk', { fatal: false })
  const table = new Map<string, number[]>()
  for (let lead = 0x81; lead <= 0xfe; lead++) {
    for (let trail = 0x40; trail <= 0xfe; trail++) {
      if (trail === 0x7f) continue
      const char = decoder.decode(new Uint8Array([lead, trail]))
      if (char.length === 1 && char !== '�' && !table.has(char)) table.set(char, [lead, trail])
    }
  }
  for (let code = 0; code < 0x80; code++) table.set(String.fromCharCode(code), [code])
  // CP936 把 € 放在单字节 0x80；反查表会先命中 GBK 的 A2E3，按 CP936 覆盖。
  table.set('€', [0x80])
  return table
}

/** Unicode 文本 → CP936/GBK 字节。 */
export function encodeGbk(text: string): Uint8Array {
  if (!gbkTable) gbkTable = buildGbkTable()
  const bytes: number[] = []
  for (const char of Array.from(text)) {
    const encoded = gbkTable.get(char)
    if (encoded) bytes.push(...encoded)
    else bytes.push(0x3f)
  }
  return Uint8Array.from(bytes)
}
