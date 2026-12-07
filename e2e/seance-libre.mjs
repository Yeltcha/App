// Test de bout en bout de la séance libre : après le choix d'une salle, le catalogue
// de ses machines apparaît ; l'aide au chargement de la barre ne s'affiche que pour
// la force à la barre libre ; les options d'exercice sont dans un menu « Options ».
// Prérequis : `npx supabase start`, puis `npm run build`.
// Lance : `npm run test:e2e:seance-libre` (la base locale est réinitialisée).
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
// L'API redémarre après la réinitialisation : on attend qu'elle réponde
for (let i = 0; i < 50; i++) {
  try { if (!(await admin.from('exercises').select('id').limit(1)).error) break } catch { /* pas encore prête */ }
  await new Promise((r) => setTimeout(r, 300))
}
const { data: created, error } = await admin.auth.admin.createUser({
  email: ATHLETE.email, password: ATHLETE.password, email_confirm: true, user_metadata: { full_name: ATHLETE.name },
})
if (error) throw error
const athleteId = created.user.id

// Salle avec deux marques et trois machines
const exercises = await one(admin.from('exercises').select('id, name'))
const exerciseId = (name) => {
  const found = exercises.find((e) => e.name === name)
  if (!found) throw new Error(`Exercice introuvable : ${name}`)
  return found.id
}
const gym = await one(admin.from('gyms').insert({ name: 'Salle Centre' }).select().single())
await one(admin.from('gyms').insert({ name: 'Salle Garage' }))
const [technogym, gym80] = await one(admin.from('gym_brands').insert([
  { gym_id: gym.id, name: 'Technogym' }, { gym_id: gym.id, name: 'GYM80' },
]).select().order('name', { ascending: false }))
const machines = await one(admin.from('equipment').insert([
  { gym_id: gym.id, name: 'Presse à cuisses 45°', brand_id: technogym.id, kind: 'machine' },
  { gym_id: gym.id, name: 'Pec deck', brand_id: technogym.id, kind: 'machine' },
  { gym_id: gym.id, name: 'Viking press', brand_id: gym80.id, kind: 'machine' },
]).select())
const machine = (name) => machines.find((m) => m.name === name).id
await one(admin.from('exercise_equipment').insert([
  { exercise_id: exerciseId('Presse à cuisses'), equipment_id: machine('Presse à cuisses 45°') },
  { exercise_id: exerciseId('Pec deck'), equipment_id: machine('Pec deck') },
  { exercise_id: exerciseId('Développé militaire barre'), equipment_id: machine('Viking press') },
]))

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

  step('Séance libre à la Salle Centre : le catalogue des machines apparaît')
  await athlete.goto(APP)
  await athlete.getByLabel('Email').fill(ATHLETE.email)
  await athlete.getByLabel('Mot de passe').fill(ATHLETE.password)
  await athlete.getByRole('button', { name: 'Se connecter' }).click()
  await athlete.getByRole('navigation', { name: 'Navigation principale' }).getByRole('link', { name: 'Séance' }).click()
  await athlete.getByRole('button', { name: 'Démarrer une séance libre' }).click()
  await athlete.getByLabel('Dans quelle salle es-tu ?').selectOption({ label: 'Salle Centre' })
  await athlete.getByRole('button', { name: 'C’est parti' }).click()
  const catalog = athlete.getByRole('group', { name: 'Machines de la salle' })
  await catalog.waitFor()
  assert(await athlete.getByRole('heading', { name: 'Machines de Salle Centre' }).isVisible(), 'le catalogue s’affiche dès le début de la séance')
  const brands = await catalog.locator('.catalog-brand-title').allTextContents()
  assert(brands.join('|') === 'GYM80|Technogym', 'machines rangées par marque')
  const machineNames = await catalog.locator('.catalog-name').allTextContents()
  assert(machineNames.join('|') === 'Viking press|Pec deck|Presse à cuisses 45°', 'toutes les machines de la salle sont listées')
  assert(await athlete.getByText('Exercices sans machine').isVisible(), 'les exercices sans machine suivent, repliés')
  await shot(athlete, 'libre-catalogue')

  step('Recherche dans le catalogue')
  await athlete.getByLabel('Rechercher un exercice, une machine ou un muscle').fill('viking')
  assert((await catalog.locator('.catalog-name').allTextContents()).join('|') === 'Viking press', 'recherche par nom de machine')
  await athlete.getByLabel('Rechercher un exercice, une machine ou un muscle').fill('')

  step('Choisir un exercice sur une machine')
  await catalog.getByRole('button', { name: 'Pec deck, sur Pec deck (Technogym)' }).click()
  const pec = athlete.getByRole('region', { name: 'Pec deck' })
  await pec.waitFor()
  await pec.getByText('Pec deck (Technogym)').waitFor()
  const [pecSet] = await one(admin.from('session_sets').select('equipment_id, exercise_id').eq('exercise_id', exerciseId('Pec deck')))
  assert(pecSet.equipment_id === machine('Pec deck'), 'l’exercice est enregistré avec sa machine')

  step('Ajouter un exercice : même catalogue dans la fenêtre')
  await athlete.getByRole('button', { name: '+ Ajouter un exercice' }).click()
  const dialog = athlete.getByRole('dialog')
  await dialog.getByRole('group', { name: 'Machines de la salle' }).waitFor()
  await dialog.getByLabel('Rechercher un exercice, une machine ou un muscle').fill('squat barre')
  await dialog.getByRole('list', { name: 'Exercices sans machine' }).getByRole('button', { name: /Squat barre/ }).click()
  const squat = athlete.getByRole('region', { name: 'Squat barre' })
  await squat.waitFor()
  await squat.getByLabel('Charge, Squat barre, série 1').fill('100')
  await squat.getByLabel('Charge, Squat barre, série 1').blur()
  assert(await squat.getByRole('img', { name: /Chargement de la barre/ }).count() === 0, 'séance libre (sans spécialité Force) : pas de schéma de disques')

  step('Options regroupées dans un menu')
  assert(await pec.getByRole('button', { name: /Ajouter un commentaire|Tester le 1RM|Ajouter un tempo/ }).count() === 0, 'commentaire, tempo et test 1RM ne sont plus affichés directement')
  await pec.getByRole('button', { name: 'Options, Pec deck' }).click()
  const menu = pec.locator('.options-menu')
  await menu.waitFor()
  assert((await menu.getByRole('button').allTextContents()).join('|') === 'Commentaire|Tempo|Test 1RM|Retirer l’exercice', 'menu Options : commentaire, tempo, test 1RM, retirer')
  await shot(athlete, 'libre-options')
  await menu.getByRole('button', { name: 'Ajouter un commentaire, Pec deck' }).click()
  assert(!(await menu.isVisible()), 'le menu se referme après un choix')
  await pec.getByLabel('Commentaire (facultatif), Pec deck').fill('Siège cran 4')
  await pec.getByLabel('Commentaire (facultatif), Pec deck').blur()
  await athlete.waitForTimeout(500)
  await athlete.reload()
  assert(await pec.getByLabel('Commentaire (facultatif), Pec deck').inputValue() === 'Siège cran 4', 'commentaire enregistré et toujours affiché')
  await pec.getByRole('button', { name: 'Options, Pec deck' }).click()
  assert((await menu.getByRole('button').allTextContents()).join('|') === 'Tempo|Test 1RM|Retirer l’exercice', 'le commentaire ouvert n’est plus proposé dans le menu')
  await menu.getByRole('button', { name: 'Tester le 1RM, Pec deck' }).click()
  await pec.getByText('Test 1RM', { exact: true }).waitFor()
  assert(true, 'le test 1RM s’ouvre depuis le menu')
  await pec.getByRole('button', { name: 'Annuler le test 1RM, Pec deck' }).click()
  await pec.getByRole('button', { name: 'Options, Pec deck' }).click()
  await menu.getByRole('button', { name: 'Ajouter un tempo, Pec deck' }).click()
  await pec.getByLabel('Tempo, Pec deck').fill('3010')
  await pec.getByRole('button', { name: 'OK' }).click()
  await pec.getByText('Tempo 3-0-1-0').waitFor()
  assert(true, 'le tempo s’ajoute depuis le menu')
  await shot(athlete, 'libre-seance')
  await athlete.getByRole('button', { name: 'Abandonner' }).click()
  await athlete.getByRole('dialog').getByRole('button', { name: 'Abandonner' }).click()
  await athlete.getByRole('heading', { name: /Bonjour/ }).waitFor()

  step('Séance programmée : disques seulement pour la force à la barre libre')
  const program = await one(admin.from('programs').insert({ name: 'Force', athlete_id: athleteId, created_by: athleteId }).select().single())
  const workout = await one(admin.from('workouts').insert({ program_id: program.id, name: 'Haut et bas', position: 0, gym_id: gym.id }).select().single())
  await one(admin.from('workout_exercises').insert([
    { workout_id: workout.id, exercise_id: exerciseId('Squat barre'), position: 0, target_sets: 3, rep_min: 5, target_weight_kg: 100, specialty: 'force' },
    { workout_id: workout.id, exercise_id: exerciseId('Développé couché barre'), position: 1, target_sets: 3, rep_min: 8, target_weight_kg: 80, specialty: 'bodybuilding' },
    { workout_id: workout.id, exercise_id: exerciseId('Développé militaire barre'), equipment_id: machine('Viking press'), position: 2, target_sets: 3, rep_min: 5, target_weight_kg: 60, specialty: 'force' },
  ]))
  await athlete.reload()
  const plan = athlete.getByRole('list', { name: 'Exercices de Haut et bas' })
  await plan.waitFor()
  assert(await plan.getByRole('img', { name: /Chargement de la barre/ }).count() === 1, 'accueil : un seul schéma de disques (squat en force)')
  await athlete.getByRole('button', { name: 'Démarrer Haut et bas' }).click()
  await athlete.getByRole('button', { name: 'C’est parti' }).click()
  await athlete.getByRole('region', { name: 'Squat barre' }).waitFor()
  assert(await athlete.locator('.page-head .meta').getByText('Salle Centre').isVisible(), 'la salle de la séance programmée est bien proposée par défaut')
  assert(await athlete.getByRole('region', { name: 'Squat barre' }).getByRole('img', { name: /Chargement de la barre/ }).count() === 1, 'squat en force à la barre libre : schéma des disques')
  assert(await athlete.getByRole('region', { name: 'Développé couché barre' }).getByRole('img', { name: /Chargement de la barre/ }).count() === 0, 'développé couché en bodybuilding : pas de disques')
  assert(await athlete.getByRole('region', { name: 'Développé militaire barre' }).getByRole('img', { name: /Chargement de la barre/ }).count() === 0, 'développé militaire sur la Viking press (machine) : pas de disques')
  await shot(athlete, 'seance-disques-force')
  assert(errors.length === 0, `aucune erreur dans la console${errors.length ? ` : ${errors.join(' | ')}` : ''}`)
} finally {
  await browser.close()
  server.kill()
}
console.log('\nSéance libre, disques et options : tout est bon.')
