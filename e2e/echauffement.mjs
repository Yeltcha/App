// Test de bout en bout de l'échauffement et de la montée en gamme : le coach les ajoute
// à un exercice (charge en kg ou en % de la charge de travail), l'athlète les voit en séance,
// à part des séries de travail, et leurs charges en % suivent la charge de travail.
// Prérequis : `npx supabase start`, puis `npm run build`.
// Lance : `npm run test:e2e:echauffement` (la base locale est réinitialisée).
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
const program = await one(admin.from('programs').insert({ name: 'Force', created_by: ids.coach }).select().single())
await one(admin.from('program_athletes').insert({ program_id: program.id, athlete_id: ids.athlete }).select().single())
const workout = await one(admin.from('workouts').insert({ program_id: program.id, name: 'Jambes', position: 0 }).select().single())
const squat = (await one(admin.from('exercises').select('id').eq('name', 'Squat barre').single())).id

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
  step('Le coach ajoute un squat 3 × 5 à 100 kg, avec échauffement et montée en gamme')
  const coachContext = await browser.newContext({ locale: 'fr-FR', timezoneId: 'Europe/Paris', viewport: { width: 1280, height: 900 }, deviceScaleFactor: 2 })
  const coach = await coachContext.newPage()
  watch(coach)
  await login(coach, COACH)
  await coach.getByRole('group', { name: 'Espace' }).getByRole('button', { name: 'Coach' }).click()
  await coach.goto(`${APP}/programmes/${program.id}`)
  const card = coach.locator('li.card', { has: coach.getByRole('heading', { name: /Jambes/ }) })
  await card.getByRole('button', { name: '+ Ajouter un exercice' }).click()
  const add = coach.getByRole('dialog', { name: 'Ajouter à Jambes' })
  await add.getByLabel('Exercice').selectOption({ label: 'Squat barre' })
  await add.getByLabel('Force').check({ force: true })
  await add.getByLabel('Séries').fill('3')
  await add.getByLabel('Répétitions min.').fill('5')
  await add.getByLabel('Charge cible en kg (facultatif)').fill('100')
  const prep = add.getByRole('group', { name: 'Échauffement et montée en gamme (facultatif)' })
  await prep.getByRole('button', { name: /Montée type/ }).click()
  const loads = await prep.locator('.set-plan-load').allTextContents()
  assert(loads.join('|').replace(/\s/g, ' ') === '≈ 50 kg|≈ 70 kg|≈ 85 kg', 'montée type : 50, 70 et 85 % de 100 kg')
  // Le premier échauffement à la barre à vide, en kg
  await prep.getByLabel('% de la charge de travail, échauffement 1').fill('')
  await prep.getByLabel('Charge, échauffement 1').fill('20')
  await prep.getByRole('button', { name: '+ Montée en gamme' }).click()
  assert(await prep.getByLabel('% de la charge de travail, montée en gamme 4').inputValue() === '95', 'une montée de plus : +15 % sur la précédente, plafonnée à 95 %')
  await prep.getByRole('button', { name: 'Retirer montée en gamme 4' }).click()
  await shot(coach, 'echauffement-editeur')
  await add.getByRole('button', { name: 'Enregistrer' }).click()
  await add.waitFor({ state: 'hidden' })
  const item = await one(admin.from('workout_exercises').select('*').eq('workout_id', workout.id).single())
  const kinds = item.set_plan.map((s) => `${s.kind}:${s.rep_min}:${s.target_weight_kg ?? ''}:${s.work_pct ?? ''}`)
  assert(kinds.join(' ') === 'warmup:8:20: ramp:5::70 ramp:3::85 normal:5:100: normal:5:100: normal:5:100:', 'plan enregistré : échauffement, 2 montées, 3 séries de travail')
  assert(item.target_sets === 6 && item.rep_min === 5 && Number(item.target_weight_kg) === 100, 'résumé : la série de travail')
  const row = card.locator('li.plan-row', { hasText: 'Squat barre' })
  await row.getByText('3 × 5, 100 kg').waitFor()
  assert(await row.getByRole('list', { name: 'Échauffement et montée en gamme, Squat barre' }).getByRole('listitem').count() === 3, 'le programme résume les séries de travail et liste la préparation')
  await shot(coach, 'echauffement-programme')

  step('Le coach rouvre l’exercice : toujours en réglage simple, préparation conservée')
  await row.getByRole('button', { name: 'Modifier' }).click()
  const edit = coach.getByRole('dialog', { name: 'Modifier l’exercice' })
  assert(await edit.getByLabel('Séries').inputValue() === '3', '3 séries de travail')
  const prepEdit = edit.getByRole('group', { name: 'Échauffement et montée en gamme (facultatif)' })
  assert(await prepEdit.getByLabel('Charge, échauffement 1').inputValue() === '20', 'échauffement à 20 kg')
  assert(await prepEdit.getByLabel('% de la charge de travail, montée en gamme 3').inputValue() === '85', 'montée à 85 %')
  await edit.getByLabel('Régler série par série').check()
  assert(await edit.getByLabel('Séries').inputValue() === '6', 'série par série : la préparation devient les 3 premières séries')
  assert(await edit.getByLabel('Type, série 2').inputValue() === 'ramp', 'série 2 : montée en gamme')
  assert(await edit.getByLabel('% de la charge de travail (facultatif), série 3').inputValue() === '85', 'série 3 : 85 % de la charge de travail')
  await shot(coach, 'echauffement-serie-par-serie')
  await edit.getByLabel('Régler série par série').uncheck()
  assert(await edit.getByLabel('Séries').inputValue() === '3', 'retour au réglage simple : 3 séries de travail, préparation gardée')
  await edit.getByRole('button', { name: 'Fermer' }).click()

  step('L’athlète fait la séance : préparation à part, charges qui suivent la série de travail')
  const athleteContext = await browser.newContext({ locale: 'fr-FR', timezoneId: 'Europe/Paris', ...devices['Pixel 7'] })
  const page = await athleteContext.newPage()
  watch(page)
  await login(page, ATHLETE)
  await page.getByRole('heading', { name: HOME_DATE, level: 1 }).waitFor()
  await page.getByRole('button', { name: 'Démarrer Jambes' }).click()
  await page.getByRole('button', { name: 'C’est parti' }).click()
  const block = page.getByRole('region', { name: 'Squat barre' })
  await block.waitFor()
  const weight = (label) => block.getByLabel(`Charge, Squat barre, ${label}`).inputValue()
  assert(await weight('échauffement 1') === '20', 'échauffement : 20 kg')
  assert(await weight('montée en gamme 2') === '70' && await weight('montée en gamme 3') === '85', 'montées : 70 et 85 kg')
  assert(await weight('série 1') === '100', 'série de travail 1 : 100 kg')
  assert(await block.getByRole('rowheader', { name: 'Séries de travail' }).isVisible(), 'les séries de travail sont séparées de la préparation')
  const sets = await one(admin.from('session_sets').select('set_kind, work_pct').eq('exercise_id', squat).order('set_number'))
  assert(sets.map((s) => `${s.set_kind}:${s.work_pct ?? ''}`).join(' ') === 'warmup: ramp:70 ramp:85 normal: normal: normal:', 'séance : types et % recopiés')

  await block.getByLabel('Charge, Squat barre, série 1').fill('110')
  await block.getByLabel('Charge, Squat barre, série 1').blur()
  await page.waitForFunction(() => document.querySelector('input[aria-label="Charge, Squat barre, montée en gamme 3"]')?.value === '92,5')
  assert(await weight('montée en gamme 2') === '77,5', 'série de travail à 110 kg : montée 2 à 77,5 kg (70 %)')
  assert(await weight('montée en gamme 3') === '92,5', 'montée 3 à 92,5 kg (85 %)')
  await block.getByRole('checkbox', { name: 'Série faite, Squat barre, échauffement 1' }).check({ force: true })
  await block.getByText('Montée en gamme 2 : 70 % de 110 kg (série de travail 1)').waitFor()
  assert(true, 'rappel du calcul pour la prochaine montée')
  await page.getByRole('button', { name: 'Passer' }).click().catch(() => {})
  await shot(page, 'echauffement-seance')
  const saved = await one(admin.from('session_sets').select('weight_kg').eq('exercise_id', squat).order('set_number'))
  assert(saved.map((s) => Number(s.weight_kg)).join(' ') === '20 77.5 92.5 110 100 100', 'charges enregistrées en base')

  assert(errors.length === 0, `aucune erreur dans la console${errors.length ? ` : ${errors.join(' | ')}` : ''}`)
  console.log('\nÉchauffement et montée en gamme : tout est vert.')
} finally {
  await browser.close()
  server.kill()
}
