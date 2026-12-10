// Test de bout en bout du cardio : le coach programme des intervalles (distance, temps, watts),
// l'athlète saisit son réalisé en séance, puis le retrouve dans l'historique.
// Prérequis : `npx supabase start`, puis `npm run build`.
// Lance : `npm run test:e2e:cardio` (la base locale est réinitialisée).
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
const ids = {}
for (const [key, u] of [['coach', COACH], ['athlete', ATHLETE]]) {
  const { data, error } = await admin.auth.admin.createUser({
    email: u.email, password: u.password, email_confirm: true, user_metadata: { full_name: u.name },
  })
  if (error) throw error
  ids[key] = data.user.id
}
await one(admin.from('profiles').update({ coach_id: ids.coach }).eq('id', ids.athlete))

step('Bibliothèque : disciplines et ergomètres cardio fournis')
const cardio = await one(admin.from('exercises').select('name').eq('muscle_group', 'cardio'))
const names = cardio.map((e) => e.name)
assert(['SkiErg', 'BikeErg', 'Assault Bike', 'Echo Bike', 'Tapis de course', 'Course à pied', 'Rameur'].every((n) => names.includes(n)),
  `${names.length} exercices cardio, dont SkiErg, BikeErg, Assault Bike, Echo Bike`)
const program = await one(admin.from('programs').insert({ name: 'Conditioning', created_by: ids.coach }).select().single())
await one(admin.from('program_athletes').insert({ program_id: program.id, athlete_id: ids.athlete }).select().single())
const workout = await one(admin.from('workouts').insert({ program_id: program.id, name: 'Moteur', position: 0 }).select().single())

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
const itemsOf = () => one(admin.from('workout_exercises').select('*').eq('workout_id', workout.id).order('position'))

try {
  const coachContext = await browser.newContext({ locale: 'fr-FR', timezoneId: 'Europe/Paris', viewport: { width: 1280, height: 900 }, deviceScaleFactor: 2 })
  const coach = await coachContext.newPage()
  watch(coach)

  step('Le coach programme un SkiErg : 8 × 500 m en 1:45')
  await coach.goto(APP)
  await coach.getByLabel('Email').fill(COACH.email)
  await coach.getByLabel('Mot de passe').fill(COACH.password)
  await coach.getByRole('button', { name: 'Se connecter' }).click()
  await coach.getByRole('group', { name: 'Espace' }).getByRole('button', { name: 'Coach' }).click()
  await coach.goto(`${APP}/programmes/${program.id}`)
  await coach.getByRole('button', { name: '+ Ajouter un exercice' }).click()
  const dialog = coach.getByRole('dialog')
  await dialog.getByLabel('Exercice').selectOption({ label: 'SkiErg' })
  assert(await dialog.getByRole('radio', { name: 'Cardio' }).isChecked(), 'un exercice du groupe Cardio passe en spécialité Cardio')
  await dialog.getByLabel('Intervalles', { exact: true }).fill('8')
  await dialog.getByLabel('Repos entre intervalles (s)').fill('90')
  await dialog.getByLabel('Distance (m)', { exact: true }).fill('500')
  await dialog.getByLabel('Temps', { exact: true }).fill('1:45')
  await shot(coach, 'cardio-editeur')
  await dialog.getByRole('button', { name: 'Enregistrer' }).click()
  await coach.getByText('8 × 500 m en 1:45').waitFor()
  let [ski] = await itemsOf()
  assert(ski.specialty === 'cardio' && ski.set_plan.length === 8 && ski.set_plan.every((s) => s.distance_m === 500 && s.duration_sec === 105),
    'objectifs enregistrés pour chacun des 8 intervalles')

  step('Assault Bike réglé intervalle par intervalle : échauffement, puis 30 s à 300 W')
  await coach.getByRole('button', { name: '+ Ajouter un exercice' }).click()
  await dialog.getByLabel('Exercice').selectOption({ label: 'Assault Bike' })
  await dialog.getByLabel('Intervalles', { exact: true }).fill('3')
  await dialog.getByLabel('Repos entre intervalles (s)').fill('30')
  await dialog.getByLabel('Temps', { exact: true }).fill('30 s')
  await dialog.getByLabel('Watts', { exact: true }).fill('300')
  await dialog.getByLabel('Régler intervalle par intervalle').check()
  await dialog.getByLabel('Type, intervalle 1').selectOption('warmup')
  await dialog.getByLabel('Temps, intervalle 1').fill('5 min')
  await dialog.getByLabel('Watts, intervalle 1').fill('')
  await dialog.getByLabel('Calories, intervalle 3').fill('abc')
  await dialog.getByRole('button', { name: 'Enregistrer' }).click()
  await dialog.getByText('Intervalle 3 : calories invalides').waitFor()
  assert(true, 'saisie invalide signalée sur son intervalle')
  await dialog.getByLabel('Calories, intervalle 3').fill('')
  await dialog.getByLabel('Watts, intervalle 2').fill('')
  await dialog.getByLabel('Temps, intervalle 2').fill('')
  await dialog.getByRole('button', { name: 'Enregistrer' }).click()
  await dialog.getByText('Intervalle 2 : indique au moins un objectif').waitFor()
  assert(true, 'un intervalle sans objectif est refusé')
  await dialog.getByLabel('Temps, intervalle 2').fill('30 s')
  await dialog.getByLabel('Watts, intervalle 2').fill('300')
  await shot(coach, 'cardio-editeur-intervalles')
  await dialog.getByRole('button', { name: 'Enregistrer' }).click()
  await coach.getByText('3 intervalles réglés un par un').waitFor()
  const bike = (await itemsOf())[1]
  assert(bike.set_plan.map((s) => `${s.kind} ${s.duration_sec} ${s.watts}`).join(',') === 'warmup 300 null,normal 30 300,normal 30 300',
    'échauffement de 5 min puis 2 × 30 s à 300 W')
  await shot(coach, 'cardio-programme')

  step('Rouvrir le SkiErg : les objectifs communs sont relus')
  await coach.getByRole('button', { name: 'Modifier' }).first().click()
  assert(await dialog.getByLabel('Distance (m)', { exact: true }).inputValue() === '500' && await dialog.getByLabel('Temps', { exact: true }).inputValue() === '1:45', 'distance et temps relus')
  assert(!(await dialog.getByLabel('Régler intervalle par intervalle').isChecked()), 'intervalles identiques : réglage commun')
  await dialog.getByRole('button', { name: 'Enregistrer' }).click()
  await coach.getByText('8 × 500 m en 1:45').waitFor()
  ;[ski] = await itemsOf()
  assert(ski.set_plan.length === 8, 'toujours 8 intervalles')

  step('L’athlète fait sa séance et saisit son réalisé')
  const athleteContext = await browser.newContext({ locale: 'fr-FR', timezoneId: 'Europe/Paris', ...devices['Pixel 7'] })
  const athlete = await athleteContext.newPage()
  watch(athlete)
  await athlete.goto(APP)
  await athlete.getByLabel('Email').fill(ATHLETE.email)
  await athlete.getByLabel('Mot de passe').fill(ATHLETE.password)
  await athlete.getByRole('button', { name: 'Se connecter' }).click()
  await athlete.getByRole('heading', { name: HOME_DATE, level: 1 }).waitFor()
  await athlete.goto(`${APP}/seance`)
  // Séances en cartes empilées : on sort la carte de la pile si besoin, puis on la démarre
  const card = athlete.getByRole('list', { name: 'Séances du programme' }).locator('.wallet-card', { hasText: 'Moteur' })
  if (await card.locator('.wallet-head[aria-expanded="false"]').count()) await card.locator('.wallet-head').click()
  await card.getByRole('button', { name: /^Démarrer / }).click()
  await athlete.getByRole('button', { name: 'C’est parti' }).click()
  await athlete.getByRole('heading', { name: 'SkiErg' }).waitFor()
  const session = await one(admin.from('sessions').select('id').eq('athlete_id', ids.athlete).is('ended_at', null).single())
  const sets = await one(admin.from('session_sets').select('*').eq('session_id', session.id).order('exercise_position').order('set_number'))
  const skiSets = sets.filter((s) => s.exercise_position === 0)
  assert(skiSets.length === 8 && skiSets.every((s) => s.target_distance_m === 500 && s.distance_m === 500 && s.duration_sec === 105 && s.specialty === 'cardio'),
    'objectif copié sur chaque intervalle, réalisé prérempli')
  await athlete.getByText('500 m en 1:45').first().waitFor()
  assert(await athlete.getByLabel('Temps, SkiErg, intervalle 1').inputValue() === '1:45', 'temps prérempli')
  await athlete.getByLabel('Temps, SkiErg, intervalle 1').fill('1:42')
  await athlete.getByLabel('Temps, SkiErg, intervalle 1').blur()
  await athlete.getByLabel('Intervalle fait, SkiErg, intervalle 1').check()
  await athlete.getByLabel('Watts, Assault Bike, intervalle 2').fill('310')
  await athlete.getByLabel('Watts, Assault Bike, intervalle 2').blur()
  await athlete.getByLabel('Intervalle fait, Assault Bike, intervalle 2').check()
  await athlete.waitForTimeout(500)
  await shot(athlete, 'cardio-seance')
  const done = await one(admin.from('session_sets').select('*').eq('session_id', session.id).eq('done', true).order('exercise_position'))
  assert(done.length === 2 && done[0].duration_sec === 102 && done[1].watts === 310, 'réalisé enregistré : 1:42 au SkiErg, 310 W à l’Assault Bike')

  step('Fin de séance et historique')
  await athlete.getByRole('button', { name: 'Terminer la séance' }).click()
  await athlete.getByRole('button', { name: 'Enregistrer la séance' }).click()
  await athlete.getByText('500 m en 1:42').waitFor()
  await athlete.getByText('30 s à 310 W').waitFor()
  assert(true, 'historique : réalisé et objectif de chaque intervalle')
  await shot(athlete, 'cardio-historique')

  assert(errors.length === 0, `aucune erreur dans la console${errors.length ? ` : ${errors.join(' | ')}` : ''}`)
  console.log('\nCardio : tout est vert.')
} finally {
  await browser.close()
  server.kill()
}
