/**
 * Import d'un programme écrit dans un tableur (Google Sheets ou Excel).
 *
 * Modèle à séances fixes : onglet « Séances fixes » (le cycle qui se répète, un exercice par
 * ligne) et onglet « Bloc Force » (les exercices Force, bloc par bloc et séance par séance :
 * « N° séance » = la n-ième fois que la séance fixe est faite dans le bloc).
 * Ancien modèle : un onglet « Programme » avec blocs et semaines facultatifs.
 *
 * Les colonnes Bloc, Objectif, Semaine et Séance vides reprennent la valeur de la ligne du
 * dessus. Une ligne sans exercice ajoute des séries à l'exercice du dessus (top set puis
 * back-off, échauffements…).
 */
import { BLOCK_GOALS, BLOCK_GOAL_LABELS } from './blocks'
import { parseDecimal } from './numbers'
import { RPE_VALUES } from './rpe'
import { backoffReference, describeSet, isPrepKind, isValidBackoffPct, isValidPct1rm, isValidWorkPct, planSummary, SET_KIND_LABELS, workReference, type PlannedSet, type SetKind } from './setPlan'
import { parseTempo } from './tempo'
import { cardioMinutes, parseCardioFields } from './cardio'
import { MUSCLE_LABELS, SPECIALTY_LABELS, type BlockGoal, type Exercise, type MuscleGroup, type Specialty } from './types'

/** Colonnes du modèle, dans l'ordre */
export const TEMPLATE_COLUMNS = [
  'Bloc', 'Objectif', 'Semaine', 'Séance', 'Exercice', 'Superset', 'Type de série', 'Séries', 'Reps',
  'Charge (kg)', 'RPE', 'Back-off (%)', '% travail', 'Tempo', 'Repos (s)', 'Consignes', 'Spécialité', 'Groupe musculaire',
  'Temps', 'Distance (m)', 'Calories', 'Watts',
] as const

/** Modèle à séances fixes : onglet « Séances fixes » */
export const FIXED_COLUMNS = [
  'Séance', 'Exercice', 'Spécialité', 'Bloc Force', 'Superset', 'Type de série', 'Séries', 'Reps', 'Charge (kg)', '% 1RM', 'RPE',
  'Back-off (%)', '% travail', 'Tempo', 'Temps', 'Distance (m)', 'Calories', 'Watts', 'Repos (s)', 'Consignes', 'Groupe musculaire',
] as const

/** Modèle à séances fixes : onglet « Bloc Force » (un bloc = un exercice et ses séances) */
export const FORCE_COLUMNS = [
  'Bloc', 'Exercice', 'Boucle', 'Repos (s)', 'N° séance', 'Test 1RM', 'Type de série', 'Séries', 'Reps', 'Charge (kg)', '% 1RM', 'RPE',
  'Back-off (%)', '% travail', 'Tempo', 'Consignes',
] as const

type Column =
  | 'bloc' | 'objectif' | 'semaine' | 'seance' | 'exercice' | 'superset' | 'type' | 'series' | 'reps'
  | 'charge' | 'pct1rm' | 'rpe' | 'backoff' | 'travail' | 'tempo' | 'repos' | 'consignes' | 'specialite' | 'groupe'
  | 'temps' | 'distance' | 'calories' | 'watts' | 'blocforce' | 'boucle' | 'test1rm'

/** Écriture simplifiée pour comparer : minuscules, sans accents ni ponctuation */
export function normalize(text: string): string {
  return text.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/œ/g, 'oe')
    .replace(/[^a-z0-9]+/g, ' ').trim()
}

const HEADER_ALIASES: Record<Column, string[]> = {
  bloc: ['bloc', 'mesocycle'],
  objectif: ['objectif', 'objectif du bloc', 'but'],
  // Onglet Bloc Force : « N° séance » (étape du bloc) ; anciens modèles : « Semaine »
  semaine: ['semaine', 'sem', 'week', 'n seance', 'no seance', 'num seance', 'numero seance', 'numero de seance', 'seance n', 'etape'],
  seance: ['seance', 'jour', 'session', 'entrainement'],
  exercice: ['exercice', 'exercices', 'mouvement'],
  superset: ['superset', 'supersets', 'ss'],
  type: ['type de serie', 'type', 'type serie'],
  series: ['series', 'serie', 'nb series', 'sets'],
  reps: ['reps', 'repetitions', 'rep', 'minutes'],
  charge: ['charge', 'charge kg', 'kg', 'poids'],
  pct1rm: ['1rm', 'du 1rm', 'pct 1rm', 'pourcentage 1rm', 'pourcentage du 1rm', 'intensite'],
  rpe: ['rpe', 'rpe cible'],
  backoff: ['back off', 'backoff', 'back off', 'reduction'],
  // Échauffement et montée en gamme : % de la charge de travail
  travail: ['travail', 'pct travail', 'charge de travail', 'de la charge de travail', 'pourcentage travail', 'pourcentage de la charge de travail'],
  tempo: ['tempo'],
  repos: ['repos', 'repos s', 'recup', 'recuperation'],
  consignes: ['consignes', 'consigne', 'notes', 'commentaire'],
  specialite: ['specialite', 'type d entrainement'],
  groupe: ['groupe musculaire', 'groupe', 'muscle', 'muscle principal'],
  temps: ['temps', 'duree', 'time'],
  distance: ['distance', 'distance m', 'metres', 'm'],
  calories: ['calories', 'cal', 'kcal'],
  watts: ['watts', 'w', 'puissance'],
  // Séances fixes : bloc Force suivi par l'exercice ; onglet Bloc Force : boucle et séance de test
  blocforce: ['bloc force', 'bloc de force'],
  boucle: ['boucle', 'boucler', 'en boucle', 'le bloc boucle'],
  test1rm: ['test 1rm', 'test', 'test du 1rm', 'seance test'],
}

/** En-tête sans ses parenthèses : « Charge (kg) » → « charge » */
const headerKey = (text: string) => normalize(text.replace(/\([^)]*\)/g, ''))

function columnOf(header: string): Column | null {
  const key = headerKey(header)
  if (!key) return null
  for (const [col, aliases] of Object.entries(HEADER_ALIASES) as [Column, string[]][]) {
    if (aliases.includes(key)) return col
  }
  return null
}

export interface ImportIssue {
  /** Onglet du classeur (modèle à séances fixes) */
  sheet?: string
  /** Numéro de ligne dans le tableur (1 = première ligne) ; 0 = tout le fichier */
  row: number
  message: string
}

export interface ImportedExercise {
  /** Exercice de la bibliothèque ; null s'il est créé à l'import (voir newExercise) */
  exercise_id: string | null
  /** Nom de l'exercice (bibliothèque ou à créer) */
  name: string
  /** Exercice à créer, par son nom */
  newExercise: string | null
  specialty: Specialty
  target_sets: number
  rep_min: number
  rep_max: number | null
  target_weight_kg: number | null
  target_rpe: number | null
  set_plan: PlannedSet[] | null
  rest_sec: number
  notes: string | null
  superset_with_previous: boolean
  tempo: string | null
  /** Exercice Force sans séries dans les séances fixes (en attente du bloc Force) */
  noSets?: boolean
  /** Séances fixes : nom du bloc Force écrit dans la colonne « Bloc Force » */
  blockName?: string
  /** Index du bloc Force suivi dans `forceBlocks` */
  forceBlock?: number
}

export interface ImportedWorkout {
  name: string
  /** Index du bloc dans `blocks` ; null = cycle hors bloc */
  block: number | null
  week: number | null
  /** Place dans le cycle, ou dans la semaine du bloc */
  position: number
  exercises: ImportedExercise[]
  /** Ligne du tableur de chaque exercice */
  rows?: number[]
}

/** Plan Force d'un exercice de séance fixe pour une séance d'un bloc (`week` : numéro de séance) */
export interface ImportedForcePlan {
  block: number
  week: number
  /** Index de la séance fixe et de l'exercice dans `workouts` */
  workout: number
  exercise: number
  set_plan: PlannedSet[]
  notes: string | null
}

/** Bloc Force réutilisable lu dans l'onglet Bloc Force : un exercice et ses séances */
export interface ImportedForceBlock {
  name: string
  /** Exercice de la bibliothèque ; null s'il est créé à l'import (voir newExercise) */
  exercise_id: string | null
  exercise: string
  newExercise: string | null
  loops: boolean
  rest_sec: number
  steps: { set_plan: PlannedSet[]; notes: string | null; test_1rm: boolean }[]
  /** Ligne du tableur où commence le bloc */
  row: number
}

export interface ImportedBlock {
  name: string
  goal: BlockGoal
  weeks: number
  sessions_per_week: number
}

export interface ImportPlan {
  blocks: ImportedBlock[]
  workouts: ImportedWorkout[]
  /** Exercices absents de la bibliothèque, créés à l'import */
  newExercises: { name: string; muscle_group: MuscleGroup }[]
  /** Ancien modèle Bloc Force (par séance fixe et exercice) */
  forcePlans: ImportedForcePlan[]
  /** Blocs Force réutilisables (onglet Bloc Force) */
  forceBlocks: ImportedForceBlock[]
  errors: ImportIssue[]
}

// ---------------------------------------------------------------------------
// Lecture des valeurs
// ---------------------------------------------------------------------------

const DATE_LIKE = /^\d{1,4}[/.]\d{1,2}([/.]\d{2,4})?$|^\d{4}-\d{2}-\d{2}|^\d{5}(\.\d+)?$/

/** « 8 », « 8-10 », « 8 à 10 ». undefined : illisible. */
export function parseReps(input: string): { min: number; max: number | null } | undefined {
  const text = input.trim().toLowerCase()
  const m = /^(\d{1,3})(?:\s*(?:-|–|—|à|a)\s*(\d{1,3}))?$/.exec(text)
  if (!m) return undefined
  const min = Number(m[1])
  const max = m[2] ? Number(m[2]) : null
  if (min < 1 || min > 100 || (max !== null && (max < min || max > 100))) return undefined
  return { min, max: max === min ? null : max }
}

/** Repos en secondes : « 90 », « 90 s », « 1:30 », « 2 min », « 2'30 ». undefined : illisible. */
export function parseRest(input: string): number | undefined {
  const text = input.trim().toLowerCase().replace(/\s+/g, ' ')
  let m = /^(\d{1,2})\s*(?::|'|min|mn|m)\s*(\d{1,2})\s*(?:s|''|")?$/.exec(text)
  if (m) return Number(m[1]) * 60 + Number(m[2])
  m = /^(\d+(?:[.,]\d+)?)\s*(?:min|mn|m|')$/.exec(text)
  if (m) return Math.round(Number(m[1].replace(',', '.')) * 60)
  m = /^(\d+)\s*(?:s|sec|secondes?|")?$/.exec(text)
  if (m) return Number(m[1])
  return undefined
}

/** « 8 », « 7,5 », « @8 », « RPE 8 ». undefined : hors de 6 à 10 par demi-points. */
export function parseRpe(input: string): number | undefined {
  const value = parseDecimal(input.trim().toLowerCase().replace(/^(rpe|@)\s*/, ''))
  return value !== null && RPE_VALUES.includes(value as (typeof RPE_VALUES)[number]) ? value : undefined
}

/** « 10 », « 10 % », « -10% ». undefined : invalide. */
export function parsePercent(input: string): number | undefined {
  const value = parseDecimal(input.trim().replace(/^[-−–]\s*/, '').replace(/\s*%$/, ''))
  return isValidBackoffPct(value) ? value : undefined
}

/** % du 1RM : « 85 », « 85 % ». undefined : hors de 20 à 110. */
export function parsePct1rm(input: string): number | undefined {
  const value = parseDecimal(input.trim().replace(/\s*%$/, ''))
  return isValidPct1rm(value) ? value : undefined
}

/** Charge en kg : « 82,5 », « 82.5 kg ». undefined : invalide. */
export function parseLoad(input: string): number | undefined {
  const value = parseDecimal(input.trim().replace(/\s*kg$/i, ''))
  return value !== null && value <= 9999 ? value : undefined
}

const SET_KIND_ALIASES: Record<string, SetKind> = {
  serie: 'normal', normal: 'normal', normale: 'normal', travail: 'normal', 'serie de travail': 'normal',
  echauffement: 'warmup', echauf: 'warmup', warmup: 'warmup', 'warm up': 'warmup', w: 'warmup',
  'montee en gamme': 'ramp', 'montee en charge': 'ramp', montee: 'ramp', ramp: 'ramp', 'ramp up': 'ramp', approche: 'ramp', 'serie d approche': 'ramp',
  'top set': 'top', top: 'top', topset: 'top',
  'back off': 'backoff', backoff: 'backoff', 'back off set': 'backoff',
}

const SPECIALTY_ALIASES: Record<string, Specialty> = {
  force: 'force', powerlifting: 'force',
  bodybuilding: 'bodybuilding', musculation: 'bodybuilding', hypertrophie: 'bodybuilding', bb: 'bodybuilding',
  cardio: 'cardio',
}

function lookup<T extends string>(labels: Record<T, string>): Map<string, T> {
  const map = new Map<string, T>()
  for (const [key, label] of Object.entries(labels) as [T, string][]) {
    map.set(normalize(key), key)
    map.set(normalize(label), key)
  }
  return map
}

const GOALS = lookup(BLOCK_GOAL_LABELS)
const MUSCLES = lookup(MUSCLE_LABELS)
MUSCLES.set('ischios', 'ischios')
MUSCLES.set('pecs', 'pectoraux')
MUSCLES.set('abdos', 'abdominaux')
MUSCLES.set('epaule', 'epaules')

/** Distance d'édition, pour proposer l'exercice le plus proche */
function distance(a: string, b: string): number {
  const prev = Array.from({ length: b.length + 1 }, (_, i) => i)
  for (let i = 1; i <= a.length; i++) {
    let diag = prev[0]
    prev[0] = i
    for (let j = 1; j <= b.length; j++) {
      const tmp = prev[j]
      prev[j] = Math.min(prev[j] + 1, prev[j - 1] + 1, diag + (a[i - 1] === b[j - 1] ? 0 : 1))
      diag = tmp
    }
  }
  return prev[b.length]
}

/** Exercice de la bibliothèque le plus proche d'un nom inconnu (ou null s'il n'y en a pas d'assez proche) */
export function closestExercise(name: string, exercises: Pick<Exercise, 'name'>[]): string | null {
  const key = normalize(name)
  let best: { name: string; d: number } | null = null
  for (const e of exercises) {
    const other = normalize(e.name)
    const d = other.includes(key) || key.includes(other) ? 1 : distance(key, other)
    if (!best || d < best.d) best = { name: e.name, d }
  }
  return best && best.d <= Math.max(2, Math.floor(key.length / 4)) ? best.name : null
}

// ---------------------------------------------------------------------------
// Lecture du tableau
// ---------------------------------------------------------------------------

interface Row {
  number: number
  get: (col: Column) => string
}

/** Repère la ligne d'en-tête (celle qui contient « Exercice ») parmi les 10 premières. */
function findHeader(rows: string[][], required: Column[] = ['exercice', 'seance']): { index: number; columns: Map<Column, number> } | null {
  for (let i = 0; i < Math.min(rows.length, 10); i++) {
    const columns = new Map<Column, number>()
    rows[i].forEach((cell, j) => {
      const col = columnOf(cell)
      if (col && !columns.has(col)) columns.set(col, j)
    })
    if (required.every((c) => columns.has(c))) return { index: i, columns }
  }
  return null
}

/** Une ligne de séries : « 3 × 8-10 @ RPE 8 », top set, back-off… */
interface SetLine {
  row: number
  kind: SetKind
  count: number
  set: Omit<PlannedSet, 'kind'>
}

interface Draft {
  row: number
  exercise: ImportedExercise
  supersetLetter: string | null
  sets: SetLine[]
}

interface DraftWorkout {
  name: string
  block: number | null
  week: number | null
  drafts: Draft[]
}

/** Objectifs cardio d'un intervalle */
const CARDIO_COLUMNS: Column[] = ['temps', 'distance', 'calories', 'watts']

const SET_COLUMNS: Column[] = ['series', 'reps', 'charge', 'pct1rm', 'rpe', 'backoff', 'travail', 'type', 'tempo', ...CARDIO_COLUMNS]

/**
 * Lit les colonnes de séries d'une ligne. `required` : séries et reps obligatoires
 * (première ligne d'un exercice). `defaultRpe` : RPE des séries de travail sans RPE ni charge.
 */
function readSetLine(row: Row, cardio: boolean, required: boolean, fail: (m: string) => void, defaultRpe: number | null = null): SetLine {
  const typeCell = row.get('type')
  let kind: SetKind = 'normal'
  if (typeCell) {
    const k = SET_KIND_ALIASES[normalize(typeCell)]
    if (!k) fail(`Type de série « ${typeCell} » inconnu : ${['normal', 'warmup', 'ramp', 'top', 'backoff'].map((x) => SET_KIND_LABELS[x as SetKind]).join(', ')}.`)
    else kind = k
  }
  const pctCell = row.get('backoff')
  let pct: number | null = null
  if (pctCell) {
    const p = parsePercent(pctCell)
    if (p === undefined) fail(`Back-off « ${pctCell} » invalide : un pourcentage entre 0 et 100 (ex. 10).`)
    else {
      pct = p
      if (!typeCell) kind = 'backoff'
      else if (kind !== 'backoff') fail('Le back-off en % ne s’applique qu’à une série de type « Back-off ».')
    }
  }
  const workCell = row.get('travail')
  let workPct: number | null = null
  if (workCell && !cardio) {
    const p = parseDecimal(workCell.trim().replace(/\s*%$/, ''))
    if (!isValidWorkPct(p)) fail(`% travail « ${workCell} » invalide : un pourcentage de 5 à 100 (ex. 60).`)
    else {
      workPct = p
      if (!typeCell) kind = 'warmup'
      else if (!isPrepKind(kind)) fail('Le % de la charge de travail ne s’applique qu’à une série « Échauffement » ou « Montée en gamme ».')
    }
  }

  const seriesCell = row.get('series')
  let count = 1
  if (seriesCell) {
    const n = Number(seriesCell)
    if (!Number.isInteger(n) || n < 1 || n > 20) fail(`Séries « ${seriesCell} » invalide : un nombre de 1 à 20.`)
    else count = n
  } else if (required && kind === 'normal' && !cardio) {
    // Cardio : un seul intervalle par défaut (ex. 20 min de course)
    fail('Nombre de séries manquant.')
  }

  if (cardio) return readCardioLine(row, kind, count, fail)
  if (CARDIO_COLUMNS.some((c) => row.get(c))) fail('Temps, Distance, Calories et Watts sont réservés aux exercices Cardio (colonne Spécialité).')

  const repsCell = row.get('reps')
  let reps: { min: number; max: number | null } = { min: 1, max: null }
  if (!repsCell) fail('Répétitions manquantes (ex. 8 ou 8-10).')
  else {
    const r = parseReps(repsCell)
    if (r) reps = r
    else if (DATE_LIKE.test(repsCell)) fail(`Répétitions « ${repsCell} » : le tableur a transformé la fourchette en date. Passe la colonne Reps en « Texte brut » (Format > Nombre > Texte brut) et retape la valeur.`)
    else fail(`Répétitions « ${repsCell} » illisibles : un nombre (8) ou une fourchette (8-10).`)
  }

  const loadCell = row.get('charge')
  let load: number | null = null
  if (loadCell && !cardio) {
    const l = parseLoad(loadCell)
    if (l === undefined) fail(`Charge « ${loadCell} » invalide : un nombre en kg (ex. 82,5).`)
    else if (pct === null && workPct === null) load = l
  }

  const intensityCell = row.get('pct1rm')
  let pct1rm: number | null = null
  if (intensityCell && !cardio) {
    const v = parsePct1rm(intensityCell)
    if (v === undefined) fail(`% du 1RM « ${intensityCell} » invalide : un pourcentage de 20 à 110 (ex. 85).`)
    else if (pct === null && workPct === null && load === null) pct1rm = v
  }

  const rpeCell = row.get('rpe')
  let rpe: number | null = null
  if (rpeCell && !cardio) {
    const r = parseRpe(rpeCell)
    if (r === undefined) fail(`RPE « ${rpeCell} » invalide : de 6 à 10, par demi-points (7,5).`)
    else rpe = r
  } else if (!cardio && defaultRpe !== null && !isPrepKind(kind) && pct1rm === null) {
    rpe = defaultRpe
  }

  const tempoCell = row.get('tempo')
  let tempo: string | null = null
  if (tempoCell && !cardio) {
    const t = parseTempo(tempoCell)
    if (t === undefined) fail(`Tempo « ${tempoCell} » invalide : 4 temps séparés par des tirets (ex. 3-1-X-0).`)
    else tempo = t
  }

  return {
    row: row.number, kind, count,
    set: {
      rep_min: reps.min, rep_max: reps.max, target_rpe: rpe, target_weight_kg: load, tempo,
      backoff_pct: kind === 'backoff' ? pct : null, pct_1rm: pct1rm, work_pct: isPrepKind(kind) ? workPct : null,
    },
  }
}

/**
 * Intervalles cardio : objectifs en Temps, Distance (m), Calories et Watts (au moins un).
 * Les anciens modèles donnent des minutes dans la colonne Reps.
 */
function readCardioLine(row: Row, kind: SetKind, count: number, fail: (m: string) => void): SetLine {
  if (kind === 'top' || kind === 'backoff' || kind === 'ramp') fail(`Type de série « ${SET_KIND_LABELS[kind]} » : en cardio, seulement Série ou Échauffement.`)
  let time = row.get('temps')
  const repsCell = row.get('reps')
  if (!time && repsCell && !CARDIO_COLUMNS.some((c) => row.get(c))) {
    // Ancien modèle : minutes dans la colonne Reps
    if (/^\d+(?:[.,]\d+)?$/.test(repsCell.trim())) time = `${repsCell.trim()} min`
    else fail(`Reps « ${repsCell} » : en cardio, indique les minutes dans Temps (ex. 20 min ou 1:30).`)
  }
  const t = parseCardioFields({ time, distance: row.get('distance'), calories: row.get('calories'), watts: row.get('watts') })
  if (typeof t === 'string') {
    fail(`Cardio : ${t} (colonnes Temps, Distance (m), Calories, Watts).`)
    return { row: row.number, kind: 'normal', count, set: { rep_min: 1, rep_max: null, target_rpe: null, target_weight_kg: null, tempo: null } }
  }
  return {
    row: row.number, kind: kind === 'warmup' ? 'warmup' : 'normal', count,
    set: { rep_min: cardioMinutes(t), rep_max: null, target_rpe: null, target_weight_kg: null, tempo: null, backoff_pct: null, pct_1rm: null, ...t },
  }
}

/** Les séries d'une suite de lignes, vérifiées (20 au plus, back-off après sa référence). null : erreur. */
function expandSets(lines: SetLine[], label: string, errors: ImportIssue[], sheet: string | undefined): PlannedSet[] | null {
  const plan: PlannedSet[] = lines.flatMap((s) => Array.from({ length: s.count }, () => ({ kind: s.kind, ...s.set })))
  if (plan.length > 20) {
    errors.push({ sheet, row: lines[0].row, message: `${label} : ${plan.length} séries, 20 au plus par exercice.` })
    return null
  }
  const kinds = plan.map((p) => p.kind)
  let at = 0
  let ok = true
  for (const s of lines) {
    if (s.kind === 'backoff' && s.set.backoff_pct != null && backoffReference(kinds, at) === null) {
      errors.push({ sheet, row: s.row, message: 'Un back-off en % doit venir après une top set (ou une série de travail) du même exercice, qui sert de référence.' })
      ok = false
    }
    if (s.set.work_pct != null && workReference(kinds, at + s.count - 1) === null) {
      errors.push({ sheet, row: s.row, message: 'Un échauffement ou une montée en gamme en % doit venir avant une série de travail du même exercice, dont il prend un pourcentage de la charge.' })
      ok = false
    }
    at += s.count
  }
  return ok ? plan : null
}

function rowsOf(rows: string[][], header: { index: number; columns: Map<Column, number> }) {
  const result: Row[] = []
  for (let i = header.index + 1; i < rows.length; i++) {
    const cells = rows[i]
    if (cells.every((c) => !c || !c.trim())) continue
    result.push({
      number: i + 1,
      get: (col) => {
        const j = header.columns.get(col)
        return j === undefined ? '' : (cells[j] ?? '').trim()
      },
    })
  }
  return result
}

interface ParseOptions {
  /** Onglet lu, pour situer les erreurs */
  sheet?: string
  /** Modèle à séances fixes : RPE 10 par défaut en bodybuilding, exercices Force sans séries acceptés */
  fixed?: boolean
}

/**
 * Lit un onglet de programme (cellules en texte, en-tête repéré dans les 10 premières lignes).
 * Onglet « Programme » (blocs et semaines facultatifs) ou « Séances fixes » (options.fixed).
 * `exercises` : bibliothèque, pour retrouver les exercices par leur nom.
 */
export function parseProgramSheet(rows: string[][], exercises: (Pick<Exercise, 'id' | 'name'> & Partial<Pick<Exercise, 'muscle_group'>>)[], options: ParseOptions = {}): ImportPlan {
  const { sheet, fixed = false } = options
  const errors: ImportIssue[] = []
  const plan: ImportPlan = { blocks: [], workouts: [], newExercises: [], forcePlans: [], forceBlocks: [], errors }
  const header = findHeader(rows)
  if (!header) {
    errors.push({ sheet, row: 0, message: `En-tête introuvable : la feuille doit avoir une ligne avec au moins les colonnes « Séance » et « Exercice » (modèle Praug). Vérifie que tu as ouvert l’onglet « ${fixed ? 'Séances fixes' : 'Programme'} ».` })
    return plan
  }

  const library = new Map(exercises.map((e) => [normalize(e.name), e]))
  const created = new Map<string, { name: string; muscle_group: MuscleGroup }>()
  const blockIndex = new Map<string, number>()
  const blockGoalSet = new Set<number>()
  const workouts = new Map<string, DraftWorkout>()
  const order: DraftWorkout[] = []

  // Valeurs reprises de la ligne du dessus
  let bloc = ''
  let week: number | null = null
  let seance = ''
  let current: Draft | null = null
  let currentWorkout: DraftWorkout | null = null

  for (const row of rowsOf(rows, header)) {
    const fail = (message: string) => errors.push({ sheet, row: row.number, message })

    // Bloc et semaine (onglet Programme seulement)
    const blocCell = fixed ? '' : row.get('bloc')
    if (blocCell && blocCell !== bloc) {
      bloc = blocCell
      week = null
    }
    let block: number | null = null
    if (bloc) {
      block = readBlock(plan, blockIndex, blockGoalSet, bloc, row, fail)
      const w = readWeek(row, fail)
      if (w !== null) week = w
      if (week === null) week = 1
    } else if (!fixed && row.get('semaine')) {
      fail('Une semaine est indiquée sans bloc : renseigne la colonne « Bloc » (ou vide la semaine pour un cycle simple).')
    }

    // Séance
    const seanceCell = row.get('seance')
    if (seanceCell) seance = seanceCell
    if (!seance) {
      fail('Séance manquante : donne un nom à la séance (ex. « Push » ou « Jour 1 »).')
      continue
    }
    const workoutKey = `${block ?? ''}|${block === null ? '' : week}|${normalize(seance)}`
    let workout = workouts.get(workoutKey)
    if (!workout) {
      workout = { name: seance, block, week: block === null ? null : week, drafts: [] }
      workouts.set(workoutKey, workout)
      order.push(workout)
    }
    if (workout !== currentWorkout) current = null
    currentWorkout = workout

    const exerciseCell = row.get('exercice')
    const hasSetData = SET_COLUMNS.some((c) => row.get(c))
    if (!exerciseCell) {
      if (!hasSetData) continue
      if (!current) {
        fail('Exercice manquant : une ligne sans exercice ajoute des séries à l’exercice du dessus, dans la même séance.')
        continue
      }
    } else {
      // Nouvel exercice
      const found = library.get(normalize(exerciseCell))
      let exerciseId: string | null = found?.id ?? null
      let name = found?.name ?? exerciseCell
      let newExercise: string | null = null
      if (!found) {
        const groupCell = row.get('groupe')
        const pending = created.get(normalize(exerciseCell))
        if (pending) {
          name = pending.name
          newExercise = pending.name
        } else if (groupCell) {
          const muscle = MUSCLES.get(normalize(groupCell))
          if (!muscle) fail(`Groupe musculaire « ${groupCell} » inconnu. Choisis parmi : ${Object.values(MUSCLE_LABELS).join(', ')}.`)
          else {
            created.set(normalize(exerciseCell), { name: exerciseCell, muscle_group: muscle })
            newExercise = exerciseCell
          }
        } else {
          const near = closestExercise(exerciseCell, exercises)
          fail(`Exercice « ${exerciseCell} » absent de la bibliothèque.${near ? ` Voulais-tu dire « ${near} » ?` : ''} Pour le créer à l’import, indique son groupe musculaire.`)
        }
        exerciseId = null
      }

      const specialtyCell = row.get('specialite')
      // Sans spécialité : Cardio pour un exercice du groupe Cardio, Bodybuilding sinon
      const muscle = found?.muscle_group ?? created.get(normalize(exerciseCell))?.muscle_group
      let specialty: Specialty = muscle === 'cardio' ? 'cardio' : 'bodybuilding'
      if (specialtyCell) {
        const sp = SPECIALTY_ALIASES[normalize(specialtyCell)]
        if (!sp) fail(`Spécialité « ${specialtyCell} » inconnue : ${Object.values(SPECIALTY_LABELS).join(', ')}.`)
        else specialty = sp
      }
      // Séances fixes : un exercice qui suit un bloc Force est un exercice Force
      let blockName = fixed ? row.get('blocforce') : ''
      if (blockName && specialty === 'cardio') {
        fail(`« ${name} » est un exercice cardio : il ne peut pas suivre un bloc Force.`)
        blockName = ''
      } else if (blockName) specialty = 'force'

      const restCell = row.get('repos')
      let rest = specialty === 'force' ? 180 : 90
      if (restCell) {
        const r = parseRest(restCell)
        if (r === undefined || r > 900) fail(`Repos « ${restCell} » invalide : en secondes (90), ou 1:30, ou 2 min ; 15 minutes au plus.`)
        else rest = r
      }

      const ssCell = row.get('superset')
      let letter: string | null = null
      let linkPrevious = false
      if (ssCell) {
        const m = /^([a-z])\s*\d*$/i.exec(ssCell)
        if (m) letter = m[1].toUpperCase()
        else if (['oui', 'x', '1', 'true', 'vrai'].includes(normalize(ssCell))) linkPrevious = true
        else fail(`Superset « ${ssCell} » invalide : une lettre (A, B… ou A1, A2…) commune aux exercices enchaînés.`)
      }
      const previous = workout.drafts.at(-1)
      const superset = workout.drafts.length > 0
        && (linkPrevious || (letter !== null && previous?.supersetLetter === letter))
      if (linkPrevious && previous) letter = previous.supersetLetter ?? `#${workout.drafts.length}`

      current = {
        row: row.number,
        supersetLetter: letter,
        sets: [],
        exercise: {
          exercise_id: exerciseId, name, newExercise, specialty,
          target_sets: 1, rep_min: 1, rep_max: null, target_weight_kg: null, target_rpe: null, set_plan: null,
          rest_sec: rest, notes: row.get('consignes') || null, superset_with_previous: superset, tempo: null,
          ...(blockName ? { blockName } : {}),
        },
      }
      workout.drafts.push(current)
      // Séances fixes : un exercice Force peut n'avoir ses séries que dans l'onglet Bloc Force
      if (fixed && specialty === 'force' && !hasSetData) continue
    }
    const draft = current!
    if (exerciseCell === '' && row.get('consignes')) {
      draft.exercise.notes = [draft.exercise.notes, row.get('consignes')].filter(Boolean).join('\n')
    }
    const cardio = draft.exercise.specialty === 'cardio'
    const defaultRpe = fixed && draft.exercise.specialty === 'bodybuilding' ? 10 : null
    draft.sets.push(readSetLine(row, cardio, Boolean(exerciseCell), fail, defaultRpe))
  }

  // Exercices : séries identiques, ou plan série par série
  for (const w of order) {
    for (const d of w.drafts) finishExercise(d, errors, sheet)
  }

  // Séances et blocs
  const perWeek = new Map<string, number>()
  let loose = 0
  for (const w of order) {
    if (w.drafts.length === 0) continue
    let position: number
    if (w.block === null) position = loose++
    else {
      const key = `${w.block}|${w.week}`
      position = perWeek.get(key) ?? 0
      perWeek.set(key, position + 1)
      const b = plan.blocks[w.block]
      b.weeks = Math.max(b.weeks, w.week!)
      b.sessions_per_week = Math.min(14, Math.max(b.sessions_per_week, position + 1))
    }
    plan.workouts.push({
      name: w.name, block: w.block, week: w.week, position, exercises: w.drafts.map((d) => d.exercise), rows: w.drafts.map((d) => d.row),
    })
  }
  plan.newExercises = [...created.values()]
  if (plan.workouts.length === 0 && errors.length === 0) errors.push({ sheet, row: 0, message: 'Aucun exercice trouvé sous l’en-tête.' })
  errors.sort((a, b) => a.row - b.row)
  return plan
}

function readBlock(plan: ImportPlan, blockIndex: Map<string, number>, goalSet: Set<number>, name: string, row: Row, fail: (m: string) => void): number {
  const key = normalize(name)
  if (!blockIndex.has(key)) {
    blockIndex.set(key, plan.blocks.length)
    plan.blocks.push({ name, goal: 'autre', weeks: 1, sessions_per_week: 1 })
  }
  const block = blockIndex.get(key)!
  const goalCell = row.get('objectif')
  if (goalCell) {
    const goal = GOALS.get(normalize(goalCell))
    if (!goal) fail(`Objectif « ${goalCell} » inconnu. Choisis parmi : ${BLOCK_GOALS.map((g) => BLOCK_GOAL_LABELS[g]).join(', ')}.`)
    else if (!goalSet.has(block)) {
      plan.blocks[block].goal = goal
      goalSet.add(block)
    }
  }
  return block
}

function readWeek(row: Row, fail: (m: string) => void, label = 'Semaine', max = 26): number | null {
  const weekCell = row.get('semaine')
  if (!weekCell) return null
  const n = Number(weekCell.replace(/^(semaine|sem|séance|seance|n°|no|s)\s*/i, ''))
  if (!Number.isInteger(n) || n < 1 || n > max) {
    fail(`${label} « ${weekCell} » invalide : un nombre de 1 à ${max}.`)
    return null
  }
  return n
}

function finishExercise(d: Draft, errors: ImportIssue[], sheet: string | undefined) {
  const e = d.exercise
  // Exercice Force sans séries : son réglage de base viendra du bloc Force
  if (d.sets.length === 0) {
    e.noSets = true
    return
  }
  const simple = d.sets.length === 1 && d.sets[0].kind === 'normal'
  const first = d.sets[0].set
  // Cardio : les objectifs n'existent que dans le plan, toujours enregistré
  if (simple && first.pct_1rm == null && e.specialty !== 'cardio') {
    Object.assign(e, {
      target_sets: d.sets[0].count, rep_min: first.rep_min, rep_max: first.rep_max,
      target_weight_kg: first.target_weight_kg, target_rpe: first.target_rpe, tempo: first.tempo ?? null, set_plan: null,
    })
    return
  }
  const plan = expandSets(d.sets, e.name, errors, sheet)
  // Les champs communs reprennent la première série de travail (comme l'éditeur)
  if (plan) Object.assign(e, { ...planSummary(plan), set_plan: plan })
}

/**
 * Onglet « Bloc Force » : pour chaque bloc et chaque séance (n° 1, 2, 3…), les séries des exercices Force
 * des séances fixes (retrouvés par séance et exercice). Complète `plan` (blocs et plans Force).
 */
export function parseForceSheet(rows: string[][], plan: ImportPlan, exercises: Pick<Exercise, 'id' | 'name'>[], sheet = 'Bloc Force') {
  const { errors } = plan
  const header = findHeader(rows)
  if (!header) {
    errors.push({ sheet, row: 0, message: 'En-tête introuvable : l’onglet doit avoir les colonnes « Bloc », « N° séance », « Séance » et « Exercice ».' })
    return
  }
  const library = new Map(exercises.map((e) => [normalize(e.name), e.name]))
  const blockIndex = new Map<string, number>()
  const goalSet = new Set<number>()
  interface Entry { block: number; week: number; workout: number; exercise: number; lines: SetLine[]; notes: string[]; row: number }
  const entries = new Map<string, Entry>()
  let bloc = ''
  let week: number | null = null
  let seance = ''
  let current: Entry | null = null

  for (const row of rowsOf(rows, header)) {
    const fail = (message: string) => errors.push({ sheet, row: row.number, message })
    const blocCell = row.get('bloc')
    if (blocCell && blocCell !== bloc) {
      bloc = blocCell
      week = null
      current = null
    }
    if (!bloc) {
      fail('Bloc manquant : donne un nom au bloc (ex. « Force 1 »).')
      continue
    }
    const block = readBlock(plan, blockIndex, goalSet, bloc, row, fail)
    const w = readWeek(row, fail, 'N° séance')
    if (w !== null && w !== week) {
      week = w
      current = null
    }
    if (week === null) week = 1
    const seanceCell = row.get('seance')
    if (seanceCell && normalize(seanceCell) !== normalize(seance)) {
      seance = seanceCell
      current = null
    }

    const exerciseCell = row.get('exercice')
    if (exerciseCell) {
      if (!seance) {
        fail('Séance manquante : indique la séance fixe où se fait l’exercice.')
        continue
      }
      const workout = plan.workouts.findIndex((x) => x.block === null && normalize(x.name) === normalize(seance))
      if (workout < 0) {
        fail(`Séance « ${seance} » absente de l’onglet Séances fixes.`)
        current = null
        continue
      }
      const target = normalize(library.get(normalize(exerciseCell)) ?? exerciseCell)
      const exercise = plan.workouts[workout].exercises.findIndex((x) => normalize(x.name) === target)
      if (exercise < 0) {
        fail(`« ${exerciseCell} » n’est pas dans la séance « ${plan.workouts[workout].name} » (onglet Séances fixes).`)
        current = null
        continue
      }
      const item = plan.workouts[workout].exercises[exercise]
      if (item.specialty === 'cardio') {
        fail(`« ${item.name} » est un exercice cardio : il ne peut pas suivre un bloc Force.`)
        current = null
        continue
      }
      // Un exercice programmé en bloc Force est un exercice Force
      item.specialty = 'force'
      const key = `${block}|${week}|${workout}|${exercise}`
      current = entries.get(key) ?? null
      if (!current) {
        current = { block, week, workout, exercise, lines: [], notes: [], row: row.number }
        entries.set(key, current)
      }
    } else if (!current) {
      if (SET_COLUMNS.some((c) => row.get(c))) fail('Exercice manquant : une ligne sans exercice ajoute des séries à l’exercice du dessus, dans la même séance.')
      continue
    }
    if (row.get('consignes')) current.notes.push(row.get('consignes'))
    if (!SET_COLUMNS.some((c) => row.get(c))) continue
    current.lines.push(readSetLine(row, false, Boolean(exerciseCell), fail))
  }

  for (const e of entries.values()) {
    const item = plan.workouts[e.workout].exercises[e.exercise]
    if (e.lines.length === 0) {
      errors.push({ sheet, row: e.row, message: `${item.name}, séance n° ${e.week} : aucune série.` })
      continue
    }
    const sets = expandSets(e.lines, item.name, errors, sheet)
    if (sets) plan.forcePlans.push({ block: e.block, week: e.week, workout: e.workout, exercise: e.exercise, set_plan: sets, notes: e.notes.join('\n') || null })
  }
  for (const b of plan.blocks) {
    b.weeks = Math.max(b.weeks, ...plan.forcePlans.filter((f) => plan.blocks[f.block] === b).map((f) => f.week))
    b.sessions_per_week = Math.max(1, Math.min(14, plan.workouts.length))
  }
}

const YES = ['oui', 'x', '1', 'true', 'vrai', 'yes', 'o']
const NO = ['non', '0', 'false', 'faux', 'no', 'n']

/** Oui / Non d'une cellule ; undefined : vide ou illisible (erreur signalée) */
function readYesNo(cell: string, label: string, fail: (m: string) => void): boolean | undefined {
  if (!cell) return undefined
  const key = normalize(cell)
  if (YES.includes(key)) return true
  if (NO.includes(key)) return false
  fail(`${label} « ${cell} » invalide : Oui ou Non.`)
  return undefined
}

/**
 * Onglet « Bloc Force » : des blocs Force réutilisables. Chaque bloc porte sur un exercice,
 * ses séances sont numérotées (N° séance 1, 2, 3…) ; Boucle = Oui pour repartir de la séance 1
 * après la dernière ; Test 1RM = Oui sur la séance de test.
 */
export function parseForceBlocksSheet(rows: string[][], plan: ImportPlan, exercises: Pick<Exercise, 'id' | 'name'>[], sheet = 'Bloc Force') {
  const { errors } = plan
  const header = findHeader(rows, ['bloc', 'exercice'])
  if (!header) {
    errors.push({ sheet, row: 0, message: 'En-tête introuvable : l’onglet doit avoir les colonnes « Bloc », « Exercice » et « N° séance ».' })
    return
  }
  const library = new Map(exercises.map((e) => [normalize(e.name), e]))
  const created = new Map(plan.newExercises.map((e) => [normalize(e.name), e.name]))
  interface Step { lines: SetLine[]; notes: string[]; test: boolean; row: number }
  interface Draft { block: ImportedForceBlock; steps: Map<number, Step>; valid: boolean }
  const drafts = new Map<string, Draft>()
  let current: Draft | null = null
  let step: Step | null = null

  for (const row of rowsOf(rows, header)) {
    const fail = (message: string) => errors.push({ sheet, row: row.number, message })
    const blocCell = row.get('bloc')
    if (blocCell && normalize(blocCell) !== normalize(current?.block.name ?? '')) {
      current = drafts.get(normalize(blocCell)) ?? null
      step = null
      if (!current) {
        const name = blocCell.slice(0, 80)
        current = { valid: true, steps: new Map(), block: { name, exercise_id: null, exercise: '', newExercise: null, loops: false, rest_sec: 180, steps: [], row: row.number } }
        drafts.set(normalize(blocCell), current)
      }
    }
    if (!current) {
      fail('Bloc manquant : donne un nom au bloc (ex. « Squat 7 séances »).')
      continue
    }
    const block = current.block

    const exerciseCell = row.get('exercice')
    if (exerciseCell) {
      const found = library.get(normalize(exerciseCell))
      const name = found?.name ?? created.get(normalize(exerciseCell))
      if (!name) {
        const near = closestExercise(exerciseCell, exercises)
        fail(`Exercice « ${exerciseCell} » absent de la bibliothèque.${near ? ` Voulais-tu dire « ${near} » ?` : ''}`)
        current.valid = false
      } else if (!block.exercise) {
        Object.assign(block, { exercise: name, exercise_id: found?.id ?? null, newExercise: found ? null : name })
      } else if (normalize(block.exercise) !== normalize(name)) {
        fail(`Le bloc « ${block.name} » porte déjà sur ${block.exercise} : un bloc Force suit un seul exercice.`)
      }
    }
    const loops = readYesNo(row.get('boucle'), 'Boucle', fail)
    if (loops !== undefined) block.loops = loops
    const restCell = row.get('repos')
    if (restCell) {
      const r = parseRest(restCell)
      if (r === undefined || r > 900) fail(`Repos « ${restCell} » invalide : en secondes (180), ou 3 min ; 15 minutes au plus.`)
      else block.rest_sec = r
    }

    const n = readWeek(row, fail, 'N° séance', 60)
    if (n !== null) {
      step = current.steps.get(n) ?? null
      if (!step) {
        step = { lines: [], notes: [], test: false, row: row.number }
        current.steps.set(n, step)
      }
    } else if (!step && SET_COLUMNS.some((c) => row.get(c))) {
      // Première ligne du bloc sans numéro : séance 1
      step = { lines: [], notes: [], test: false, row: row.number }
      current.steps.set(1, step)
    }
    if (!step) continue
    if (readYesNo(row.get('test1rm'), 'Test 1RM', fail)) step.test = true
    if (row.get('consignes')) step.notes.push(row.get('consignes'))
    if (SET_COLUMNS.some((c) => row.get(c))) step.lines.push(readSetLine(row, false, step.lines.length === 0, fail))
  }

  for (const { block, steps, valid } of drafts.values()) {
    if (!block.exercise) {
      if (valid) errors.push({ sheet, row: block.row, message: `Bloc « ${block.name} » : indique son exercice (colonne Exercice).` })
      continue
    }
    const numbers = [...steps.keys()].sort((a, b) => a - b)
    const missing = numbers.length ? Array.from({ length: numbers.at(-1)! }, (_, i) => i + 1).filter((k) => !steps.has(k)) : []
    if (numbers.length === 0) {
      errors.push({ sheet, row: block.row, message: `Bloc « ${block.name} » : aucune séance.` })
      continue
    }
    if (missing.length) {
      errors.push({ sheet, row: block.row, message: `Bloc « ${block.name} » : séance n° ${missing.join(', ')} manquante (les séances se suivent : 1, 2, 3…).` })
      continue
    }
    let ok = true
    for (const k of numbers) {
      const st = steps.get(k)!
      if (st.lines.length === 0) {
        errors.push({ sheet, row: st.row, message: `${block.name}, séance n° ${k} : aucune série.` })
        ok = false
        continue
      }
      const sets = expandSets(st.lines, `${block.name}, séance n° ${k}`, errors, sheet)
      if (!sets) ok = false
      else block.steps.push({ set_plan: sets, notes: st.notes.join('\n') || null, test_1rm: st.test })
    }
    if (ok && valid) plan.forceBlocks.push(block)
  }
}

/** Séances fixes : relie chaque exercice de la colonne « Bloc Force » à son bloc. */
function linkForceBlocks(plan: ImportPlan, sheet: string) {
  const byName = new Map(plan.forceBlocks.map((b, i) => [normalize(b.name), i]))
  plan.workouts.forEach((w) => w.exercises.forEach((e, j) => {
    const name = e.blockName
    if (!name) return
    const row = w.rows?.[j] ?? 0
    const index = byName.get(normalize(name))
    delete e.blockName
    if (index === undefined) {
      delete e.noSets
      plan.errors.push({ sheet, row, message: `Bloc Force « ${name} » absent de l’onglet Bloc Force (ou en erreur).` })
      return
    }
    const block = plan.forceBlocks[index]
    if (normalize(block.exercise) !== normalize(e.name)) {
      delete e.noSets
      plan.errors.push({ sheet, row, message: `Le bloc « ${block.name} » porte sur ${block.exercise}, pas sur ${e.name}.` })
      return
    }
    // Réglage de base = première séance du bloc ; repos du bloc
    Object.assign(e, { ...planSummary(block.steps[0].set_plan), set_plan: block.steps[0].set_plan, rest_sec: block.rest_sec, forceBlock: index })
    delete e.noSets
  }))
}

/**
 * Lit un classeur : modèle à séances fixes (onglets « Séances fixes » et « Bloc Force »),
 * sinon l'onglet « Programme » (ou le premier onglet).
 */
export function parseWorkbook(sheets: { name: string; rows: string[][] }[], exercises: Pick<Exercise, 'id' | 'name'>[]): ImportPlan {
  const find = (name: string) => sheets.find((s) => normalize(s.name) === name)
  const fixedSheet = find('seances fixes')
  if (!fixedSheet) {
    const sheet = find('programme') ?? sheets[0]
    if (!sheet) return { blocks: [], workouts: [], newExercises: [], forcePlans: [], forceBlocks: [], errors: [{ row: 0, message: 'Le classeur ne contient aucune feuille.' }] }
    return parseProgramSheet(sheet.rows, exercises)
  }
  const plan = parseProgramSheet(fixedSheet.rows, exercises, { sheet: fixedSheet.name, fixed: true })
  const forceSheet = find('bloc force')
  // Ancien modèle : l'onglet Bloc Force nomme la séance fixe de chaque exercice (colonne Séance)
  const legacy = forceSheet && findHeader(forceSheet.rows) !== null
  if (forceSheet && legacy && plan.workouts.length > 0) parseForceSheet(forceSheet.rows, plan, exercises, forceSheet.name)
  if (forceSheet && !legacy) parseForceBlocksSheet(forceSheet.rows, plan, exercises, forceSheet.name)
  linkForceBlocks(plan, fixedSheet.name)

  // Exercice Force sans séries dans les séances fixes : son réglage de base = sa première séance de bloc
  plan.workouts.forEach((w, i) => w.exercises.forEach((e, j) => {
    if (!e.noSets) return
    const first = plan.forcePlans.filter((f) => f.workout === i && f.exercise === j)
      .sort((a, b) => a.block - b.block || a.week - b.week)[0]
    if (first) {
      Object.assign(e, { ...planSummary(first.set_plan), set_plan: first.set_plan })
      delete e.noSets
    } else plan.errors.push({ sheet: fixedSheet.name, row: w.rows?.[j] ?? 0, message: `${e.name} est un exercice Force sans séries : détaille ses séries ici, ou indique son bloc dans la colonne Bloc Force.` })
  }))
  plan.errors.sort((a, b) => (a.sheet === b.sheet ? 0 : a.sheet === fixedSheet.name ? -1 : 1) || a.row - b.row)
  return plan
}

// ---------------------------------------------------------------------------
// Fichiers : CSV et lien Google Sheets
// ---------------------------------------------------------------------------

/** Lit un CSV (virgule, point-virgule ou tabulation, guillemets à la RFC 4180). */
export function parseCsv(text: string): string[][] {
  const clean = text.replace(/^﻿/, '')
  const firstLine = clean.slice(0, clean.search(/\r?\n|$/))
  const counts = [',', ';', '\t'].map((sep) => [sep, firstLine.split(sep).length] as const)
  const sep = counts.reduce((a, b) => (b[1] > a[1] ? b : a))[0]
  const rows: string[][] = []
  let row: string[] = []
  let cell = ''
  let quoted = false
  for (let i = 0; i < clean.length; i++) {
    const c = clean[i]
    if (quoted) {
      if (c === '"' && clean[i + 1] === '"') { cell += '"'; i++ }
      else if (c === '"') quoted = false
      else cell += c
    } else if (c === '"' && cell === '') quoted = true
    else if (c === sep) { row.push(cell); cell = '' }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && clean[i + 1] === '\n') i++
      row.push(cell); rows.push(row); row = []; cell = ''
    } else cell += c
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row) }
  return rows
}

/**
 * Adresse d'export Excel (.xlsx, tous les onglets) d'un lien Google Sheets : lien de partage
 * ou lien « Publier sur le Web ». null : ce n'est pas un lien Google Sheets.
 */
export function googleSheetExportUrl(link: string): string | null {
  let url: URL
  try {
    url = new URL(link.trim())
  } catch {
    return null
  }
  if (url.hostname !== 'docs.google.com') return null
  const published = /^\/spreadsheets\/d\/e\/([\w-]+)/.exec(url.pathname)
  if (published) return `https://docs.google.com/spreadsheets/d/e/${published[1]}/pub?output=xlsx`
  const shared = /^\/spreadsheets\/d\/([\w-]+)/.exec(url.pathname)
  if (shared) return `https://docs.google.com/spreadsheets/d/${shared[1]}/export?format=xlsx`
  return null
}

/** Résumé des séries d'un exercice importé : « 2 × 8, 40 kg (échauffement) · 1 × 5 @ RPE 8 (top set) · 3 × 8, −10 % (back-off) » */
export function setsSummary(e: Pick<ImportedExercise, 'set_plan' | 'target_sets' | 'rep_min' | 'rep_max' | 'target_rpe' | 'target_weight_kg' | 'tempo' | 'specialty'>): string {
  const sets: PlannedSet[] = e.set_plan ?? [{
    kind: 'normal', rep_min: e.rep_min, rep_max: e.rep_max, target_rpe: e.target_rpe, target_weight_kg: e.target_weight_kg, tempo: e.tempo,
  }]
  const count = e.set_plan ? 1 : e.target_sets
  const parts: { text: string; n: number }[] = []
  for (const s of sets) {
    let text = describeSet(s, e.specialty, null)
    if (s.tempo && e.specialty !== 'cardio') text += `, tempo ${s.tempo}`
    if (s.kind !== 'normal') text += ` (${SET_KIND_LABELS[s.kind].toLowerCase()})`
    const last = parts.at(-1)
    if (last?.text === text) last.n += count
    else parts.push({ text, n: count })
  }
  return parts.map((p) => `${p.n} × ${p.text}`).join(' · ')
}
