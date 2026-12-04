import { supabase } from './supabase'
import { googleSheetCsvUrl, normalize, parseCsv, type ImportPlan } from './sheetImport'
import { readXlsx } from './xlsx'

const NOT_SHARED = 'Impossible de lire ce Google Sheets. Vérifie qu’il est partagé : Partager > Accès général > « Tous les utilisateurs disposant du lien », rôle Lecteur.'

/** Lit l'onglet d'un Google Sheets partagé par lien, en CSV. */
export async function fetchGoogleSheet(link: string): Promise<string[][]> {
  const url = googleSheetCsvUrl(link)
  if (!url) throw new Error('Ce n’est pas un lien Google Sheets (il doit commencer par https://docs.google.com/spreadsheets/).')
  let res: Response
  try {
    res = await fetch(url, { cache: 'no-store', redirect: 'follow' })
  } catch {
    // Fichier privé : Google renvoie vers la page de connexion, que le navigateur bloque
    throw new Error(NOT_SHARED)
  }
  if (!res.ok || res.headers.get('content-type')?.includes('text/html')) throw new Error(NOT_SHARED)
  return parseCsv(await res.text())
}

/** Lit un fichier .xlsx (onglet « Programme », sinon le premier) ou .csv. */
export async function readSheetFile(file: File): Promise<string[][]> {
  if (/\.(csv|tsv|txt)$/i.test(file.name)) return parseCsv(await file.text())
  const sheets = readXlsx(await file.arrayBuffer())
  const sheet = sheets.find((s) => normalize(s.name) === 'programme') ?? sheets[0]
  if (!sheet) throw new Error('Ce classeur ne contient aucune feuille.')
  return sheet.rows
}

/**
 * Crée le programme importé : exercices nouveaux, programme, blocs, séances et exercices.
 * En cas d'erreur, ce qui a déjà été créé est supprimé. Renvoie l'id du programme.
 */
export async function saveImportedProgram(plan: ImportPlan, name: string, athleteId: string | null): Promise<string> {
  let programId: string | null = null
  let createdExercises: string[] = []
  const fail = async (message: string): Promise<never> => {
    if (programId) await supabase.from('programs').delete().eq('id', programId)
    if (createdExercises.length) await supabase.from('exercises').delete().in('id', createdExercises)
    throw new Error(message)
  }

  // Exercices à créer
  const newIds = new Map<string, string>()
  if (plan.newExercises.length) {
    const { data, error } = await supabase.from('exercises').insert(plan.newExercises).select('id, name')
    if (error) return fail(`Création des nouveaux exercices : ${error.message}`)
    for (const e of data as { id: string; name: string }[]) newIds.set(normalize(e.name), e.id)
    createdExercises = [...newIds.values()]
  }

  const program = await supabase.from('programs')
    .insert({ name, athlete_id: athleteId, description: 'Importé depuis un tableur' }).select('id').single()
  if (program.error) return fail(program.error.message)
  programId = (program.data as { id: string }).id

  const blockIds: string[] = []
  for (const [position, b] of plan.blocks.entries()) {
    const { data, error } = await supabase.from('program_blocks').insert({ ...b, program_id: programId, position }).select('id').single()
    if (error) return fail(`Bloc « ${b.name} » : ${error.message}`)
    blockIds.push((data as { id: string }).id)
  }

  const slot = (blockId: string | null, week: number | null, position: number) => `${blockId ?? ''}|${week ?? ''}|${position}`
  const workouts = plan.workouts.map((w) => ({
    program_id: programId, name: w.name, position: w.position,
    block_id: w.block === null ? null : blockIds[w.block], week: w.week,
  }))
  const inserted = await supabase.from('workouts').insert(workouts).select('id, block_id, week, position')
  if (inserted.error) return fail(`Séances : ${inserted.error.message}`)
  const workoutIds = new Map((inserted.data as { id: string; block_id: string | null; week: number | null; position: number }[])
    .map((w) => [slot(w.block_id, w.week, w.position), w.id]))

  const rows = plan.workouts.flatMap((w, i) => w.exercises.map((e, position) => {
    const { name: _name, newExercise, exercise_id, ...values } = e
    return {
      ...values,
      workout_id: workoutIds.get(slot(workouts[i].block_id, w.week, w.position)),
      exercise_id: exercise_id ?? newIds.get(normalize(newExercise ?? '')),
      position,
      notes_visible: true,
    }
  }))
  if (rows.some((r) => !r.workout_id || !r.exercise_id)) return fail('Séance ou exercice introuvable après création.')
  if (rows.length) {
    const { error } = await supabase.from('workout_exercises').insert(rows)
    if (error) return fail(`Exercices : ${error.message}`)
  }
  return programId
}
