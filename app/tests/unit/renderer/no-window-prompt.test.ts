import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { describe, expect, it } from 'vitest'

const ROOT = join(__dirname, '../../../src/renderer/src')

function sourceFiles(dir: string): string[] {
  const files: string[] = []
  for (const name of readdirSync(dir)) {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) files.push(...sourceFiles(path))
    else if (/\.(ts|tsx)$/.test(name)) files.push(path)
  }
  return files
}

describe('Electron renderer cannot use window.prompt', () => {
  it('never calls window.prompt anywhere in the renderer', () => {
    const offenders = sourceFiles(ROOT)
      .filter((file) => readFileSync(file, 'utf8').includes('window.prompt'))
      .map((file) => relative(ROOT, file).replace(/\\/g, '/'))
    expect(offenders).toEqual([])
  })
})
