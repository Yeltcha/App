/** Place d'un exercice dans un superset (A1, A2…). */
export interface SupersetSlot {
  /** Numéro du superset : position du premier exercice du groupe */
  group: number
  /** Lettre du superset (A, B…) */
  letter: string
  /** Rang dans le superset, à partir de 1 */
  order: number
  /** Nombre d'exercices du superset */
  size: number
}

/**
 * Supersets d'une liste d'exercices ordonnée : chaque exercice lié au précédent
 * rejoint son groupe. Le premier exercice ne peut pas être lié ; un groupe
 * compte au moins deux exercices. Renvoie null pour un exercice seul.
 */
export function supersetSlots(items: { superset_with_previous: boolean }[]): (SupersetSlot | null)[] {
  const starts: number[] = []
  items.forEach((item, i) => {
    starts.push(i > 0 && item.superset_with_previous ? starts[i - 1] : i)
  })
  const sizes = new Map<number, number>()
  for (const start of starts) sizes.set(start, (sizes.get(start) ?? 0) + 1)
  const letters = new Map<number, string>()
  for (const [start, size] of [...sizes.entries()].sort((a, b) => a[0] - b[0])) {
    if (size > 1) letters.set(start, String.fromCharCode(65 + (letters.size % 26)))
  }
  return starts.map((start, i) => {
    const letter = letters.get(start)
    if (!letter) return null
    return { group: start, letter, order: i - start + 1, size: sizes.get(start)! }
  })
}

/**
 * Nom d'un groupe d'exercices enchaînés selon leur nombre :
 * biset (2), triset (3), série géante (4 et plus).
 */
export function groupKind(size: number): string {
  if (size <= 2) return 'Biset'
  if (size === 3) return 'Triset'
  return 'Série géante'
}

/** « Biset A », « Triset B »… */
export const groupLabel = (slot: SupersetSlot) => `${groupKind(slot.size)} ${slot.letter}`

/** Libellé court : « A1 », « A2 »… */
export const slotLabel = (slot: SupersetSlot) => `${slot.letter}${slot.order}`

/**
 * Supersets d'une séance en cours, à partir des numéros enregistrés sur les séries :
 * deux exercices qui se suivent avec le même numéro sont enchaînés (même règle que supersetSlots).
 * Renvoie la place de chaque exercice, par position ; `group` = position du premier exercice.
 */
export function sessionSupersets(exercises: { position: number; group: number | null }[]): Map<number, SupersetSlot> {
  const sorted = [...exercises].sort((a, b) => a.position - b.position)
  const slots = supersetSlots(sorted.map((e, i) => ({
    superset_with_previous: i > 0 && e.group !== null && e.group === sorted[i - 1].group,
  })))
  const result = new Map<number, SupersetSlot>()
  sorted.forEach((e, i) => {
    const slot = slots[i]
    if (slot) result.set(e.position, { ...slot, group: sorted[slot.group].position })
  })
  return result
}

/** Après une série, on enchaîne sans repos tant que ce n'est pas le dernier exercice du superset. */
export const restsAfter = (slot: SupersetSlot | null | undefined) => !slot || slot.order === slot.size

/**
 * Défaire le lien entre l'exercice `index` et le suivant dans une séance :
 * les exercices qui suivaient dans le même superset forment un nouveau groupe
 * (s'il n'en reste qu'un, il redevient un exercice seul).
 * Renvoie les positions à renuméroter et leur nouveau numéro de groupe.
 */
export function splitSuperset(exercises: { position: number; group: number | null }[], index: number): { positions: number[]; group: number } | null {
  const sorted = [...exercises].sort((a, b) => a.position - b.position)
  const group = sorted[index]?.group
  if (group === null || group === undefined || sorted[index + 1]?.group !== group) return null
  const positions: number[] = []
  for (let i = index + 1; i < sorted.length && sorted[i].group === group; i++) positions.push(sorted[i].position)
  const next = Math.max(...sorted.map((e) => e.group ?? -1)) + 1
  return { positions, group: next }
}

/**
 * Enchaîner l'exercice `index` avec le suivant dans une séance : le suivant (et ceux déjà
 * enchaînés avec lui) rejoignent le groupe de l'exercice, qui en reçoit un s'il était seul.
 * Renvoie les positions à renuméroter et leur numéro de groupe ; null s'ils sont déjà enchaînés.
 */
export function joinSuperset(exercises: { position: number; group: number | null }[], index: number): { positions: number[]; group: number } | null {
  const sorted = [...exercises].sort((a, b) => a.position - b.position)
  const current = sorted[index]
  const next = sorted[index + 1]
  if (!current || !next) return null
  if (current.group !== null && current.group === next.group) return null
  const group = current.group ?? Math.max(...sorted.map((e) => e.group ?? -1)) + 1
  const positions = current.group === null ? [current.position] : []
  for (let i = index + 1; i < sorted.length; i++) {
    if (i > index + 1 && (next.group === null || sorted[i].group !== next.group)) break
    positions.push(sorted[i].position)
  }
  return { positions, group }
}
