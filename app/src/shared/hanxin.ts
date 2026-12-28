export interface HanxinKey { id: string; name: string }
export type HanxinRequest =
  | { action: 'list' }
  | { action: 'create'; name: string }
  | { action: 'import'; password: string }
  | { action: 'export'; id: string; password: string }
  | { action: 'encrypt'; id: string; text: string }
  | { action: 'decrypt'; text: string }

export interface HanxinResult { keys?: HanxinKey[]; text?: string; error?: string; cancelled?: boolean }

export const HANXIN_ID = /^[a-f0-9]{16}$/
export function encryptedLength(text: string) {
  // ML1.<16 hex digits>. followed by unpadded Base64URL of nonce, ciphertext and tag.
  return 21 + Math.ceil((new TextEncoder().encode(text).length + 28) * 4 / 3)
}
