/**
 * Lecture minimale d'un classeur Excel (.xlsx) : le texte affichable de chaque cellule,
 * onglet par onglet. Ni formules, ni mise en forme : seulement les valeurs.
 */
import { strFromU8, unzipSync } from 'fflate'

export interface SheetData {
  name: string
  rows: string[][]
}

const byTag = (node: Document | Element, tag: string) => Array.from(node.getElementsByTagNameNS('*', tag))

function xml(files: Record<string, Uint8Array>, path: string): Document | null {
  const data = files[path]
  if (!data) return null
  return new DOMParser().parseFromString(strFromU8(data), 'application/xml')
}

/** « BC12 » → colonne 54 (à partir de 0) */
function columnIndex(ref: string): number {
  const letters = /^[A-Z]+/.exec(ref)?.[0] ?? 'A'
  let n = 0
  for (const ch of letters) n = n * 26 + (ch.charCodeAt(0) - 64)
  return n - 1
}

/** Texte d'un élément <si> ou <is>, sans les indications phonétiques */
const richText = (el: Element) =>
  byTag(el, 't').filter((t) => t.parentElement?.localName !== 'rPh').map((t) => t.textContent ?? '').join('')

/** Nombre stocké par Excel : on retire le bruit des flottants (82.49999999 → 82.5) */
const numberText = (v: string) => {
  const n = Number(v)
  return Number.isFinite(n) ? String(Number(n.toFixed(6))) : v
}

export function readXlsx(buffer: ArrayBuffer | Uint8Array): SheetData[] {
  let files: Record<string, Uint8Array>
  try {
    files = unzipSync(buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer))
  } catch {
    throw new Error('Fichier Excel illisible : enregistre-le au format .xlsx ou .csv.')
  }
  const workbook = xml(files, 'xl/workbook.xml')
  if (!workbook) throw new Error('Fichier Excel illisible : enregistre-le au format .xlsx ou .csv.')

  const rels = new Map<string, string>()
  for (const r of byTag(xml(files, 'xl/_rels/workbook.xml.rels') ?? workbook, 'Relationship')) {
    const target = r.getAttribute('Target') ?? ''
    rels.set(r.getAttribute('Id') ?? '', target.startsWith('/') ? target.slice(1) : `xl/${target}`)
  }
  const shared = byTag(xml(files, 'xl/sharedStrings.xml') ?? workbook, 'si').map(richText)

  return byTag(workbook, 'sheet').map((sheet) => {
    const id = sheet.getAttribute('r:id')
      ?? Array.from(sheet.attributes).find((a) => a.localName === 'id')?.value ?? ''
    const doc = xml(files, rels.get(id) ?? '')
    const rows: string[][] = []
    for (const row of doc ? byTag(doc, 'row') : []) {
      const index = Number(row.getAttribute('r') ?? rows.length + 1) - 1
      const cells: string[] = []
      for (const c of byTag(row, 'c')) {
        const col = columnIndex(c.getAttribute('r') ?? '')
        const type = c.getAttribute('t')
        const v = byTag(c, 'v')[0]?.textContent ?? ''
        let text: string
        if (type === 's') text = shared[Number(v)] ?? ''
        else if (type === 'inlineStr') text = byTag(c, 'is')[0] ? richText(byTag(c, 'is')[0]) : ''
        else if (type === 'b') text = v === '1' ? 'VRAI' : 'FAUX'
        else if (type === 'str' || type === 'e') text = v
        else text = v === '' ? '' : numberText(v)
        while (cells.length < col) cells.push('')
        cells[col] = text
      }
      while (rows.length < index) rows.push([])
      rows[index] = cells
    }
    return { name: sheet.getAttribute('name') ?? '', rows }
  })
}
