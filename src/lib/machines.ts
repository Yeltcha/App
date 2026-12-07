import { MUSCLE_LABELS, MUSCLE_ZONES, type Equipment, type Exercise, type GymBrand, type MuscleGroup } from './types'

export interface Link { exercise_id: string; equipment_id: string }

/** « Pec deck (Technogym) » */
export const machineLabel = (eq: Pick<Equipment, 'name' | 'brand'>) => `${eq.name}${eq.brand ? ` (${eq.brand})` : ''}`

/** Recherche d'un exercice par nom ou par muscle (requête déjà en minuscules). */
export const matchesExercise = (e: Pick<Exercise, 'name' | 'muscle_group'>, query: string) =>
  !query || e.name.toLocaleLowerCase('fr').includes(query) || MUSCLE_LABELS[e.muscle_group].toLocaleLowerCase('fr').includes(query)

/** Exercices rangés par muscle principal, dans l'ordre des zones du corps (haut, bas, abdos, autre), puis par nom. */
export function groupByMuscle<T extends Pick<Exercise, 'name' | 'muscle_group'>>(exercises: T[]): { muscle: MuscleGroup; exercises: T[] }[] {
  const order = MUSCLE_ZONES.flatMap((z) => z.muscles)
  const groups = new Map<MuscleGroup, T[]>()
  for (const e of exercises) {
    const list = groups.get(e.muscle_group)
    if (list) list.push(e)
    else groups.set(e.muscle_group, [e])
  }
  const rank = (m: MuscleGroup) => {
    const i = order.indexOf(m)
    return i === -1 ? order.length : i
  }
  return [...groups.entries()]
    .sort(([a], [b]) => rank(a) - rank(b))
    .map(([muscle, list]) => ({ muscle, exercises: [...list].sort((a, b) => a.name.localeCompare(b.name, 'fr')) }))
}

const same = (a: string | null | undefined, b: string | null | undefined) =>
  Boolean(a && b && a.trim().toLocaleLowerCase('fr') === b.trim().toLocaleLowerCase('fr'))

/** Machines associées à un exercice, éventuellement limitées à une salle et à une marque. */
export function machinesFor(
  exerciseId: string, equipment: Equipment[], links: Link[],
  { gymId, brand }: { gymId?: string | null; brand?: string | null } = {},
): Equipment[] {
  const linked = new Set(links.filter((l) => l.exercise_id === exerciseId).map((l) => l.equipment_id))
  return equipment.filter((eq) =>
    linked.has(eq.id) && (!gymId || eq.gym_id === gymId) && (!brand?.trim() || same(eq.brand, brand)))
}

/**
 * Machine à utiliser pendant la séance :
 * - la machine programmée si elle est dans la salle de la séance (ou si aucune salle n'est choisie) ;
 * - sinon, dans la salle de la séance, une machine de la même marque associée à l'exercice ;
 * - sinon aucune.
 */
export function resolveMachine(
  plan: { exerciseId: string; equipmentId: string | null },
  gymId: string | null, equipment: Equipment[], links: Link[],
): string | null {
  const planned = plan.equipmentId ? equipment.find((eq) => eq.id === plan.equipmentId) : undefined
  if (planned && (!gymId || planned.gym_id === gymId)) return planned.id
  const brand = planned?.brand ?? null
  if (!gymId || !brand) return null
  return machinesFor(plan.exerciseId, equipment, links, { gymId, brand })[0]?.id ?? null
}

export interface MachineChoice { exercise: Exercise; machine: Equipment }

/**
 * Exercices proposés à la création d'une séance :
 * les exercices sans machine, puis ceux des machines de la salle, rangés par marque.
 * Sans salle, seulement les exercices sans machine.
 */
export function exerciseChoices(
  exercises: Exercise[], equipment: Equipment[], links: Link[], gymId: string | null,
): { free: Exercise[]; brands: { brand: string; items: MachineChoice[] }[] } {
  const free = exercises.filter((e) => !e.requires_equipment)
  if (!gymId) return { free, brands: [] }
  const byId = new Map(exercises.map((e) => [e.id, e]))
  const groups = new Map<string, MachineChoice[]>()
  for (const machine of equipment.filter((eq) => eq.gym_id === gymId)) {
    for (const link of links.filter((l) => l.equipment_id === machine.id)) {
      const exercise = byId.get(link.exercise_id)
      if (!exercise) continue
      const brand = machine.brand ?? 'Sans marque'
      groups.set(brand, [...(groups.get(brand) ?? []), { exercise, machine }])
    }
  }
  const brands = [...groups.entries()]
    .sort(([a], [b]) => (a === 'Sans marque' ? 1 : b === 'Sans marque' ? -1 : a.localeCompare(b, 'fr')))
    .map(([brand, items]) => ({
      brand,
      items: items.sort((x, y) => x.exercise.name.localeCompare(y.exercise.name, 'fr') || x.machine.name.localeCompare(y.machine.name, 'fr')),
    }))
  return { free, brands }
}

/** Texte comparable pour la recherche : minuscules, sans accents ni espaces superflus. */
export const searchKey = (text: string) =>
  text.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLocaleLowerCase('fr').replace(/\s+/g, ' ').trim()

/** Exercice proposé en séance, avec la marque (ou la machine sans marque) sur laquelle on le fait. */
export interface LibraryEntry {
  key: string
  exercise: Exercise
  /** Marque de la salle ; null pour un exercice sans machine ou une machine sans marque */
  brand: string | null
  /**
   * Machine enregistrée avec l'exercice : celle de la salle si elle y est,
   * sinon une machine de la même marque enregistrée dans une autre salle ; null sans machine.
   */
  machine: Equipment | null
  /** La machine est dans la salle de la séance */
  inGym: boolean
}

/**
 * Bibliothèque proposée pour ajouter un exercice en séance :
 * - les exercices sans machine ;
 * - avec une salle, les exercices faits sur une machine d'une marque présente dans la salle
 *   (marques de la salle et marques de ses machines), même si la machine précise
 *   n'a été enregistrée que dans une autre salle ;
 * - et les exercices des machines sans marque de la salle.
 * Un exercice apparaît une fois par marque ; l'ordre est alphabétique, sans machine d'abord.
 */
export function sessionLibrary(
  exercises: Exercise[], equipment: Equipment[], links: Link[],
  gymBrands: Pick<GymBrand, 'gym_id' | 'name'>[], gymId: string | null,
): LibraryEntry[] {
  const entries = new Map<string, LibraryEntry>()
  for (const exercise of exercises) {
    if (!exercise.requires_equipment) entries.set(exercise.id, { key: exercise.id, exercise, brand: null, machine: null, inGym: false })
  }
  if (gymId) {
    // Marques présentes dans la salle, avec leur écriture dans la salle
    const brands = new Map<string, string>()
    for (const b of gymBrands) if (b.gym_id === gymId && b.name.trim()) brands.set(searchKey(b.name), b.name.trim())
    for (const eq of equipment) if (eq.gym_id === gymId && eq.brand?.trim() && !brands.has(searchKey(eq.brand))) brands.set(searchKey(eq.brand), eq.brand.trim())
    const byId = new Map(exercises.map((e) => [e.id, e]))
    const machines = new Map(equipment.map((eq) => [eq.id, eq]))
    for (const link of links) {
      const exercise = byId.get(link.exercise_id)
      const machine = machines.get(link.equipment_id)
      if (!exercise || !machine) continue
      const inGym = machine.gym_id === gymId
      const brandKey = machine.brand?.trim() ? searchKey(machine.brand) : null
      if (brandKey ? !brands.has(brandKey) : !inGym) continue
      const key = `${exercise.id}|${brandKey ?? `machine:${machine.id}`}`
      const current = entries.get(key)
      // Une machine de la salle passe avant celle d'une autre salle, puis l'ordre alphabétique
      if (current && (current.inGym > inGym || (current.inGym === inGym && current.machine!.name.localeCompare(machine.name, 'fr') <= 0))) continue
      entries.set(key, { key, exercise, brand: brandKey ? brands.get(brandKey)! : null, machine, inGym })
    }
  }
  return [...entries.values()].sort((a, b) =>
    a.exercise.name.localeCompare(b.exercise.name, 'fr')
    || Number(a.machine !== null) - Number(b.machine !== null)
    || entryTag(a).localeCompare(entryTag(b), 'fr'))
}

/** « Technogym », le nom d'une machine sans marque, ou « Sans machine ». */
export const entryTag = (entry: Pick<LibraryEntry, 'brand' | 'machine'>) =>
  entry.brand ?? entry.machine?.name ?? 'Sans machine'

/**
 * Recherche dans la bibliothèque de séance, sans tenir compte des accents ni de la casse :
 * chaque mot doit se retrouver dans le nom de l'exercice, son muscle, sa marque ou sa machine.
 * Les exercices dont le nom commence par la recherche passent en premier.
 */
export function searchLibrary(entries: LibraryEntry[], query: string): LibraryEntry[] {
  const q = searchKey(query)
  if (!q) return entries
  const words = q.split(' ')
  const rank = (e: LibraryEntry) => {
    const name = searchKey(e.exercise.name)
    return name.startsWith(q) ? 0 : name.split(/[\s'’-]+/).some((w) => w.startsWith(words[0])) ? 1 : 2
  }
  return entries
    .filter((e) => {
      const haystack = searchKey([
        e.exercise.name, MUSCLE_LABELS[e.exercise.muscle_group], e.brand ?? '', e.inGym ? e.machine?.name ?? '' : '',
        e.machine ? '' : 'sans machine',
      ].join(' '))
      return words.every((w) => haystack.includes(w))
    })
    .map((e) => ({ e, r: rank(e) }))
    .sort((a, b) => a.r - b.r)
    .map(({ e }) => e)
}
