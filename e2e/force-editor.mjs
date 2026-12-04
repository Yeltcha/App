// Test de bout en bout de l'éditeur du bloc Force (espace coach).
// Prérequis : `npx supabase start`, puis `npm run build`.
// Lance : `npm run test:e2e:force-editor` (la base locale est réinitialisée).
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

step('Programme à séances fixes, sans bloc (préparé en base)')
const exercise = async (name) => (await one(admin.from('exercises').select('id').eq('name', name).single())).id
const [squat, legCurl, bench] = await Promise.all(['Squat barre', 'Leg curl', 'Développé couché barre'].map(exercise))
const program = await one(admin.from('programs').insert({ name: 'Force + BB', athlete_id: ids.athlete, created_by: ids.coach }).select().single())
const [haut, bas] = await one(admin.from('workouts').insert([
  { program_id: program.id, name: 'Haut', position: 0 },
  { program_id: program.id, name: 'Bas', position: 1 },
]).select().order('position'))
// Squat de base réglé série par série en % du 1RM : doit survivre à un nouvel enregistrement
const baseSquat = [
  { kind: 'normal', rep_min: 5, rep_max: null, target_rpe: null, target_weight_kg: null, tempo: null, backoff_pct: null, pct_1rm: 75 },
  { kind: 'normal', rep_min: 5, rep_max: null, target_rpe: null, target_weight_kg: null, tempo: null, backoff_pct: null, pct_1rm: 75 },
]
const [squatItem] = await one(admin.from('workout_exercises').insert([
  { workout_id: bas.id, exercise_id: squat, position: 0, specialty: 'force', target_sets: 2, rep_min: 5, rest_sec: 180, set_plan: baseSquat },
  { workout_id: bas.id, exercise_id: legCurl, position: 1, specialty: 'bodybuilding', target_sets: 3, rep_min: 10, rep_max: 12, target_rpe: 10, rest_sec: 90 },
]).select().order('position'))
await one(admin.from('workout_exercises').insert({ workout_id: haut.id, exercise_id: bench, position: 0, specialty: 'bodybuilding', target_sets: 3, rep_min: 8, target_rpe: 10 }))
await one(admin.from('one_rep_maxes').insert({ athlete_id: ids.athlete, exercise_id: squat, weight_kg: 140, tested_on: '2026-11-20' }))
assert(true, 'séances Haut et Bas, squat étiqueté Force, 1RM squat 140 kg')

const server = spawn('npx', ['vite', 'preview', '--host', '127.0.0.1', '--port', '5173', '--strictPort'], { stdio: 'ignore' })
for (let i = 0; i < 50; i++) {
  try { if ((await fetch(APP)).ok) break } catch { /* pas encore prêt */ }
  await new Promise((r) => setTimeout(r, 200))
}

const browser = await chromium.launch()
const errors = []
const shot = (page, name) => page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true })
const plansOf = (programId) => one(admin.from('force_plans').select('*').eq('program_id', programId).order('week'))

try {
  const context = await browser.newContext({ locale: 'fr-FR', timezoneId: 'Europe/Paris', viewport: { width: 1280, height: 900 }, deviceScaleFactor: 2 })
  const page = await context.newPage()
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(m.text()) })

  step('Connexion du coach, ouverture du programme')
  await page.goto(APP)
  await page.getByLabel('Email').fill(COACH.email)
  await page.getByLabel('Mot de passe').fill(COACH.password)
  await page.getByRole('button', { name: 'Se connecter' }).click()
  await page.getByRole('group', { name: 'Espace' }).getByRole('button', { name: 'Coach' }).click()
  await page.goto(`${APP}/programmes/${program.id}`)
  await page.getByRole('heading', { name: 'Bloc Force' }).waitFor()
  assert(true, 'section Bloc Force sur un programme à séances fixes')

  step('Créer un bloc de 3 séances')
  await page.getByRole('button', { name: '+ Ajouter un bloc' }).click()
  const blockDialog = page.getByRole('dialog', { name: 'Nouveau bloc Force' })
  assert(await blockDialog.getByLabel('Nom du bloc').inputValue() === 'Force 1', 'nom proposé : Force 1')
  await blockDialog.getByLabel('Séances').fill('3')
  await blockDialog.getByRole('button', { name: 'Ajouter le bloc' }).click()
  const grid = page.getByRole('table', { name: 'Séries des exercices Force, Force 1' })
  await grid.waitFor()
  assert(await grid.getByRole('columnheader').count() === 4, 'colonnes Exercice, Séance 1, 2, 3')
  assert(await grid.getByRole('rowheader').count() === 1, 'une ligne : le squat, seul exercice Force')
  assert(await page.getByRole('link', { name: 'Programmation par blocs' }).count() === 0, 'pas de lien vers la programmation semaine par semaine')
  await page.getByText('prochaine : Force 1, séance 1').waitFor()
  assert(true, 'séance Bas de l’athlète : prochaine = Force 1, séance 1')

  step('Séance 1 : top set à 85 % puis 2 back-off à −10 %')
  await grid.getByRole('button', { name: /séance 1 \(prochaine\) : réglage de base/ }).click()
  const week = page.getByRole('dialog', { name: 'Squat barre · Force 1, séance 1' })
  await week.getByText('on part du réglage de base').waitFor()
  assert(await week.getByLabel('% du 1RM (facultatif), série 1').inputValue() === '75', 'le réglage de base (75 %) est repris')
  await week.getByLabel('Séries', { exact: true }).fill('3')
  await week.getByRole('button', { name: 'Top set + back-off' }).click()
  await week.getByLabel('Répétitions min., série 1').fill('3')
  await week.getByLabel('% du 1RM (facultatif), série 1').fill('85')
  await week.getByLabel('Tempo (facultatif), série 1').fill('3-1-X-0')
  for (const n of [2, 3]) await week.getByLabel(`Réduction en % par rapport à la top set (facultatif), série ${n}`).fill('10')
  await week.getByLabel('Consignes de la séance (facultatif)').fill('Technique avant tout')
  const loads = await week.getByLabel(/Charge calculée, série/).allTextContents()
  const shown = loads.map((l) => l.replace(/\s/g, ' ')).join(' | ')
  assert(shown === '≈ 120 kg | ≈ 107,5 kg | ≈ 107,5 kg', `aperçu des charges depuis le 1RM de 140 kg : ${shown}`)
  await shot(page, 'force-editeur-seance')
  await week.getByRole('button', { name: 'Enregistrer' }).click()
  await week.waitFor({ state: 'hidden' })
  let plans = await plansOf(program.id)
  assert(plans.length === 1 && plans[0].week === 1, 'plan de la séance 1 enregistré')
  assert(plans[0].set_plan.map((s) => `${s.kind}:${s.rep_min}:${s.pct_1rm ?? ''}:${s.backoff_pct ?? ''}`).join(' ') === 'top:3:85: backoff:5::10 backoff:5::10',
    `séries : ${JSON.stringify(plans[0].set_plan)}`)
  assert(plans[0].set_plan[0].tempo === '3-1-X-0' && plans[0].notes === 'Technique avant tout', 'tempo et consignes de la séance')
  await grid.getByRole('button', { name: /séance 1 \(prochaine\) : 1 × 3 à 85 %, 2 × 5 −10 %/ }).waitFor()
  assert(true, 'la case résume la séance : 1 × 3 à 85 %, 2 × 5 −10 %')

  step('Séance 2 : part de la séance 1, top set à 87,5 %')
  await grid.getByRole('button', { name: /séance 2 : réglage de base/ }).click()
  const week2 = page.getByRole('dialog', { name: 'Squat barre · Force 1, séance 2' })
  await week2.getByText('on part de la séance précédente').waitFor()
  assert(await week2.getByLabel('% du 1RM (facultatif), série 1').inputValue() === '85', 'séance 1 reprise')
  await week2.getByLabel('% du 1RM (facultatif), série 1').fill('87,5')
  await week2.getByRole('button', { name: 'Enregistrer' }).click()
  await week2.waitFor({ state: 'hidden' })
  plans = await plansOf(program.id)
  assert(plans.length === 2 && plans[1].set_plan[0].pct_1rm === 87.5 && plans[1].notes === 'Technique avant tout', 'séance 2 enregistrée à 87,5 %')

  step('Erreur de saisie : % du 1RM hors limites')
  await grid.getByRole('button', { name: /séance 3 : réglage de base/ }).click()
  const week3 = page.getByRole('dialog', { name: 'Squat barre · Force 1, séance 3' })
  await week3.getByLabel('% du 1RM (facultatif), série 1').fill('150')
  await week3.getByRole('button', { name: 'Enregistrer' }).click()
  await week3.getByRole('alert').filter({ hasText: '% du 1RM invalide' }).waitFor()
  assert(true, 'message d’erreur, rien n’est enregistré')
  await week3.getByLabel('% du 1RM (facultatif), série 1').fill('90')
  await week3.getByRole('button', { name: 'Enregistrer' }).click()
  await week3.waitFor({ state: 'hidden' })
  await shot(page, 'force-editeur-grille')

  step('Revenir au réglage de base pour une séance')
  await grid.getByRole('button', { name: /séance 3 : 1 × 3 à 90 %/ }).click()
  await page.getByRole('button', { name: 'Revenir au réglage de base' }).click()
  await grid.getByRole('button', { name: /séance 3 : réglage de base/ }).waitFor()
  assert((await plansOf(program.id)).length === 2, 'plan de la séance 3 retiré')

  step('Ajouter une décharge, raccourcir le bloc')
  await page.getByRole('button', { name: '+ Ajouter un bloc' }).click()
  const deload = page.getByRole('dialog', { name: 'Nouveau bloc Force' })
  await deload.getByLabel('Nom du bloc').fill('Décharge')
  await deload.getByLabel('Séances').fill('1')
  await deload.getByLabel('Objectif').selectOption('decharge')
  await deload.getByRole('button', { name: 'Ajouter le bloc' }).click()
  await page.getByRole('table', { name: 'Séries des exercices Force, Décharge' }).waitFor()
  await page.getByRole('button', { name: 'Modifier Force 1' }).click()
  const edit = page.getByRole('dialog', { name: 'Modifier Force 1' })
  await edit.getByLabel('Séances').fill('1')
  await edit.getByRole('button', { name: 'Enregistrer' }).click()
  await edit.waitFor({ state: 'hidden' })
  await page.waitForTimeout(300)
  assert(await grid.getByRole('columnheader').count() === 2, 'Force 1 ne compte plus qu’une séance')
  plans = await plansOf(program.id)
  assert(plans.length === 1 && plans[0].week === 1, 'les séries des séances retirées sont supprimées')
  const blocks = await one(admin.from('program_blocks').select('name, goal, weeks, sessions_per_week').eq('program_id', program.id).order('position'))
  assert(blocks.map((b) => `${b.name}/${b.goal}/${b.weeks}/${b.sessions_per_week}`).join(' ') === 'Force 1/force/1/2 Décharge/decharge/1/2', 'blocs en base')

  step('Une séance Bas faite : le squat passe à la séance suivante (ici la décharge)')
  await one(admin.from('sessions').insert({ athlete_id: ids.athlete, workout_id: bas.id, name: 'Bas', started_at: new Date().toISOString(), ended_at: new Date().toISOString() }))
  await one(admin.from('sessions').insert({ athlete_id: ids.athlete, workout_id: haut.id, name: 'Haut', started_at: new Date().toISOString(), ended_at: new Date().toISOString() }))
  await page.reload()
  await page.getByText('prochaine : Décharge, séance 1').waitFor()
  assert(true, 'Bas : 1 séance faite, prochaine = Décharge, séance 1 (Haut n’a pas d’exercice Force, il ne compte pas)')
  await page.getByRole('table', { name: 'Séries des exercices Force, Décharge' }).getByRole('button', { name: /séance 1 \(prochaine\)/ }).waitFor()
  assert(true, 'la case de la prochaine séance est repérée')

  step('Le réglage de base en % du 1RM survit à un nouvel enregistrement')
  const squatRow = page.locator('.plan-row', { hasText: 'Squat barre' })
  assert(await squatRow.getByText('les séries de chaque séance se règlent dans le bloc Force').isVisible(), 'le squat renvoie au bloc Force')
  await squatRow.getByRole('button', { name: 'Modifier' }).click()
  const form = page.getByRole('dialog', { name: 'Modifier l’exercice' })
  assert(await form.getByLabel('% du 1RM (facultatif), série 1').inputValue() === '75', '% du 1RM affiché dans l’éditeur de l’exercice')
  await form.getByRole('button', { name: 'Enregistrer' }).click()
  await form.waitFor({ state: 'hidden' })
  const saved = await one(admin.from('workout_exercises').select('set_plan').eq('id', squatItem.id).single())
  assert(saved.set_plan.every((s) => s.pct_1rm === 75), 'pct_1rm conservé')

  step('Nouvel exercice bodybuilding : RPE 10 par défaut')
  const hautCard = page.locator('li.card', { has: page.getByRole('heading', { name: /Haut/ }) })
  await hautCard.getByRole('button', { name: '+ Ajouter un exercice' }).click()
  const add = page.getByRole('dialog', { name: 'Ajouter à Haut' })
  assert(await add.getByLabel('RPE cible (facultatif)').inputValue() === '10', 'RPE 10 proposé')
  await add.getByLabel('Force').check({ force: true })
  assert(await add.getByLabel('RPE cible (facultatif)').inputValue() === '', 'pas de RPE imposé en Force')
  await add.getByLabel('Bodybuilding').check({ force: true })
  assert(await add.getByLabel('RPE cible (facultatif)').inputValue() === '10', 'RPE 10 à nouveau en bodybuilding')
  await page.keyboard.press('Escape')

  step('Dupliquer le programme copie le bloc Force')
  await page.getByRole('button', { name: 'Dupliquer' }).click()
  const dup = page.getByRole('dialog', { name: 'Dupliquer le programme' })
  await dup.getByLabel('Nom de la copie').fill('Force + BB copie')
  await dup.getByRole('button', { name: 'Dupliquer' }).click()
  await page.getByRole('heading', { name: 'Force + BB copie', level: 1 }).waitFor()
  const copy = await one(admin.from('programs').select('id').eq('name', 'Force + BB copie').single())
  const copied = await plansOf(copy.id)
  const copiedSquat = await one(admin.from('workout_exercises').select('id, workouts!inner(program_id)').eq('workouts.program_id', copy.id).eq('exercise_id', squat).single())
  assert(copied.length === 1 && copied[0].workout_exercise_id === copiedSquat.id && copied[0].set_plan[0].pct_1rm === 85, 'plan recopié sur le squat de la copie')

  step('Sur téléphone')
  const phone = await browser.newContext({ locale: 'fr-FR', timezoneId: 'Europe/Paris', ...devices['Pixel 7'], storageState: await context.storageState() })
  const mobile = await phone.newPage()
  await mobile.goto(`${APP}/programmes/${program.id}`)
  await mobile.getByRole('heading', { name: 'Bloc Force' }).scrollIntoViewIfNeeded()
  await mobile.waitForTimeout(400)
  await mobile.getByRole('heading', { name: 'Bloc Force' }).screenshot({ path: `${SHOTS}/force-editeur-mobile-titre.png` })
  await mobile.locator('section[aria-labelledby="force-title"]').screenshot({ path: `${SHOTS}/force-editeur-mobile.png` })
  const overflow = await mobile.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth)
  assert(!overflow, 'pas de défilement horizontal de la page (la grille défile seule)')

  assert(errors.length === 0, `aucune erreur dans la console${errors.length ? ` : ${errors.join(' | ')}` : ''}`)
  console.log('\nÉditeur du bloc Force : tout est vert.')
} finally {
  await browser.close()
  server.kill()
}
