// Test de bout en bout de la séance libre : « Ajouter un exercice » ouvre une recherche
// parmi tous les exercices (avec ou sans machine) ; l'aide au chargement de la barre ne s'affiche que pour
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

// Machines : chaque exercice sur machine a ses positions et ses marques
const exercises = await one(admin.from('exercises').select('id, name'))
const exerciseId = (name) => {
  const found = exercises.find((e) => e.name === name)
  if (!found) throw new Error(`Exercice introuvable : ${name}`)
  return found.id
}
const onMachine = (name, fields) => one(admin.from('exercises').update({ requires_equipment: true, material: null, ...fields }).eq('id', exerciseId(name)))
await onMachine('Presse à cuisses', { positions: ['allonge'], brands: ['Technogym'] })
await onMachine('Pec deck', { positions: ['assis'], brands: ['Technogym'] })
await onMachine('Leg curl', { positions: ['assis', 'allonge'], brands: ['Matrix', 'Technogym'] })
const [viking] = await one(admin.from('exercises').insert([
  { name: 'Viking press', muscle_group: 'epaules', secondary_muscles: ['triceps'], requires_equipment: true, positions: ['debout'], brands: ['GYM80'] },
  { name: 'Presse Hammer', muscle_group: 'quadriceps', secondary_muscles: [], requires_equipment: true, positions: ['allonge'], brands: ['Hammer Strength'] },
]).select().order('name', { ascending: false }))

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

  step('Séance libre : un bouton « Ajouter un exercice », sans catalogue')
  await athlete.goto(APP)
  await athlete.getByLabel('Email').fill(ATHLETE.email)
  await athlete.getByLabel('Mot de passe').fill(ATHLETE.password)
  await athlete.getByRole('button', { name: 'Se connecter' }).click()
  await athlete.getByRole('navigation', { name: 'Navigation principale' }).getByRole('link', { name: 'Séance' }).click()
  await athlete.getByRole('button', { name: 'Démarrer une séance libre' }).click()
  assert(await athlete.getByLabel('Dans quelle salle es-tu ?').count() === 0, 'plus de choix de salle au démarrage')
  await athlete.getByRole('button', { name: 'C’est parti' }).click()
  await athlete.getByRole('heading', { name: 'Aucun exercice pour l’instant' }).waitFor()
  assert(await athlete.getByRole('searchbox').count() === 0, 'plus de catalogue ni de recherche affichés d’emblée')
  await shot(athlete, 'libre-vide')

  step('La recherche propose tous les exercices, avec ou sans machine')
  await athlete.getByRole('button', { name: 'Ajouter un exercice' }).click()
  const dialog = athlete.getByRole('dialog', { name: 'Ajouter un exercice' })
  const search = dialog.getByRole('searchbox', { name: 'Rechercher un exercice' })
  await search.waitFor()
  assert(await search.evaluate((el) => el === document.activeElement), 'le champ de recherche a le focus')
  await dialog.getByRole('region', { name: 'Pectoraux' }).waitFor()
  await shot(athlete, 'libre-recherche')
  const results = dialog.getByRole('list', { name: 'Résultats' })
  await search.fill('leg curl')
  await results.getByRole('button', { name: 'Leg curl, Matrix, Technogym · assis ou allongé' }).waitFor()
  assert(true, 'une machine montre toutes ses marques et positions')
  await search.fill('presse')
  await results.getByRole('button', { name: 'Presse à cuisses, Technogym · allongé' }).waitFor()
  await results.getByRole('button', { name: 'Presse Hammer, Hammer Strength · allongé' }).waitFor()
  assert(true, 'toutes les machines sont proposées, quelle que soit la marque')
  await search.fill('developpe militaire')
  await results.getByRole('button', { name: 'Développé militaire barre, Barre olympique' }).waitFor()
  const militaire = (await results.getByRole('button').allTextContents()).join('|')
  assert(militaire === 'Développé militaire barreÉpaules + tricepsBarre olympique', 'recherche sans accents, avec le matériel de l’exercice')
  await search.fill('gym80 debout')
  await results.getByRole('button', { name: 'Viking press, GYM80 · debout' }).waitFor()
  assert(true, 'recherche par marque et position')
  await search.fill('zzzz')
  await dialog.getByText('Aucun exercice ne correspond.').waitFor()
  assert(true, 'aucun résultat : message clair')

  step('Choisir un exercice sur machine')
  await search.fill('pec')
  await shot(athlete, 'libre-resultats')
  await results.getByRole('button', { name: 'Pec deck, Technogym · assis' }).click()
  const pec = athlete.getByRole('region', { name: 'Pec deck' })
  await pec.waitFor()
  await pec.getByText('Technogym · assis').waitFor()
  assert(true, 'la marque et la position de la machine sont rappelées')

  step('Ajouter un exercice sans machine')
  await athlete.getByRole('button', { name: '+ Ajouter un exercice' }).click()
  await search.fill('squat barre')
  await results.getByRole('button', { name: 'Squat barre, Barre olympique' }).click()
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
  assert((await menu.getByRole('button').allTextContents()).join('|') === 'Changer d’exercice|Descendre|Commentaire|Tempo|Test 1RM|Supprimer l’exercice', 'menu Options : changer, descendre, commentaire, tempo, test 1RM, supprimer')
  await shot(athlete, 'libre-options')
  await menu.getByRole('button', { name: 'Ajouter un commentaire, Pec deck' }).click()
  assert(!(await menu.isVisible()), 'le menu se referme après un choix')
  await pec.getByLabel('Commentaire (facultatif), Pec deck').fill('Siège cran 4')
  await pec.getByLabel('Commentaire (facultatif), Pec deck').blur()
  await athlete.waitForTimeout(500)
  await athlete.reload()
  assert(await pec.getByLabel('Commentaire (facultatif), Pec deck').inputValue() === 'Siège cran 4', 'commentaire enregistré et toujours affiché')
  await pec.getByRole('button', { name: 'Options, Pec deck' }).click()
  assert((await menu.getByRole('button').allTextContents()).join('|') === 'Changer d’exercice|Descendre|Tempo|Test 1RM|Supprimer l’exercice', 'le commentaire ouvert n’est plus proposé dans le menu')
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

  step('Options : position, marque, ordre, remplacement et suppression')
  await athlete.getByRole('button', { name: '+ Ajouter un exercice' }).click()
  await search.fill('leg curl')
  await results.getByRole('button', { name: 'Leg curl, Matrix, Technogym · assis ou allongé' }).click()
  const legCurl = athlete.getByRole('region', { name: 'Leg curl' })
  await legCurl.waitFor()
  const legMenu = legCurl.locator('.options-menu')
  await legCurl.getByRole('button', { name: 'Options, Leg curl' }).click()
  assert((await legMenu.getByRole('button').allTextContents()).join('|') === 'Changer de position|Changer de marque|Changer d’exercice|Monter|Commentaire|Tempo|Test 1RM|Supprimer l’exercice',
    'machine à plusieurs positions et marques : changer de position et de marque ; dernier exercice : seulement Monter')
  await legMenu.getByRole('button', { name: 'Changer de position, Leg curl' }).click()
  await athlete.getByRole('dialog', { name: 'Position sur la machine' }).getByText('Allongé', { exact: true }).click()
  await legCurl.getByText('Matrix, Technogym · allongé').waitFor()
  await legCurl.getByRole('button', { name: 'Options, Leg curl' }).click()
  await legMenu.getByRole('button', { name: 'Changer de marque, Leg curl' }).click()
  await athlete.getByRole('dialog', { name: 'Marque de la machine' }).getByText('Technogym', { exact: true }).click()
  await legCurl.getByText('Technogym · allongé', { exact: true }).waitFor()
  await legCurl.getByLabel('Charge, Leg curl, série 1').fill('40')
  await legCurl.getByLabel('Charge, Leg curl, série 1').blur()
  await legCurl.getByRole('button', { name: 'Ajouter une série' }).click()
  await athlete.reload()
  await legCurl.getByText('Technogym · allongé', { exact: true }).waitFor()
  assert(true, 'position et marque choisies, gardées au rechargement et sur les nouvelles séries')
  await shot(athlete, 'options-position-marque')

  // Noms des exercices dans l'ordre de la séance (sans leur numéro)
  const order = () => athlete.locator('.exercise-block h2').evaluateAll((hs) => hs.map((h) => [...h.childNodes].filter((n) => !(n instanceof Element && n.classList.contains('station'))).map((n) => n.textContent).join('').trim()).join('|'))
  const waitOrder = async (expected) => {
    for (let i = 0; i < 40 && await order() !== expected; i++) await athlete.waitForTimeout(100)
    return order()
  }
  assert(await order() === 'Pec deck|Squat barre|Leg curl', 'ordre de départ')
  await legCurl.getByRole('button', { name: 'Options, Leg curl' }).click()
  await legMenu.getByRole('button', { name: 'Monter dans la séance, Leg curl' }).click()
  assert(await waitOrder('Pec deck|Leg curl|Squat barre') === 'Pec deck|Leg curl|Squat barre', 'Leg curl remonté d’une place')
  await legCurl.getByRole('button', { name: 'Options, Leg curl' }).click()
  await legMenu.getByRole('button', { name: 'Descendre dans la séance, Leg curl' }).click()
  assert(await waitOrder('Pec deck|Squat barre|Leg curl') === 'Pec deck|Squat barre|Leg curl', 'puis redescendu')

  await legCurl.getByRole('button', { name: 'Options, Leg curl' }).click()
  await legMenu.getByRole('button', { name: 'Changer d’exercice, Leg curl' }).click()
  const replace = athlete.getByRole('dialog', { name: 'Remplacer Leg curl' })
  await replace.getByRole('searchbox', { name: 'Rechercher un exercice' }).fill('leg curl')
  await replace.getByText('Aucun exercice ne correspond.').waitFor()
  assert(true, 'l’exercice actuel n’est pas proposé pour se remplacer lui-même')
  await replace.getByRole('searchbox', { name: 'Rechercher un exercice' }).fill('presse a cuisses')
  await replace.getByRole('button', { name: /^Presse à cuisses,/ }).click()
  const presse = athlete.getByRole('region', { name: 'Presse à cuisses' })
  await presse.waitFor()
  assert(await athlete.getByRole('region', { name: 'Leg curl' }).count() === 0, 'Leg curl remplacé par la presse, à la même place')
  assert(await presse.getByLabel('Charge, Presse à cuisses, série 1').inputValue() === '0', 'la charge du leg curl n’est pas reprise sur la presse')
  assert(await presse.locator('.sets-table tbody tr').count() === 2, 'les deux séries passent à la presse')
  await presse.getByText('Technogym · allongé').waitFor()
  assert(true, 'la presse reprend sa propre fiche (pas la marque choisie pour le leg curl)')
  await shot(athlete, 'options-remplacement')

  await presse.getByRole('button', { name: 'Options, Presse à cuisses' }).click()
  await presse.locator('.options-menu').getByRole('button', { name: 'Supprimer l’exercice, Presse à cuisses' }).click()
  await athlete.getByRole('dialog', { name: 'Supprimer Presse à cuisses ?' }).getByRole('button', { name: 'Supprimer' }).click()
  await presse.waitFor({ state: 'detached' })
  assert(await waitOrder('Pec deck|Squat barre') === 'Pec deck|Squat barre', 'exercice supprimé depuis le menu')
  await shot(athlete, 'libre-seance')
  await athlete.getByRole('button', { name: 'Abandonner' }).click()
  await athlete.getByRole('dialog').getByRole('button', { name: 'Abandonner' }).click()
  await athlete.getByRole('heading', { name: HOME_DATE, level: 1 }).waitFor()

  step('Séance programmée : disques seulement pour la force à la barre libre')
  const program = await one(admin.from('programs').insert({ name: 'Force', athlete_id: athleteId, created_by: athleteId }).select().single())
  const workout = await one(admin.from('workouts').insert({ program_id: program.id, name: 'Haut et bas', position: 0 }).select().single())
  await one(admin.from('workout_exercises').insert([
    { workout_id: workout.id, exercise_id: exerciseId('Squat barre'), position: 0, target_sets: 3, rep_min: 5, target_weight_kg: 100, specialty: 'force' },
    { workout_id: workout.id, exercise_id: exerciseId('Développé couché barre'), position: 1, target_sets: 3, rep_min: 8, target_weight_kg: 80, specialty: 'bodybuilding' },
    { workout_id: workout.id, exercise_id: viking.id, position: 2, target_sets: 3, rep_min: 5, target_weight_kg: 60, specialty: 'force' },
  ]))
  await athlete.reload()
  const plan = athlete.getByRole('list', { name: 'Exercices de Haut et bas' })
  await plan.waitFor()
  assert(await plan.getByRole('img', { name: /Chargement de la barre/ }).count() === 1, 'accueil : un seul schéma de disques (squat en force)')
  await athlete.getByRole('button', { name: 'Démarrer Haut et bas' }).click()
  await athlete.getByRole('button', { name: 'C’est parti' }).click()
  await athlete.getByRole('region', { name: 'Squat barre' }).waitFor()
  assert(await athlete.getByRole('region', { name: 'Squat barre' }).getByRole('img', { name: /Chargement de la barre/ }).count() === 1, 'squat en force à la barre libre : schéma des disques')
  assert(await athlete.getByRole('region', { name: 'Développé couché barre' }).getByRole('img', { name: /Chargement de la barre/ }).count() === 0, 'développé couché en bodybuilding : pas de disques')
  assert(await athlete.getByRole('region', { name: 'Viking press' }).getByRole('img', { name: /Chargement de la barre/ }).count() === 0, 'Viking press (machine) en force : pas de disques')
  await shot(athlete, 'seance-disques-force')
  assert(errors.length === 0, `aucune erreur dans la console${errors.length ? ` : ${errors.join(' | ')}` : ''}`)
} finally {
  await browser.close()
  server.kill()
}
console.log('\nSéance libre, disques et options : tout est bon.')
