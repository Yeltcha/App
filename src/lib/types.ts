import type { PlannedSet, SetKind } from './setPlan'
import type { Grip, GripWidth } from './grips'


export type MuscleGroup =
  | 'pectoraux' | 'dos' | 'trapezes' | 'lombaires' | 'epaules' | 'biceps' | 'triceps' | 'avant_bras'
  | 'quadriceps' | 'ischios' | 'fessiers' | 'adducteurs' | 'abducteurs' | 'mollets'
  | 'abdominaux' | 'obliques' | 'cardio' | 'corps_entier'

export const MUSCLE_LABELS: Record<MuscleGroup, string> = {
  pectoraux: 'Pectoraux',
  dos: 'Dos',
  trapezes: 'Trapèzes',
  lombaires: 'Lombaires',
  epaules: 'Épaules',
  biceps: 'Biceps',
  triceps: 'Triceps',
  avant_bras: 'Avant-bras',
  quadriceps: 'Quadriceps',
  ischios: 'Ischio-jambiers',
  fessiers: 'Fessiers',
  adducteurs: 'Adducteurs',
  abducteurs: 'Abducteurs',
  mollets: 'Mollets',
  abdominaux: 'Abdominaux',
  obliques: 'Obliques',
  cardio: 'Cardio',
  corps_entier: 'Corps entier',
}

/** Groupes musculaires par zone, pour les listes de choix */
export const MUSCLE_ZONES: { label: string; muscles: MuscleGroup[] }[] = [
  { label: 'Haut du corps', muscles: ['pectoraux', 'dos', 'trapezes', 'lombaires', 'epaules', 'biceps', 'triceps', 'avant_bras'] },
  { label: 'Bas du corps', muscles: ['quadriceps', 'ischios', 'fessiers', 'adducteurs', 'abducteurs', 'mollets'] },
  { label: 'Sangle abdominale', muscles: ['abdominaux', 'obliques'] },
  { label: 'Autre', muscles: ['cardio', 'corps_entier'] },
]

export type Specialty = 'force' | 'bodybuilding' | 'cardio'

export const SPECIALTY_LABELS: Record<Specialty, string> = {
  force: 'Force',
  bodybuilding: 'Bodybuilding',
  cardio: 'Cardio',
}

/** Profils cumulables d'un compte */
export type ProfileFlag = 'is_coach' | 'is_athlete' | 'is_autonomous' | 'is_admin'

export const PROFILE_LABELS: Record<ProfileFlag, string> = {
  is_coach: 'Coach',
  is_athlete: 'Athlète',
  is_autonomous: 'Autonome',
  is_admin: 'Admin',
}

/** « Coach · Athlète autonome » */
export function profileSummary(p: Pick<Profile, ProfileFlag>): string {
  const parts: string[] = []
  if (p.is_coach) parts.push(p.is_admin ? 'Coach (admin)' : 'Coach')
  if (p.is_athlete) parts.push(p.is_autonomous ? 'Athlète autonome' : 'Athlète')
  return parts.join(' · ') || '–'
}

/** Applique une case cochée ou décochée en gardant une combinaison cohérente. */
export function nextFlags(p: Pick<Profile, ProfileFlag>, flag: ProfileFlag, on: boolean) {
  const n = { is_coach: p.is_coach, is_athlete: p.is_athlete, is_autonomous: p.is_autonomous, is_admin: p.is_admin, [flag]: on }
  if (flag === 'is_admin' && on) n.is_coach = true
  if (flag === 'is_coach' && !on) n.is_admin = false
  if (flag === 'is_autonomous' && on) n.is_athlete = true
  if (flag === 'is_athlete' && !on) n.is_autonomous = false
  return n
}

export interface Profile {
  id: string
  full_name: string
  /** Peut programmer, gérer la bibliothèque et suivre ses athlètes */
  is_coach: boolean
  /** Fait ses séances, voit ses stats */
  is_athlete: boolean
  /** Athlète qui crée aussi sa propre programmation */
  is_autonomous: boolean
  /** Gère les profils de tous les comptes */
  is_admin: boolean
  coach_id: string | null
  birth_date: string | null
  height_cm: number | null
  created_at: string
}

/** Position sur une machine */
export type MachinePosition = 'assis' | 'debout' | 'allonge'

export const POSITION_LABELS: Record<MachinePosition, string> = {
  assis: 'Assis',
  debout: 'Debout',
  allonge: 'Allongé',
}

/** Matériel d'un exercice sans machine */
export type Material =
  | 'poulie' | 'halteres' | 'kettlebell' | 'barre_olympique' | 'barre_z' | 'trap_bar'
  | 'poids_du_corps' | 'elastique' | 'medecine_ball' | 'sangles' | 'autre'

export const MATERIAL_LABELS: Record<Material, string> = {
  poulie: 'Poulie',
  halteres: 'Haltères',
  kettlebell: 'Kettlebell',
  barre_olympique: 'Barre olympique',
  barre_z: 'Barre Z',
  trap_bar: 'Trap bar (barre hexagonale)',
  poids_du_corps: 'Poids du corps',
  elastique: 'Élastique',
  medecine_ball: 'Médecine-ball',
  sangles: 'Sangles (TRX)',
  autre: 'Autre',
}

export interface Exercise {
  id: string
  name: string
  muscle_group: MuscleGroup
  secondary_muscles: MuscleGroup[]
  /** Exercice sur machine (sinon : avec un matériel) */
  requires_equipment: boolean
  /** Machine : positions possibles de l'athlète (ex. leg curl assis et allongé) */
  positions?: MachinePosition[]
  /** Machine : marques (ex. Matrix et Technogym pour les adducteurs) */
  brands?: string[]
  /** Sans machine : matériel utilisé */
  material?: Material | null
  description: string | null
}

export interface Program {
  id: string
  name: string
  description: string | null
  /** Athlètes à qui le programme est attribué (aucun = modèle), quand la requête les demande */
  program_athletes?: { athlete_id: string }[]
  created_by: string | null
  is_active: boolean
  /** Date de début facultative (programmation par blocs) */
  start_date: string | null
  updated_at: string
}

export type BlockGoal =
  | 'hypertrophie' | 'force' | 'puissance' | 'endurance' | 'affutage' | 'decharge' | 'preparation' | 'technique' | 'autre'

/** Bloc (mésocycle) d'un programme */
export interface ProgramBlock {
  id: string
  program_id: string
  name: string
  goal: BlockGoal
  /** Durée en semaines */
  weeks: number
  /** Séances prévues par semaine (colonnes de la grille) */
  sessions_per_week: number
  position: number
  notes: string | null
  created_at: string
}

export interface Workout {
  id: string
  program_id: string
  name: string
  position: number
  notes: string | null
  /** Séance bonus : hors du cycle, jamais suggérée comme prochaine séance */
  is_bonus: boolean
  /** Bloc de la séance ; null = cycle classique hors bloc */
  block_id: string | null
  /** Semaine dans le bloc (1 à N) ; null hors bloc */
  week: number | null
  created_at: string
}

export interface WorkoutExercise {
  id: string
  workout_id: string
  exercise_id: string
  position: number
  target_sets: number
  rep_min: number
  rep_max: number | null
  target_weight_kg: number | null
  rest_sec: number
  notes: string | null
  specialty: Specialty
  /** RPE cible (6 à 10, par demi-points) */
  target_rpe: number | null
  /** Réglage série par série ; null = séries identiques */
  set_plan: PlannedSet[] | null
  /** Enchaîné en superset avec l'exercice précédent */
  superset_with_previous: boolean
  /** L'athlète voit les consignes pendant la séance */
  notes_visible: boolean
  /** Tempo facultatif, « 3-1-X-0 » (voir lib/tempo) */
  tempo: string | null
  /** Bloc Force suivi : séries de la prochaine séance du bloc (voir lib/forceBlocks) */
  force_block_id?: string | null
  /** Machine : position et marque par défaut, choisies par le coach (null = celles de la fiche) */
  machine_position?: MachinePosition | null
  machine_brand?: string | null
  /** Prise (sens et écartement), facultative : chaque prise a son historique */
  grip?: Grip | null
  grip_width?: GripWidth | null
}

export interface Session {
  id: string
  athlete_id: string
  workout_id: string | null
  name: string
  started_at: string
  ended_at: string | null
  rpe: number | null
  notes: string | null
}

export interface SessionSet {
  id: string
  session_id: string
  exercise_id: string
  exercise_position: number
  set_number: number
  reps: number
  weight_kg: number
  /** RPE ressenti par l'athlète */
  rpe: number | null
  target_rpe: number | null
  /** Tempo à suivre, « 3-1-X-0 » ; null = libre */
  tempo: string | null
  specialty: Specialty | null
  set_kind: SetKind
  /** Back-off : % de charge retiré par rapport à la série de référence (top set) ; null = charge libre */
  backoff_pct: number | null
  /** Échauffement ou montée en gamme : % de la charge de la série de travail qui suit ; null = charge libre */
  work_pct?: number | null
  /** Drop set programmé : baisse de charge par rapport à la ligne précédente, en % ou en kg (null = libre) */
  drop_pct?: number | null
  drop_kg?: number | null
  /** Superset : même numéro pour les exercices enchaînés ; null = exercice seul */
  superset_group: number | null
  /** Cardio : objectifs de l'intervalle (null hors cardio ou sans objectif) */
  target_duration_sec?: number | null
  target_distance_m?: number | null
  target_calories?: number | null
  target_watts?: number | null
  /** Cardio : réalisé (prérempli avec l'objectif) */
  duration_sec?: number | null
  distance_m?: number | null
  calories?: number | null
  watts?: number | null
  /** Bloc Force suivi et séance du bloc faite (1 à N) */
  force_block_id?: string | null
  force_step?: number | null
  /** Machine : position et marque choisies en séance (null = celles de la fiche) */
  machine_position?: MachinePosition | null
  machine_brand?: string | null
  /** Prise (sens et écartement) ; null = non précisée */
  grip?: Grip | null
  grip_width?: GripWidth | null
  rest_sec: number
  done: boolean
  completed_at: string | null
}

/** Commentaire de l'athlète sur un exercice de la séance */
export interface SessionExerciseNote {
  session_id: string
  exercise_position: number
  note: string
}

export interface SessionSummary {
  session_id: string
  athlete_id: string
  workout_id: string | null
  name: string
  started_at: string
  ended_at: string
  rpe: number | null
  duration_sec: number
  sets_done: number
  volume_kg: number
  /** Séance bonus du programme */
  is_bonus: boolean
  /** Spécialités des séries faites ; une série sans spécialité compte comme du bodybuilding */
  specialties: Specialty[]
  /** Un 1RM a été validé pendant la séance */
  has_1rm_test: boolean
  /** Drop sets faits ; ils ne comptent pas dans sets_done (une série et ses drops = une série) */
  drop_sets_done: number
  /** Part de volume_kg faite en drop sets */
  drop_volume_kg: number
}

export interface ExerciseProgress {
  athlete_id: string
  exercise_id: string
  session_id: string
  started_at: string
  top_weight_kg: number
  estimated_1rm_kg: number | null
  volume_kg: number
  total_reps: number
  /** Marque de la machine (null : sans machine ou marque non précisée) ; l'historique est séparé par marque */
  machine_brand: string | null
  /** Prise (null : non précisée) ; l'historique est aussi séparé par prise */
  grip?: Grip | null
  grip_width?: GripWidth | null
  /** Part de volume_kg et de total_reps faite en drop sets */
  drop_volume_kg: number
  drop_reps: number
}

export interface BodyWeight {
  id: string
  athlete_id: string
  measured_on: string
  weight_kg: number
}

export interface OneRepMax {
  id: string
  athlete_id: string
  exercise_id: string
  weight_kg: number
  tested_on: string
  notes: string | null
  created_at?: string
  /** Séance où le 1RM a été validé (séance Test 1RM d'un bloc Force) */
  session_id?: string | null
}

export interface Goal {
  id: string
  athlete_id: string
  exercise_id: string
  target_1rm_kg: number
  target_date: string | null
  achieved_at: string | null
}
