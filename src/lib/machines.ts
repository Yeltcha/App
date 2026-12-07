import { MUSCLE_LABELS, MUSCLE_ZONES, type Equipment, type Exercise, type MuscleGroup } from './types'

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

export interface CatalogMachine { machine: Equipment; exercises: Exercise[] }

/**
 * Catalogue des machines d'une salle pour la séance : par marque, puis par machine,
 * avec les exercices qu'on y fait. Une recherche (déjà en minuscules) garde les machines
 * dont le nom ou la marque correspond, ou leurs exercices qui correspondent.
 * Sans recherche, les machines sans exercice associé restent listées.
 */
export function gymCatalog(
  exercises: Exercise[], equipment: Equipment[], links: Link[], gymId: string | null, query = '',
): { brand: string; machines: CatalogMachine[] }[] {
  if (!gymId) return []
  const byId = new Map(exercises.map((e) => [e.id, e]))
  const groups = new Map<string, CatalogMachine[]>()
  const machines = equipment.filter((eq) => eq.gym_id === gymId)
    .sort((a, b) => a.name.localeCompare(b.name, 'fr'))
  for (const machine of machines) {
    const all = links.filter((l) => l.equipment_id === machine.id)
      .map((l) => byId.get(l.exercise_id))
      .filter((e): e is Exercise => e !== undefined)
      .sort((a, b) => a.name.localeCompare(b.name, 'fr'))
    const machineMatches = !query || machineLabel(machine).toLocaleLowerCase('fr').includes(query)
    const shown = machineMatches ? all : all.filter((e) => matchesExercise(e, query))
    if (query && shown.length === 0) continue
    const brand = machine.brand ?? 'Sans marque'
    groups.set(brand, [...(groups.get(brand) ?? []), { machine, exercises: shown }])
  }
  return [...groups.entries()]
    .sort(([a], [b]) => (a === 'Sans marque' ? 1 : b === 'Sans marque' ? -1 : a.localeCompare(b, 'fr')))
    .map(([brand, list]) => ({ brand, machines: list }))
}
