# Contract: BPLA 状态查询与解析

**Feature**: `020-bpla-protocol` | **Version**: 2 | **Date**: 2026-12-02（BPLA V1.9）

## 1. 查询指令

| 函数 | 输出 | 期望响应 |
|------|------|----------|
| `bplaStatusQueryA()` | `\x01A` | 8 字符 `Y/N` + `<CR>` |
| `bplaStatusQueryF()` | `\x01F` | 1 字节 + `<CR>` |
| `bplaStatusQueryG()` | `\x01G` | 16 字符 `Y/N` + `<CR>` |
| `bplaStatusQueryH()` | `\x01H` | 2 字节 + `<CR>` |
| `bplaBatchCountQuery()` | `\x01E` | 4 位数字 + `<CR>` |
| `bplaVersionQuery()` | `\x02v` | 版本字符串 + `<CR>` |
| `bplaSensorValuesQuery()` | `\x02Y` | 4 行 ADC + `<CR>` |

## 2. 字符串状态（SOH A）

响应示例：`NNNNNNNN\r`

| 位置 | 字段 | Y 含义 |
|------|------|--------|
| 1 A | 解释器忙 | 忙 |
| 2 B | 缺纸 | 缺纸 |
| 3 C | 缺色带 | 缺色带 |
| 4 D | 保留（固定 N） | — |
| 5 E | 打印机忙 | 忙 |
| 6 F | 暂停 | 暂停中 |
| 7 G | 标签不存在 | 缺失 |
| 8 H | 打印测试样张 | 已打印 |

## 3. 扩展字符串状态（SOH G）

`ABCDEFGHabcdefgh\r`

前 8 位同 SOH A；后 8 位：

| 位置 | 字段 |
|------|------|
| 9 a | 串口通讯错 |
| 10 b | 初始化标志位 |
| 11 c | 打印头过热 |
| 12 d | 保留 |
| 13 e | 打印头抬起 |
| 14 f | 切刀超时 |
| 15 g | 丢标 |
| 16 h | 打印头损坏 |

## 4. 字节状态

### SOH F：1 字节

| 位 | 含义（1=真） |
|----|--------------|
| 7 | 解释器忙 |
| 6 | 缺纸 |
| 5 | 缺色带 |
| 4 | 保留（固定 0） |
| 3 | 打印机忙 |
| 2 | 暂停 |
| 1 | 标签不存在 |
| 0 | 已打印测试样张 |

### SOH H：2 字节

第一字节同 SOH F；第二字节：

| 位 | 含义 |
|----|------|
| 7 | 串口通讯错 |
| 6 | 初始化标志位 |
| 5 | 打印头过热 |
| 4 | 保留 |
| 3 | 打印头抬起 |
| 2 | 切刀超时 |
| 1 | 丢标 |
| 0 | 打印头损坏 |

## 5. 解析结果

```ts
type BplaStatusParseResult =
  | { ok: true; kind: 'a' | 'f' | 'g' | 'h'; status: BplaStatus }
  | { ok: false; kind: 'a' | 'f' | 'g' | 'h'; reason: 'short' | 'invalid'; raw: string }
```

规则：

- 响应必须去除尾部 `\r`/`\n` 后校验长度。
- 字符串形式只接受 `Y`/`N`；其它字符 → `invalid`。
- 字节形式按 Latin-1 字符码取位；允许响应前有回显/噪声，取最后一个符合长度的片段（与现有计数器解析策略一致）。
- 状态字段为 `undefined` 表示“本次查询未提供该字段”，不得用 `false` 冒充。

## 6. 查询顺序与失败分类（UI 契约）

读取顺序：`SOH G`（16 项字符串）→ `SOH A`（8 项字符串）→ `SOH H`（2 字节）→ `SOH F`（1 字节）。
字节形式要求响应长度精确匹配，避免把回显/噪声误当成有效状态；都失败后按首个查询失败原因分类。

| 结果 | 用户文案（i18n key） |
|------|----------------------|
| 端口不支持 | `printer.bpla.statusUnsupported` |
| 超时 | `printer.bpla.statusTimeout` |
| 响应非法 | `printer.bpla.statusInvalid` |
| 打印机返回错误 | `printer.bpla.statusError` + 原始错误码 |
| 成功 | 状态列表 + 查询时间 |

## 7. 示例

```
输入: \x01G
响应: NNYNNNNNNNNNNNNN\r
解析: 缺色带；第 4 位为保留位
```

```
输入: \x01F
响应: \x40\r        (0x40 = bit6 = 缺纸)
解析: paperOut = true
```

```
输入: \x01H
响应: \x00\x08\r    (第二字节 bit3 = 打印头抬起)
解析: headUp = true
```
