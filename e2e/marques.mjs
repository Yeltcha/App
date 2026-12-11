// Test de bout en bout de l'historique par marque : une même machine de deux marques
// (leg curl Matrix et Technogym) a deux historiques. La dernière performance préremplie,
// le changement de marque en séance et les courbes des stats ne les mélangent pas.
// Prérequis : `npx supabase start`, puis `npm run build`.
// Lance : `npm run test:e2e:marques` (la base locale est réinitialisée).
import { execSync, spawn } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import { createClient } from '@supabase/supabase-js'
import { chromium, devices } from 'playwright'

const API = 'http://127.0.0.1:54321'
const APP = 'http://127.0.0.1:5173'
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY ??
  JSON.parse(execSync('npx supabase status -o json', { encoding: 'utf8' }).match(/\{[\s\S]*\}/)[0]).SERVICE_ROLE_KEY
const SHOTS = process.env.SHOTS_DIR ?? 'e2e/screenshots'
mkdirSync(SHOTS, { recursive: true })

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

execSync(process.env.DB_RESET ?? 'npx supabase db reset', { stdio: 'ignore' })
const admin = createClient(API, SERVICE_KEY, { auth: { persistSession: false } })
for (let i = 0; i < 50; i++) {
  try { if (!(await admin.from('exercises').select('id').limit(1)).error) break } catch { /* pas encore prête */ }
  await new Promise((r) => setTimeout(r, 300))
}
const { data: created, error } = await admin.auth.admin.createUser({
  email: ATHLETE.email, password: ATHLETE.password, email_confirm: true, user_metadata: { full_name: ATHLETE.name },
})
if (error) throw error
const athleteId = created.user.id

const exercises = await one(admin.from('exercises').select('id, name'))
const legCurl = exercises.find((e) => e.name === 'Leg curl').id
await one(admin.from('exercises').update({ requires_equipment: true, material: null, positions: ['assis', 'allonge'], brands: ['Matrix', 'Technogym'] }).eq('id', legCurl))

// Semaine 1 sur une Matrix (40 kg × 12), semaine 2 sur une Technogym (30 kg × 10)
const daysAgo = (n) => new Date(Date.now() - n * 86_400_000)
async function pastSession(date, brand, weight, reps, rpe = null) {
  const end = new Date(date.getTime() + 3_600_000)
  const session = await one(admin.from('sessions').insert({ athlete_id: athleteId, name: 'Jambes', started_at: date.toISOString(), ended_at: end.toISOString() }).select().single())
  await one(admin.from('session_sets').insert([1, 2].map((n) => ({
    session_id: session.id, exercise_id: legCurl, exercise_position: 0, set_number: n, reps, weight_kg: weight,
    machine_brand: brand, rpe, specialty: 'bodybuilding', done: true, completed_at: end.toISOString(),
  }))))
}
await pastSession(daysAgo(14), 'Matrix', 40, 12, 8)
await pastSession(daysAgo(7), 'Technogym', 30, 10)

// Séance programmée : leg curl, Technogym par défaut
const program = await one(admin.from('programs').insert({ name: 'Jambes', created_by: athleteId, is_active: true }).select().single())
await one(admin.from('program_athletes').insert({ program_id: program.id, athlete_id: athleteId }).select().single())
const workout = await one(admin.from('workouts').insert({ program_id: program.id, name: 'Jambes', position: 0 }).select().single())
await one(admin.from('workout_exercises').insert({
  workout_id: workout.id, exercise_id: legCurl, position: 0, target_sets: 2, rep_min: 8, specialty: 'bodybuilding', machine_brand: 'Technogym',
}))

const server = spawn('npx', ['vite', 'preview', '--host', '127.0.0.1', '--port', '5173', '--strictPort'], { stdio: 'ignore' })
for (let i = 0; i < 50; i++) {
  try { if ((await fetch(APP)).ok) break } catch { /* pas encore prêt */ }
  await new Promise((r) => setTimeout(r, 200))
}

const browser = await chromium.launch()
const errors = []
const shot = (page, name) => page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true })

try {
  const context = await browser.newContext({ locale: 'fr-FR', timezoneId: 'Europe/Paris', ...devices['Pixel 7'] })
  const athlete = await context.newPage()
  athlete.on('pageerror', (e) => errors.push(e.message))
  athlete.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(m.text()) })
  await athlete.goto(APP)
  await athlete.getByLabel('Email').fill(ATHLETE.email)
  await athlete.getByLabel('Mot de passe').fill(ATHLETE.password)
  await athlete.getByRole('button', { name: 'Se connecter' }).click()

  step('La séance reprend la dernière fois sur la marque prévue')
  await athlete.getByRole('button', { name: 'Démarrer Jambes' }).click()
  await athlete.getByRole('button', { name: 'C’est parti' }).click()
  const block = athlete.getByRole('region', { name: 'Leg curl' })
  await block.getByText('Technogym · assis ou allongé', { exact: true }).waitFor()
  await block.getByText(/Dernière fois \(.+\) : 30 × 10 · 30 × 10/).waitFor()
  assert(await athlete.getByLabel('Charge, Leg curl, série 1').inputValue() === '30', 'Technogym : 30 kg, la charge de la dernière fois sur Technogym')
  assert(await athlete.getByLabel('Répétitions, Leg curl, série 1').inputValue() === '10', 'Technogym : 10 répétitions')
  await shot(athlete, 'marques-technogym')

  step('Changer de marque reprend l’historique de l’autre machine')
  await block.getByRole('button', { name: 'Options, Leg curl' }).click()
  await athlete.getByLabel('Changer de marque, Leg curl').click()
  await athlete.getByRole('dialog').getByText('Matrix', { exact: true }).click()
  await block.getByText('Matrix · assis ou allongé', { exact: true }).waitFor()
  await block.getByText(/Dernière fois \(.+\) : 40 × 12 @8 · 40 × 12 @8/).waitFor()
  assert(true, 'Matrix : charges, répétitions et RPE ressenti de la dernière fois sur Matrix')
  await athlete.waitForFunction(() => document.querySelector('[aria-label="Charge, Leg curl, série 2"]')?.value === '40')
  assert(await athlete.getByLabel('Répétitions, Leg curl, série 2').inputValue() === '12', 'Matrix : 40 kg × 12, la dernière fois sur Matrix')
  await athlete.reload()
  await block.getByText('Matrix · assis ou allongé', { exact: true }).waitFor()
  assert(await athlete.getByLabel('Charge, Leg curl, série 1').inputValue() === '40', 'les charges reprises sont enregistrées')
  await shot(athlete, 'marques-matrix')
  await athlete.getByLabel('Série faite, Leg curl, série 1').check()
  await athlete.getByLabel('Série faite, Leg curl, série 2').check()
  await athlete.getByRole('button', { name: 'Terminer la séance' }).click()
  await athlete.getByRole('dialog').getByRole('button', { name: 'Enregistrer la séance' }).click()
  await athlete.waitForURL(/\/historique\//)

  step('Stats : une courbe par marque')
  await athlete.getByRole('navigation', { name: 'Navigation principale' }).getByRole('link', { name: 'Stats' }).click()
  await athlete.getByRole('button', { name: /^Progression par exercice/ }).click()
  await athlete.getByLabel('Exercice', { exact: true }).waitFor()
  const options = await athlete.getByLabel('Exercice', { exact: true }).locator('option').allTextContents()
  assert(options.join('|') === 'Leg curl (Matrix)|Leg curl (Technogym)', 'deux courbes : Leg curl (Matrix) et Leg curl (Technogym)')
  await athlete.getByText('Leg curl (Matrix), 1RM 56').waitFor()
  await athlete.getByLabel('Exercice', { exact: true }).selectOption({ label: 'Leg curl (Technogym)' })
  await athlete.getByText('Leg curl (Technogym), 1RM 40').waitFor()
  assert(true, '1RM estimé propre à chaque marque (56 kg sur Matrix, 40 kg sur Technogym)')
  await shot(athlete, 'marques-stats')
  assert(errors.length === 0, `aucune erreur dans la console${errors.length ? ` : ${errors.join(' | ')}` : ''}`)
} finally {
  await browser.close()
  server.kill()
}
console.log('\nHistorique par marque : tout est bon.')
