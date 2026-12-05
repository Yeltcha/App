import { supabase } from './supabase'
import { googleSheetExportUrl, normalize, parseCsv, type ImportPlan } from './sheetImport'
import { readXlsx, type SheetData } from './xlsx'

const NOT_SHARED = 'Impossible de lire ce Google Sheets. Vérifie qu’il est partagé : Partager > Accès général > « Tous les utilisateurs disposant du lien », rôle Lecteur.'

/** Lit tous les onglets d'un Google Sheets partagé par lien (export Excel). */
export async function fetchGoogleSheet(link: string): Promise<SheetData[]> {
  const url = googleSheetExportUrl(link)
  if (!url) throw new Error('Ce n’est pas un lien Google Sheets (il doit commencer par https://docs.google.com/spreadsheets/).')
  let res: Response
  try {
    res = await fetch(url, { cache: 'no-store', redirect: 'follow' })
  } catch {
    // Fichier privé : Google renvoie vers la page de connexion, que le navigateur bloque
    throw new Error(NOT_SHARED)
  }
  if (!res.ok || res.headers.get('content-type')?.includes('text/html')) throw new Error(NOT_SHARED)
  return readXlsx(await res.arrayBuffer())
}

/** Lit un fichier .xlsx (tous les onglets) ou .csv (un seul tableau). */
export async function readSheetFile(file: File): Promise<SheetData[]> {
  if (/\.(csv|tsv|txt)$/i.test(file.name)) return [{ name: file.name, rows: parseCsv(await file.text()) }]
  const sheets = readXlsx(await file.arrayBuffer())
  if (!sheets.length) throw new Error('Ce classeur ne contient aucune feuille.')
  return sheets
}

/**
 * Crée le programme importé : exercices nouveaux, programme, blocs, séances et exercices.
 * En cas d'erreur, ce qui a déjà été créé est supprimé. Renvoie l'id du programme.
 */
export async function saveImportedProgram(plan: ImportPlan, name: string, athleteId: string | null): Promise<string> {
  let programId: string | null = null
  let createdExercises: string[] = []
  const createdBlocks: string[] = []
  const fail = async (message: string): Promise<never> => {
    if (programId) await supabase.from('programs').delete().eq('id', programId)
    if (createdBlocks.length) await supabase.from('force_blocks').delete().in('id', createdBlocks)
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

  // Onglet Bloc Force : des blocs Force réutilisables, créés dans la bibliothèque
  const importedBlockIds: string[] = []
  for (const b of plan.forceBlocks) {
    const { data, error } = await supabase.from('force_blocks').insert({
      name: b.name, exercise_id: b.exercise_id ?? newIds.get(normalize(b.newExercise ?? '')),
      loops: b.loops, rest_sec: b.rest_sec, steps: b.steps,
    }).select('id').single()
    if (error) return fail(`Bloc Force « ${b.name} » : ${error.message}`)
    createdBlocks.push((data as { id: string }).id)
    importedBlockIds.push((data as { id: string }).id)
  }

  // Ancien onglet Bloc Force : chaque exercice Force programmé devient un bloc Force réutilisable
  // (ses séances dans l'ordre des blocs du tableur), au lieu de blocs du programme
  const forceMode = plan.forcePlans.length > 0 || plan.forceBlocks.length > 0
  const blockIds: string[] = []
  for (const [position, b] of (forceMode ? [] : plan.blocks).entries()) {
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

  const forceBlockIds = new Map<string, string>()
  for (const [wi, w] of plan.workouts.entries()) {
    for (const [ei, e] of w.exercises.entries()) {
      const steps = plan.forcePlans.filter((f) => f.workout === wi && f.exercise === ei)
        .sort((a, b) => a.block - b.block || a.week - b.week)
        .map((f) => ({ set_plan: f.set_plan, notes: f.notes, test_1rm: false }))
      if (!steps.length) continue
      const { data, error } = await supabase.from('force_blocks').insert({
        name: `${e.name} · ${name}`.slice(0, 80), exercise_id: e.exercise_id ?? newIds.get(normalize(e.newExercise ?? '')),
        rest_sec: e.rest_sec, steps,
      }).select('id').single()
      if (error) return fail(`Bloc Force « ${e.name} » : ${error.message}`)
      createdBlocks.push((data as { id: string }).id)
      forceBlockIds.set(`${wi}|${ei}`, (data as { id: string }).id)
    }
  }

  const rows = plan.workouts.flatMap((w, i) => w.exercises.map((e, position) => {
    const { name: _name, newExercise, exercise_id, noSets: _noSets, blockName: _blockName, forceBlock: blockIndex, ...values } = e
    const forceBlock = blockIndex !== undefined ? importedBlockIds[blockIndex] : forceBlockIds.get(`${i}|${position}`)
    return {
      ...values,
      ...(forceBlock ? { force_block_id: forceBlock } : {}),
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
