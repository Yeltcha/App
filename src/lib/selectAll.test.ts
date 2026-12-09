import { describe, expect, it } from 'vitest'
import { selectAll } from './selectAll'

const fakeTable = (total: number) => {
  const calls: [number, number][] = []
  const page = async (from: number, to: number) => {
    calls.push([from, to])
    return { data: Array.from({ length: Math.max(0, Math.min(to, total - 1) - from + 1) }, (_, i) => from + i), error: null }
  }
  return { page, calls }
}

describe('selectAll', () => {
  it('va chercher toutes les pages au-delà du plafond', async () => {
    const { page, calls } = fakeTable(2500)
    const rows = await selectAll(page)
    expect(rows).toHaveLength(2500)
    expect(rows.at(-1)).toBe(2499)
    expect(calls).toEqual([[0, 999], [1000, 1999], [2000, 2999]])
  })
  it('demande une page de plus quand le total tombe pile sur le plafond', async () => {
    const { page, calls } = fakeTable(2000)
    expect(await selectAll(page)).toHaveLength(2000)
    expect(calls).toHaveLength(3)
  })
  it('une seule requête sous le plafond', async () => {
    const { page, calls } = fakeTable(12)
    expect(await selectAll(page)).toHaveLength(12)
    expect(calls).toHaveLength(1)
  })
  it('remonte l’erreur de la base', async () => {
    await expect(selectAll(async () => ({ data: null, error: { message: 'refusé' } }))).rejects.toThrow('refusé')
  })
})
