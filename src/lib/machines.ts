import {
  MATERIAL_LABELS, MUSCLE_LABELS, MUSCLE_ZONES, POSITION_LABELS, type Exercise, type ExerciseGym, type MuscleGroup,
} from './types'

type Setup = Pick<Exercise, 'requires_equipment'> & Partial<Pick<Exercise, 'machine_position' | 'brands' | 'material'>>

/**
 * Comment se fait l'exercice, en quelques mots :
 * « Technogym · assis » ou « Machine · debout » sur machine, sinon le matériel (« Haltères »), ou « Sans machine ».
 * `brand` : la marque de la machine dans la salle ; sans elle, toutes les marques de la machine.
 */
export function setupLabel(e: Setup, brand?: string | null): string {
  if (e.requires_equipment) {
    const position = e.machine_position ? POSITION_LABELS[e.machine_position].toLocaleLowerCase('fr') : null
    const brands = brand?.trim() || (e.brands ?? []).join(', ')
    return [brands || 'Machine', position].filter(Boolean).join(' · ')
  }
  return e.material ? MATERIAL_LABELS[e.material] : 'Sans machine'
}

/** Marque de la machine dans la salle (la seule marque de la machine si la salle n'en précise pas). */
export function brandIn(e: Pick<Exercise, 'id' | 'requires_equipment'> & Partial<Pick<Exercise, 'brands'>>, links: ExerciseGym[], gymId: string | null | undefined): string | null {
  if (!e.requires_equipment) return null
  const here = gymId ? links.find((l) => l.exercise_id === e.id && l.gym_id === gymId)?.brand?.trim() : null
  if (here) return here
  return e.brands?.length === 1 ? e.brands[0] : null
}

/**
 * L'exercice se fait dans la salle : sans machine, partout ; sur machine, dans les salles de la machine.
 * Sans salle, seulement les exercices sans machine.
 */
export const availableIn = (e: Pick<Exercise, 'id' | 'requires_equipment'>, links: ExerciseGym[], gymId: string | null) =>
  !e.requires_equipment || (gymId !== null && links.some((l) => l.exercise_id === e.id && l.gym_id === gymId))

type MuscleInfo = Pick<Exercise, 'muscle_group'> & Partial<Pick<Exercise, 'secondary_muscles'>>

/** Muscles d'un exercice : le principal d'abord, puis les secondaires, sans doublon. */
export const exerciseMuscles = (e: MuscleInfo): MuscleGroup[] =>
  [...new Set([e.muscle_group, ...(e.secondary_muscles ?? [])])]

/** « Pectoraux », ou « Pectoraux + triceps, épaules » avec des muscles secondaires. */
export function musclesLabel(e: MuscleInfo): string {
  const [main, ...others] = exerciseMuscles(e)
  const label = MUSCLE_LABELS[main]
  return others.length ? `${label} + ${others.map((m) => MUSCLE_LABELS[m].toLocaleLowerCase('fr')).join(', ')}` : label
}

/** Recherche d'un exercice par nom ou par l'un de ses muscles (requête déjà en minuscules). */
export const matchesExercise = (e: Pick<Exercise, 'name'> & MuscleInfo, query: string) =>
  !query || e.name.toLocaleLowerCase('fr').includes(query)
  || exerciseMuscles(e).some((m) => MUSCLE_LABELS[m].toLocaleLowerCase('fr').includes(query))

/**
 * Exercices rangés par muscle principal, dans l'ordre des zones du corps (haut, bas, abdos, autre), puis par nom.
 * Avec `withSecondary`, chaque groupe liste aussi (dans `also`) les exercices qui sollicitent ce muscle en secondaire.
 */
export function groupByMuscle<T extends Pick<Exercise, 'name'> & MuscleInfo>(
  exercises: T[], { withSecondary = false }: { withSecondary?: boolean } = {},
): { muscle: MuscleGroup; exercises: T[]; also: T[] }[] {
  const order = MUSCLE_ZONES.flatMap((z) => z.muscles)
  const groups = new Map<MuscleGroup, { exercises: T[]; also: T[] }>()
  const group = (m: MuscleGroup) => {
    let g = groups.get(m)
    if (!g) groups.set(m, (g = { exercises: [], also: [] }))
    return g
  }
  for (const e of exercises) {
    group(e.muscle_group).exercises.push(e)
    if (withSecondary) for (const m of exerciseMuscles(e).slice(1)) group(m).also.push(e)
  }
  const rank = (m: MuscleGroup) => {
    const i = order.indexOf(m)
    return i === -1 ? order.length : i
  }
  const byName = (list: T[]) => [...list].sort((a, b) => a.name.localeCompare(b.name, 'fr'))
  return [...groups.entries()]
    .sort(([a], [b]) => rank(a) - rank(b))
    .map(([muscle, g]) => ({ muscle, exercises: byName(g.exercises), also: byName(g.also) }))
}

/** Texte comparable pour la recherche : minuscules, sans accents ni espaces superflus. */
export const searchKey = (text: string) =>
  text.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLocaleLowerCase('fr').replace(/\s+/g, ' ').trim()

/**
 * Exercices proposés à la création d'une séance : ceux sans machine,
 * puis les machines de la salle rangées par marque. Sans salle, seulement les exercices sans machine.
 */
export function exerciseChoices(
  exercises: Exercise[], links: ExerciseGym[], gymId: string | null,
): { free: Exercise[]; brands: { brand: string; items: Exercise[] }[] } {
  const byName = (a: Exercise, b: Exercise) => a.name.localeCompare(b.name, 'fr')
  const free = exercises.filter((e) => !e.requires_equipment).sort(byName)
  const groups = new Map<string, Exercise[]>()
  for (const e of exercises) {
    if (!e.requires_equipment || !availableIn(e, links, gymId)) continue
    const brand = brandIn(e, links, gymId) || 'Sans marque'
    groups.set(brand, [...(groups.get(brand) ?? []), e])
  }
  const brands = [...groups.entries()]
    .sort(([a], [b]) => (a === 'Sans marque' ? 1 : b === 'Sans marque' ? -1 : a.localeCompare(b, 'fr')))
    .map(([brand, items]) => ({ brand, items: items.sort(byName) }))
  return { free, brands }
}

/** Exercices proposés en séance dans la salle, par ordre alphabétique (sans machine d'abord à nom égal). */
export function sessionLibrary(exercises: Exercise[], links: ExerciseGym[], gymId: string | null): Exercise[] {
  return exercises.filter((e) => availableIn(e, links, gymId)).sort((a, b) =>
    a.name.localeCompare(b.name, 'fr')
    || Number(a.requires_equipment) - Number(b.requires_equipment)
    || setupLabel(a).localeCompare(setupLabel(b), 'fr'))
}

/**
 * Recherche d'un exercice, sans tenir compte des accents ni de la casse :
 * chaque mot doit se retrouver dans le nom, l'un des muscles, la marque, la position ou le matériel.
 * Les exercices dont le nom commence par la recherche passent en premier.
 */
export function searchLibrary(entries: Exercise[], query: string): Exercise[] {
  const q = searchKey(query)
  if (!q) return entries
  const words = q.split(' ')
  const haystack = (e: Exercise, secondary: boolean) => searchKey([
    e.name, ...(secondary ? exerciseMuscles(e) : [e.muscle_group]).map((m) => MUSCLE_LABELS[m]),
    setupLabel(e), e.requires_equipment ? 'machine' : 'sans machine',
  ].join(' '))
  const matches = (e: Exercise, secondary: boolean) => {
    const text = haystack(e, secondary)
    return words.every((w) => text.includes(w))
  }
  // Nom, puis muscle principal ; un exercice trouvé par un muscle secondaire passe en dernier
  const rank = (e: Exercise) => {
    const name = searchKey(e.name)
    return name.startsWith(q) ? 0 : name.split(/[\s'’-]+/).some((w) => w.startsWith(words[0])) ? 1 : matches(e, false) ? 2 : 3
  }
  return entries
    .filter((e) => matches(e, true))
    .map((e) => ({ e, r: rank(e) }))
    .sort((a, b) => a.r - b.r)
    .map(({ e }) => e)
}
