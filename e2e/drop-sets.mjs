// Test de bout en bout des drop sets programmés : le coach règle les drops d'une série
// (nombre, baisse en % ou en kg, reps), l'athlète les enchaîne en séance, leurs charges suivent
// celle de la série, et l'historique les compte dans le volume mais pas dans le 1RM.
// Prérequis : `npx supabase start`, puis `npm run build`.
// Lance : `npm run test:e2e:drop-sets` (la base locale est réinitialisée).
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

const COACH = { email: 'coach@exemple.fr', password: 'motdepasse-coach', name: 'Youri Coach' }
const ATHLETE = { email: 'athlete@exemple.fr', password: 'motdepasse-athlete', name: 'Alex Athlète' }

const step = (label) => console.log(`\n▶ ${label}`)
// Accueil athlète : son titre est la date du jour (« jeudi 10 décembre »)
const HOME_DATE = /^(lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche) /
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
const ids = {}
for (const [key, u] of [['coach', COACH], ['athlete', ATHLETE]]) {
  const { data, error } = await admin.auth.admin.createUser({
    email: u.email, password: u.password, email_confirm: true, user_metadata: { full_name: u.name },
  })
  if (error) throw error
  ids[key] = data.user.id
}
await one(admin.from('profiles').update({ coach_id: ids.coach }).eq('id', ids.athlete))
const program = await one(admin.from('programs').insert({ name: 'Bras', created_by: ids.coach }).select().single())
await one(admin.from('program_athletes').insert({ program_id: program.id, athlete_id: ids.athlete }).select().single())
const workout = await one(admin.from('workouts').insert({ program_id: program.id, name: 'Biceps', position: 0 }).select().single())
const curl = (await one(admin.from('exercises').select('id').eq('name', 'Curl barre').single())).id

const server = spawn('npx', ['vite', 'preview', '--host', '127.0.0.1', '--port', '5173', '--strictPort'], { stdio: 'ignore' })
for (let i = 0; i < 50; i++) {
  try { if ((await fetch(APP)).ok) break } catch { /* pas encore prêt */ }
  await new Promise((r) => setTimeout(r, 200))
}

const browser = await chromium.launch()
const errors = []
const shot = (page, name) => page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true })
const watch = (page) => {
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(m.text()) })
}
async function login(page, user) {
  await page.goto(APP)
  await page.getByLabel('Email').fill(user.email)
  await page.getByLabel('Mot de passe').fill(user.password)
  await page.getByRole('button', { name: 'Se connecter' }).click()
}


try {
  step('Le coach programme un curl 3 × 10 à 40 kg, avec 2 drops à −20 % après la dernière série')
  const coachContext = await browser.newContext({ locale: 'fr-FR', timezoneId: 'Europe/Paris', viewport: { width: 1280, height: 900 }, deviceScaleFactor: 2 })
  const coach = await coachContext.newPage()
  watch(coach)
  await login(coach, COACH)
  await coach.getByRole('group', { name: 'Espace' }).getByRole('button', { name: 'Coach' }).click()
  await coach.goto(`${APP}/programmes/${program.id}`)
  const card = coach.locator('li.card', { has: coach.getByRole('heading', { name: /Biceps/ }) })
  await card.getByRole('button', { name: '+ Ajouter un exercice' }).click()
  const add = coach.getByRole('dialog', { name: 'Ajouter à Biceps' })
  await add.getByLabel('Exercice').selectOption({ label: 'Curl barre' })
  await add.getByLabel('Séries').fill('3')
  await add.getByLabel('Répétitions min.').fill('10')
  await add.getByLabel('Charge cible en kg (facultatif)').fill('40')
  const drops = add.getByRole('group', { name: 'Drop sets (facultatif)' })
  await drops.getByLabel('Nombre de drops, série de travail').selectOption('2')
  assert(await drops.getByLabel(/Baisse de charge à chaque drop, en %/).inputValue() === '20', 'baisse proposée : 20 %')
  await drops.getByText('Sans repos : 40 kg puis 32,5 kg, 25 kg, jusqu’à l’échec.').waitFor()
  assert(true, 'aperçu des charges des drops : 40, 32,5 puis 25 kg')
  assert(await drops.getByLabel('La dernière série').isChecked(), 'drops après la dernière série par défaut')
  await drops.screenshot({ path: `${SHOTS}/drop-sets-editeur.png` })
  await add.getByRole('button', { name: 'Enregistrer' }).click()
  await add.waitFor({ state: 'hidden' })
  const item = await one(admin.from('workout_exercises').select('*').eq('workout_id', workout.id).single())
  const plan = item.set_plan.map((s) => `${s.kind}:${s.rep_min}:${s.drop_count ?? ''}:${s.drop_pct ?? ''}:${s.drop_reps ?? ''}`)
  assert(plan.join(' ') === 'normal:10::: normal:10::: normal:10:2:20:', 'plan enregistré : 3 séries, 2 drops à −20 % sur la dernière')
  const row = card.locator('li.plan-row', { hasText: 'Curl barre' })
  await row.getByText('3 × 10 @ RPE 10, 40 kg').waitFor()
  await row.getByText('Après la dernière série : 2 drops à −20 % chacun, jusqu’à l’échec, sans repos').waitFor()
  assert(true, 'le programme résume les drops')
  await shot(coach, 'drop-sets-programme')

  step('Le coach rouvre l’exercice : drops conservés, puis réglés série par série')
  await row.getByRole('button', { name: 'Modifier' }).click()
  const edit = coach.getByRole('dialog', { name: 'Modifier l’exercice' })
  assert(await edit.getByLabel('Régler série par série').isChecked() === false, 'toujours en réglage simple')
  assert(await edit.getByLabel('Nombre de drops, série de travail').inputValue() === '2', '2 drops')
  await edit.getByLabel('Régler série par série').check()
  assert(await edit.getByLabel('Nombre de drops, série 3').inputValue() === '2', 'série par série : les drops sont sur la série 3')
  assert(await edit.getByLabel('Nombre de drops, série 1').inputValue() === '0', 'série 1 : aucun drop')
  // Un drop de 5 kg, 12 reps, après la série 1
  await edit.getByLabel('Nombre de drops, série 1').selectOption('1')
  await edit.getByLabel('Unité de la baisse, série 1').selectOption('kg')
  await edit.getByLabel(/Baisse de charge à chaque drop, en kg, série 1/).fill('5')
  await edit.getByLabel(/Répétitions de chaque drop .*série 1/).fill('12')
  await edit.getByText('Sans repos : 40 kg puis 35 kg, 12 reps chacun.').waitFor()
  await edit.locator('.set-plan-list').screenshot({ path: `${SHOTS}/drop-sets-serie-par-serie.png` })
  await edit.getByRole('button', { name: 'Enregistrer' }).click()
  await edit.waitFor({ state: 'hidden' })
  const item2 = await one(admin.from('workout_exercises').select('*').eq('workout_id', workout.id).single())
  assert(item2.set_plan.map((s) => `${s.drop_count ?? ''}:${s.drop_kg ?? s.drop_pct ?? ''}`).join(' ') === '1:5 : 2:20', 'plan : 1 drop de 5 kg sur la série 1, 2 drops à −20 % sur la 3')

  step('L’athlète fait la séance : drops enchaînés, charges qui suivent la série')
  const athleteContext = await browser.newContext({ locale: 'fr-FR', timezoneId: 'Europe/Paris', ...devices['Pixel 7'] })
  const page = await athleteContext.newPage()
  watch(page)
  await login(page, ATHLETE)
  await page.getByRole('heading', { name: HOME_DATE, level: 1 }).waitFor()
  await page.getByRole('button', { name: 'Démarrer Biceps' }).click()
  await page.getByRole('button', { name: 'C’est parti' }).click()
  const block = page.getByRole('region', { name: 'Curl barre' })
  await block.waitFor()
  const weight = (label) => block.getByLabel(`Charge, Curl barre, ${label}`).inputValue()
  assert(await weight('drop set 1 de la série 1') === '35', 'drop de la série 1 : 35 kg')
  assert(await weight('drop set 1 de la série 3') === '32,5' && await weight('drop set 2 de la série 3') === '25', 'drops de la série 3 : 32,5 puis 25 kg')
  const sets = await one(admin.from('session_sets').select('set_kind, reps, rest_sec, target_rpe, drop_pct, drop_kg').eq('exercise_id', curl).order('set_number'))
  assert(sets.map((s) => `${s.set_kind}:${s.reps}:${s.rest_sec}`).join(' ') === 'normal:10:0 drop:12:90 normal:10:90 normal:10:0 drop:10:0 drop:10:90',
    'séance : drops après leur série, repos seulement après le dernier')
  assert(Number(sets[4].target_rpe) === 10 && sets[1].target_rpe === null, 'drop jusqu’à l’échec : RPE 10 visé')

  await block.getByLabel('Charge, Curl barre, série 3').fill('45')
  await block.getByLabel('Charge, Curl barre, série 3').blur()
  await page.waitForFunction(() => document.querySelector('input[aria-label="Charge, Curl barre, drop set 2 de la série 3"]')?.value === '27,5')
  assert(await weight('drop set 1 de la série 3') === '35', 'série 3 à 45 kg : drop 1 à 35 kg (−20 %)')
  assert(await weight('drop set 2 de la série 3') === '27,5', 'drop 2 à 27,5 kg')

  for (const label of ['série 1', 'drop set 1 de la série 1', 'série 2', 'série 3']) {
    await block.getByRole('checkbox', { name: `Série faite, Curl barre, ${label}` }).check({ force: true })
    await page.getByRole('button', { name: 'Passer' }).click({ timeout: 1500 }).catch(() => {})
  }
  await block.getByText('Drop 1 de la série 3, sans repos : 45 kg − 20 % = 35 kg').waitFor()
  assert(true, 'rappel du calcul pour le prochain drop')
  await block.getByLabel('Répétitions, Curl barre, drop set 1 de la série 3').scrollIntoViewIfNeeded()
  await shot(page, 'drop-sets-seance')

  step('Historique : les drops comptent dans le volume, pas dans le 1RM ni la dernière perf')
  // Série 3 à 45 × 3 (1RM estimé 49,5 kg) ; drop 1 passé à 40 × 12 (il donnerait 56 kg s'il comptait)
  await block.getByLabel('Répétitions, Curl barre, série 3').fill('3')
  await block.getByLabel('Répétitions, Curl barre, série 3').blur()
  await block.getByLabel('Charge, Curl barre, drop set 1 de la série 3').fill('40')
  await block.getByLabel('Charge, Curl barre, drop set 1 de la série 3').blur()
  await block.getByLabel('Répétitions, Curl barre, drop set 1 de la série 3').fill('12')
  await block.getByLabel('Répétitions, Curl barre, drop set 1 de la série 3').blur()
  await block.getByRole('checkbox', { name: 'Série faite, Curl barre, drop set 1 de la série 3' }).check({ force: true })
  await block.getByRole('checkbox', { name: 'Série faite, Curl barre, drop set 2 de la série 3' }).check({ force: true })
  await page.waitForTimeout(800)
  const session = await one(admin.from('sessions').select('id').eq('athlete_id', ids.athlete).is('ended_at', null).single())
  await one(admin.from('sessions').update({ ended_at: new Date().toISOString() }).eq('id', session.id).select())
  const progress = await one(admin.from('exercise_progress').select('*').eq('session_id', session.id).single())
  assert(Number(progress.estimated_1rm_kg) === 53.3, `1RM estimé sur les séries de travail seulement (40 × 10 = 53,3 kg), pas sur le drop 40 × 12 : ${progress.estimated_1rm_kg}`)
  assert(Number(progress.top_weight_kg) === 45, 'charge max : 45 kg (série 3)')
  const done = await one(admin.from('session_sets').select('reps, weight_kg, set_kind').eq('session_id', session.id).eq('done', true))
  const volume = done.reduce((t, s) => t + s.reps * Number(s.weight_kg), 0)
  assert(Number(progress.volume_kg) === volume, `volume avec les drops : ${volume} kg`)
  const doneDrops = done.filter((s) => s.set_kind === 'drop')
  const dropVolume = doneDrops.reduce((t, s) => t + s.reps * Number(s.weight_kg), 0)
  const workSets = done.length - doneDrops.length
  assert(Number(progress.drop_volume_kg) === dropVolume, `part des drops dans le volume : ${progress.drop_volume_kg} kg`)
  const summary = await one(admin.from('session_summaries').select('*').eq('session_id', session.id).single())
  assert(doneDrops.length > 0 && Number(summary.sets_done) === workSets && Number(summary.drop_sets_done) === doneDrops.length,
    `${workSets} séries + ${doneDrops.length} drops, pas ${done.length} séries : ${summary.sets_done} + ${summary.drop_sets_done}`)
  assert(Number(summary.drop_volume_kg) === dropVolume, 'résumé de séance : volume des drops à part')

  await page.goto(`${APP}/historique/${session.id}`)
  await page.getByText('1RM estimé : 53,3 kg').waitFor()
  assert(true, 'détail de la séance : 1RM estimé sans les drops')
  assert(await page.locator('.session-facts .fact', { hasText: 'séries' }).locator('dd').textContent() === String(workSets), 'détail : séries sans les drops')
  assert(await page.locator('.session-facts .fact', { hasText: 'drop sets' }).locator('dd').textContent() === String(doneDrops.length), 'détail : drop sets à part')
  await page.getByText(/volume, dont \d+ % en drops/).waitFor()
  assert(true, 'détail : part des drops dans le volume')
  await shot(page, 'drop-sets-historique')

  assert(errors.length === 0, `aucune erreur dans la console${errors.length ? ` : ${errors.join(' | ')}` : ''}`)
  console.log('\nDrop sets programmés : tout est vert.')
} finally {
  await browser.close()
  server.kill()
}
