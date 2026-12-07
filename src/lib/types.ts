import type { PlannedSet, SetKind } from './setPlan'


export type EquipmentKind =
  | 'machine' | 'machine_assise' | 'machine_debout' | 'machine_allongee' | 'poulie' | 'barre' | 'halteres' | 'banc' | 'rack' | 'kettlebell' | 'ergometre' | 'autre'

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

export const EQUIPMENT_LABELS: Record<EquipmentKind, string> = {
  machine: 'Machine guidée',
  machine_assise: 'Machine assise',
  machine_debout: 'Machine debout',
  machine_allongee: 'Machine allongée',
  poulie: 'Poulie',
  barre: 'Barre',
  halteres: 'Haltères',
  banc: 'Banc',
  rack: 'Rack / cage',
  kettlebell: 'Kettlebell',
  ergometre: 'Ergomètre / cardio',
  autre: 'Autre',
}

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

export interface Gym {
  id: string
  name: string
  address: string | null
}

/** Marque disponible dans une salle */
export interface GymBrand {
  id: string
  gym_id: string
  name: string
}

export interface Equipment {
  id: string
  gym_id: string
  name: string
  /** Marque de la salle (gym_brands) */
  brand_id: string | null
  /** Nom de la marque, recopié par la base */
  brand: string | null
  kind: EquipmentKind
  notes: string | null
}

export interface Exercise {
  id: string
  name: string
  muscle_group: MuscleGroup
  secondary_muscles: MuscleGroup[]
  requires_equipment: boolean
  description: string | null
  /** Salles attachées à l'exercice (vide : toutes) */
  gym_ids?: string[]
  /** Marques attachées, par nom (vide : toutes) */
  equipment_brands?: string[]
  /** Types de machine attachés (vide : tous) */
  equipment_kinds?: EquipmentKind[]
}

export interface Program {
  id: string
  name: string
  description: string | null
  athlete_id: string | null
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
  gym_id: string | null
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
  equipment_id: string | null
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
}

export interface Session {
  id: string
  athlete_id: string
  workout_id: string | null
  gym_id: string | null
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
  equipment_id: string | null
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
  gym_id: string | null
  name: string
  started_at: string
  ended_at: string
  rpe: number | null
  duration_sec: number
  sets_done: number
  volume_kg: number
  /** Type de séance (absent tant que la base n'a pas la migration « historique_types ») */
  is_bonus?: boolean
  /** Spécialités des séries faites ; une série sans spécialité compte comme du bodybuilding */
  specialties?: Specialty[]
  /** Un 1RM a été validé pendant la séance */
  has_1rm_test?: boolean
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
