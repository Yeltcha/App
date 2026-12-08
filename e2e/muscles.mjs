// Test de bout en bout : plusieurs muscles par exercice.
// Le coach choisit un muscle principal et des muscles secondaires dans la fiche d'un exercice ;
// la bibliothèque les affiche, les filtre et les range par muscle ; la recherche de séance libre les retrouve.
// Prérequis : `npx supabase start`, puis `npm run build`.
// Lance : `npm run test:e2e:muscles` (la base locale est réinitialisée).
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
const { error } = await admin.auth.admin.createUser({
  email: COACH.email, password: COACH.password, email_confirm: true, user_metadata: { full_name: COACH.name },
})
if (error) throw error
await one(admin.from('gyms').insert({ name: 'Salle Centre' }))

const server = spawn('npx', ['vite', 'preview', '--host', '127.0.0.1', '--port', '5173', '--strictPort'], { stdio: 'ignore' })
for (let i = 0; i < 50; i++) {
  try { if ((await fetch(APP)).ok) break } catch { /* pas encore prêt */ }
  await new Promise((r) => setTimeout(r, 200))
}

const browser = await chromium.launch()
const errors = []
const shot = (page, name) => page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true })
const exerciseRow = async (name) => one(admin.from('exercises').select('muscle_group, secondary_muscles').eq('name', name).single())

try {
  const context = await browser.newContext({ locale: 'fr-FR', timezoneId: 'Europe/Paris', viewport: { width: 1280, height: 860 }, deviceScaleFactor: 2 })
  const coach = await context.newPage()
  coach.on('pageerror', (e) => errors.push(e.message))
  coach.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(m.text()) })
  const card = (name) => coach.locator('li.card', { has: coach.getByText(name, { exact: true }) })

  step('Bibliothèque : les muscles secondaires sont affichés sur chaque exercice')
  await coach.goto(APP)
  await coach.getByLabel('Email').fill(COACH.email)
  await coach.getByLabel('Mot de passe').fill(COACH.password)
  await coach.getByRole('button', { name: 'Se connecter' }).click()
  await coach.getByRole('group', { name: 'Espace' }).getByRole('button', { name: 'Coach' }).click()
  await coach.getByRole('navigation', { name: 'Espace coach' }).getByRole('link', { name: 'Exercices' }).click()
  await card('Développé couché barre').first().waitFor()
  assert(await card('Développé couché barre').getByText('Pectoraux + triceps, épaules').isVisible(), 'Développé couché barre : « Pectoraux + triceps, épaules »')

  step('Nouvel exercice avec plusieurs muscles')
  await coach.getByRole('button', { name: '+ Nouvel exercice' }).click()
  const dialog = coach.getByRole('dialog', { name: 'Nouvel exercice' })
  await dialog.getByLabel('Nom de l’exercice').fill('Pompes lestées')
  await dialog.getByLabel('Muscle principal').selectOption('pectoraux')
  const picker = dialog.getByRole('group', { name: 'Muscles annexes (facultatif)' })
  assert(await picker.getByRole('button', { name: 'Pectoraux' }).count() === 0, 'le muscle principal n’est pas proposé en secondaire')
  await picker.getByRole('button', { name: 'Triceps' }).click()
  await picker.getByRole('button', { name: 'Épaules' }).click()
  await picker.getByRole('button', { name: 'Abdominaux' }).click()
  await picker.getByRole('button', { name: 'Abdominaux' }).click()
  assert(await picker.getByRole('button', { name: 'Triceps', pressed: true }).isVisible(), 'Triceps choisi')
  assert(await picker.getByRole('button', { name: 'Abdominaux', pressed: false }).isVisible(), 'un second clic retire le muscle')
  await dialog.getByText('En plus du principal : triceps, épaules.').waitFor()
  assert(true, 'le résumé des muscles choisis est affiché')
  await dialog.getByText('Non', { exact: true }).click()
  await dialog.getByText('Poids du corps', { exact: true }).click()
  await dialog.screenshot({ path: `${SHOTS}/muscles-fiche-exercice.png` })
  await dialog.getByRole('button', { name: 'Enregistrer l’exercice' }).click()
  await dialog.waitFor({ state: 'hidden' })
  let row = await exerciseRow('Pompes lestées')
  assert(row.muscle_group === 'pectoraux' && row.secondary_muscles.join() === 'epaules,triceps', 'enregistré : pectoraux, puis épaules et triceps (ordre des zones)')
  await card('Pompes lestées').getByText('Pectoraux + épaules, triceps').waitFor()
  assert(true, 'la carte affiche les trois muscles')

  step('Modifier : changer le muscle principal')
  await card('Pompes lestées').getByRole('button', { name: 'Modifier' }).click()
  const edit = coach.getByRole('dialog', { name: 'Modifier l’exercice' })
  const editPicker = edit.getByRole('group', { name: 'Muscles annexes (facultatif)' })
  assert(await editPicker.getByRole('button', { name: 'Triceps', pressed: true }).isVisible(), 'les muscles secondaires enregistrés sont cochés')
  await edit.getByLabel('Muscle principal').selectOption('triceps')
  assert(await editPicker.getByRole('button', { name: 'Triceps' }).count() === 0, 'le nouveau muscle principal sort des secondaires')
  await editPicker.getByRole('button', { name: 'Pectoraux' }).click()
  await edit.getByRole('button', { name: 'Enregistrer l’exercice' }).click()
  await edit.waitFor({ state: 'hidden' })
  row = await exerciseRow('Pompes lestées')
  assert(row.muscle_group === 'triceps' && row.secondary_muscles.join() === 'pectoraux,epaules', 'enregistré : triceps, puis pectoraux et épaules')

  step('Filtre et tri par muscle')
  await coach.getByLabel('Muscle', { exact: true }).selectOption('triceps')
  await card('Développé couché barre').waitFor()
  assert(await card('Dips').isVisible(), 'filtre Triceps : Dips (principal)')
  assert(await card('Développé couché barre').isVisible(), 'filtre Triceps : Développé couché barre (secondaire)')
  await coach.getByRole('button', { name: 'Muscle', exact: true }).click()
  assert(await coach.locator('.muscle-heading').count() === 1, 'trié par muscle avec un filtre : seulement le groupe Triceps')
  const also = coach.getByRole('list', { name: 'Triceps en muscle annexe' })
  assert(await also.getByText('Développé couché barre', { exact: true }).isVisible(), 'Développé couché barre rangé sous « En muscle annexe »')
  await shot(coach, 'muscles-tri-filtre')
  await coach.getByLabel('Muscle', { exact: true }).selectOption('')
  const headings = await coach.locator('.muscle-heading').allTextContents()
  assert(headings.some((h) => h.startsWith('Avant-bras')), 'sans filtre : un groupe pour chaque muscle sollicité, même seulement en secondaire (Avant-bras)')
  await shot(coach, 'muscles-tri')

  step('Séance libre : la recherche retrouve les muscles secondaires')
  await coach.getByRole('group', { name: 'Espace' }).getByRole('button', { name: 'Athlète' }).click()
  await coach.getByRole('navigation', { name: 'Navigation principale' }).getByRole('link', { name: 'Séance', exact: true }).click()
  await coach.getByRole('button', { name: 'Démarrer une séance libre' }).click()
  await coach.locator('#gym option', { hasText: 'Salle Centre' }).waitFor({ state: 'attached' })
  await coach.getByLabel('Dans quelle salle es-tu ?').selectOption({ label: 'Salle Centre' })
  await coach.getByRole('button', { name: 'C’est parti' }).click()
  await coach.getByRole('button', { name: 'Ajouter un exercice' }).click()
  const search = coach.getByRole('dialog', { name: 'Ajouter un exercice' })
  await search.getByRole('searchbox', { name: 'Rechercher un exercice' }).fill('triceps')
  const results = search.getByRole('list', { name: 'Résultats' })
  await results.getByRole('button', { name: /Développé couché barre/ }).waitFor()
  const names = await results.locator('strong').allTextContents()
  assert(names.indexOf('Dips') < names.indexOf('Développé couché barre'), 'les exercices dont c’est le muscle principal passent avant')
  assert(await results.getByText('Triceps + pectoraux, épaules').first().isVisible(), 'chaque résultat affiche ses muscles')
  await search.screenshot({ path: `${SHOTS}/muscles-recherche-seance.png` })

  assert(errors.length === 0, `aucune erreur dans la console${errors.length ? ` : ${errors.join(' | ')}` : ''}`)
  console.log('\nTout est bon.')
} catch (e) {
  await browser.contexts()[0]?.pages()[0]?.screenshot({ path: `${SHOTS}/muscles-echec.png`, fullPage: true })
  throw e
} finally {
  await browser.close()
  server.kill()
}
