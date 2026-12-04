// Test de bout en bout du bloc Force sur des séances fixes.
// Prérequis : `npx supabase start`, puis `npm run build`.
// Lance : `npm run test:e2e:force` (la base locale est réinitialisée).
import { execSync, spawn } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import { createClient } from '@supabase/supabase-js'
import { chromium } from 'playwright'

const API = 'http://127.0.0.1:54321'
const APP = 'http://127.0.0.1:5173'
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY ??
  JSON.parse(execSync('npx supabase status -o json', { encoding: 'utf8' }).match(/\{[\s\S]*\}/)[0]).SERVICE_ROLE_KEY
const SHOTS = process.env.SHOTS_DIR ?? 'e2e/screenshots'
mkdirSync(SHOTS, { recursive: true })

const COACH = { email: 'coach@exemple.fr', password: 'motdepasse-coach', name: 'Youri Coach' }
const ATHLETE = { email: 'athlete@exemple.fr', password: 'motdepasse-athlete', name: 'Alex Athlète' }

const step = (label) => console.log(`\n▶ ${label}`)
function assert(cond, message) {
  if (!cond) throw new Error(`Échec : ${message}`)
  console.log(`  ✓ ${message}`)
}
const one = async (query) => {
  const { data, error } = await query
  if (error) throw error
  return data
}

execSync('npx supabase db reset', { stdio: 'ignore' })
const admin = createClient(API, SERVICE_KEY, { auth: { persistSession: false } })
const ids = {}
for (const [key, u] of [['coach', COACH], ['athlete', ATHLETE]]) {
  const { data, error } = await admin.auth.admin.createUser({
    email: u.email, password: u.password, email_confirm: true, user_metadata: { full_name: u.name },
  })
  if (error) throw error
  ids[key] = data.user.id
}
await one(admin.from('profiles').update({ coach_id: ids.coach }).eq('id', ids.athlete))

step('Programme à séances fixes avec un bloc Force (préparé en base)')
const exercise = async (name) => (await one(admin.from('exercises').select('id').eq('name', name).single())).id
const [squat, legCurl, bench] = await Promise.all(['Squat barre', 'Leg curl', 'Développé couché barre'].map(exercise))
const program = await one(admin.from('programs').insert({ name: 'Force + BB', athlete_id: ids.athlete, created_by: ids.coach }).select().single())
const [haut, bas] = await one(admin.from('workouts').insert([
  { program_id: program.id, name: 'Haut', position: 0 },
  { program_id: program.id, name: 'Bas', position: 1 },
]).select().order('position'))
const [squatItem] = await one(admin.from('workout_exercises').insert([
  { workout_id: bas.id, exercise_id: squat, position: 0, specialty: 'force', target_sets: 3, rep_min: 5, target_rpe: 8, rest_sec: 180 },
  { workout_id: bas.id, exercise_id: legCurl, position: 1, specialty: 'bodybuilding', target_sets: 3, rep_min: 10, rep_max: 12, target_rpe: 10, rest_sec: 90 },
]).select().order('position'))
await one(admin.from('workout_exercises').insert({ workout_id: haut.id, exercise_id: bench, position: 0, specialty: 'bodybuilding', target_sets: 3, rep_min: 8, target_rpe: 10 }))
const block = await one(admin.from('program_blocks').insert({ program_id: program.id, name: 'Force 1', goal: 'force', weeks: 2, sessions_per_week: 2 }).select().single())
await one(admin.from('force_plans').insert([
  { program_id: program.id, block_id: block.id, workout_exercise_id: squatItem.id, week: 1, notes: 'Séance 1 : technique',
    set_plan: [
      { kind: 'top', rep_min: 3, rep_max: null, target_rpe: null, target_weight_kg: null, pct_1rm: 85, tempo: '3-1-X-0' },
      { kind: 'backoff', rep_min: 5, rep_max: null, target_rpe: null, target_weight_kg: null, backoff_pct: 10 },
      { kind: 'backoff', rep_min: 5, rep_max: null, target_rpe: null, target_weight_kg: null, backoff_pct: 10 },
    ] },
  { program_id: program.id, block_id: block.id, workout_exercise_id: squatItem.id, week: 2, notes: null,
    set_plan: [{ kind: 'top', rep_min: 2, rep_max: null, target_rpe: 9, target_weight_kg: null, pct_1rm: 90 }] },
]))
await one(admin.from('one_rep_maxes').insert({ athlete_id: ids.athlete, exercise_id: squat, weight_kg: 140, tested_on: '2026-11-20' }))
// Dernière fois sur le leg curl : 40 kg × 13
const old = await one(admin.from('sessions').insert({ athlete_id: ids.athlete, name: 'Avant', started_at: '2026-11-01T10:00:00Z', ended_at: '2026-11-01T11:00:00Z' }).select().single())
await one(admin.from('session_sets').insert([1, 2, 3].map((n) => ({
  session_id: old.id, exercise_id: legCurl, exercise_position: 0, set_number: n, reps: 13, weight_kg: 40, done: true, completed_at: '2026-11-01T10:30:00Z',
}))))
assert(true, 'séances Haut et Bas, squat étiqueté Force avec un plan sur 2 séances')

const server = spawn('npx', ['vite', 'preview', '--host', '127.0.0.1', '--port', '5173', '--strictPort'], { stdio: 'ignore' })
for (let i = 0; i < 50; i++) {
  try { if ((await fetch(APP)).ok) break } catch { /* pas encore prêt */ }
  await new Promise((r) => setTimeout(r, 200))
}

const browser = await chromium.launch()
const errors = []
const shot = (page, name) => page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true })

async function startBas(page) {
  await page.goto(`${APP}/seance`)
  await page.getByRole('list', { name: 'Séances du programme' }).getByRole('button', { name: /Bas/ }).click()
  await page.getByRole('button', { name: 'C’est parti' }).click()
  await page.getByRole('heading', { name: 'Bas', level: 1 }).waitFor()
  await page.getByRole('heading', { name: 'Squat barre' }).waitFor()
  const session = await one(admin.from('sessions').select('id').eq('athlete_id', ids.athlete).is('ended_at', null).single())
  const sets = await one(admin.from('session_sets').select('*').eq('session_id', session.id).order('exercise_position').order('set_number'))
  return { session, sets }
}

try {
  const context = await browser.newContext({ locale: 'fr-FR', timezoneId: 'Europe/Paris', ...(await import('playwright')).devices['Pixel 7'] })
  const page = await context.newPage()
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(m.text()) })
  await page.goto(APP)
  await page.getByLabel('Email').fill(ATHLETE.email)
  await page.getByLabel('Mot de passe').fill(ATHLETE.password)
  await page.getByRole('button', { name: 'Se connecter' }).click()
  await page.getByRole('heading', { name: /Bonjour Alex/ }).waitFor()

  step('Séance 1 du bloc : le plan Force remplace le squat de base')
  const week1 = await startBas(page)
  const squat1 = week1.sets.filter((s) => s.exercise_id === squat)
  assert(squat1.map((s) => s.set_kind).join(',') === 'top,backoff,backoff', 'top set puis 2 back-off')
  assert(squat1.map((s) => Number(s.weight_kg)).join(',') === '120,107.5,107.5', '85 % de 140 kg = 120 kg, back-off à -10 %')
  assert(squat1[0].reps === 3 && squat1[0].tempo === '3-1-X-0', 'reps et tempo de la séance')
  await page.getByText('Séance 1 : technique').waitFor()
  assert(true, 'consignes de la séance affichées')
  const curl = week1.sets.filter((s) => s.exercise_id === legCurl)
  assert(curl.length === 3 && curl.every((s) => Number(s.weight_kg) === 40 && s.reps === 13), 'bodybuilding : charge et reps de la dernière fois')
  assert(curl.every((s) => Number(s.target_rpe) === 10), 'bodybuilding à RPE 10')
  await shot(page, 'force-seance-1')

  step('Séance Bas suivante : séance 2 du bloc, même si Haut a été faite deux fois entre-temps')
  const now = Date.now()
  await one(admin.from('sessions').update({ ended_at: new Date(now).toISOString() }).eq('id', week1.session.id))
  await one(admin.from('sessions').insert([1, 2].map((k) => ({
    athlete_id: ids.athlete, workout_id: haut.id, name: 'Haut', started_at: new Date(now + k * 1000).toISOString(), ended_at: new Date(now + k * 1000 + 500).toISOString(),
  }))))
  const week2 = await startBas(page)
  const squat2 = week2.sets.filter((s) => s.exercise_id === squat)
  assert(squat2.length === 1 && Number(squat2[0].weight_kg) === 125 && squat2[0].reps === 2 && Number(squat2[0].target_rpe) === 9, 'séance 2 : 1 × 2 à 90 % (125 kg), RPE 9')
  await page.getByText('Force 1 · séance 2').waitFor()
  assert(true, 'en-tête de la séance : Force 1 · séance 2')
  await shot(page, 'force-seance-2')

  step('Après le bloc : retour au réglage de base')
  await one(admin.from('sessions').update({ ended_at: new Date(now + 5000).toISOString() }).eq('id', week2.session.id))
  const after = await startBas(page)
  const squat3 = after.sets.filter((s) => s.exercise_id === squat)
  assert(squat3.length === 3 && squat3.every((s) => s.reps === 5 && Number(s.target_rpe) === 8), 'squat de base : 3 × 5 @ RPE 8')

  assert(errors.length === 0, `aucune erreur dans la console${errors.length ? ` : ${errors.join(' | ')}` : ''}`)
  console.log('\nBloc Force : tout est vert.')
} finally {
  await browser.close()
  server.kill()
}
