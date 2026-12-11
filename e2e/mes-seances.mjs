// Test de bout en bout de « Mes séances » et du démarrage de séance : l'accueil mène au programme
// en cours, chaque séance montre l'aperçu de ses exercices (ici et dans la fenêtre de démarrage),
// une séance démarre avec seul le premier exercice déplié, et le « + » des drop sets prend
// toute la largeur de la série.
// Prérequis : `npx supabase start`, puis `npm run build`.
// Lance : `npm run test:e2e:mes-seances` (la base locale est réinitialisée).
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
const exercise = async (name) => (await one(admin.from('exercises').select('id').eq('name', name).single())).id
const program = await one(admin.from('programs').insert({ name: 'Haut / Bas', created_by: ids.coach }).select().single())
await one(admin.from('program_athletes').insert({ program_id: program.id, athlete_id: ids.athlete }).select().single())
const plan = [
  ['Haut du corps', [
    ['Développé couché barre', { target_sets: 4, rep_min: 6, rep_max: 8 }],
    ['Rowing barre', { target_sets: 4, rep_min: 8, rep_max: 10 }],
    ['Développé militaire barre', { target_sets: 3, rep_min: 8, rep_max: 10 }],
    ['Curl barre', { target_sets: 3, rep_min: 10, target_weight_kg: 30 }],
  ]],
  ['Bas du corps', [
    ['Squat barre', { target_sets: 5, rep_min: 5 }],
    ['Leg curl', { target_sets: 3, rep_min: 12 }],
  ]],
]
for (const [index, [name, items]] of plan.entries()) {
  const workout = await one(admin.from('workouts').insert({ program_id: program.id, name, position: index }).select().single())
  for (const [position, [exerciseName, fields]] of items.entries()) {
    await one(admin.from('workout_exercises').insert({ workout_id: workout.id, exercise_id: await exercise(exerciseName), position, ...fields }).select())
  }
}

const server = spawn('npx', ['vite', 'preview', '--host', '127.0.0.1', '--port', '5173', '--strictPort'], { stdio: 'ignore' })
for (let i = 0; i < 50; i++) {
  try { if ((await fetch(APP)).ok) break } catch { /* pas encore prêt */ }
  await new Promise((r) => setTimeout(r, 200))
}

const browser = await chromium.launch()
const errors = []
const shot = (page, name, fullPage = false) => page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage })

try {
  const context = await browser.newContext({ locale: 'fr-FR', timezoneId: 'Europe/Paris', ...devices['iPhone 13'] })
  const page = await context.newPage()
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(m.text()) })
  await page.goto(APP)
  await page.getByLabel('Email').fill(ATHLETE.email)
  await page.getByLabel('Mot de passe').fill(ATHLETE.password)
  await page.getByRole('button', { name: 'Se connecter' }).click()
  await page.getByRole('heading', { name: HOME_DATE, level: 1 }).waitFor()

  step('Accueil : pas encore de dernière séance, puis « Mes séances » depuis la page Séance')
  await page.getByRole('button', { name: 'Démarrer Haut du corps' }).waitFor()
  assert(!(await page.getByText('Mes programmes').count()) && !(await page.getByRole('link', { name: 'Mes séances' }).count()), 'plus de bouton « Mes programmes » ni « Mes séances » sur l’accueil')
  assert(!(await page.getByText('Ma dernière séance').count()), 'aucune séance terminée : pas de bulle « Ma dernière séance »')
  await page.goto(`${APP}/seance`)
  await page.getByRole('link', { name: 'Voir toutes mes séances' }).click()
  await page.getByRole('heading', { name: 'Mes séances', level: 1 }).waitFor()
  await page.getByText('Haut / Bas', { exact: true }).waitFor()
  assert(true, 'athlète suivi par un coach : la page de son programme en cours')
  const haut = page.getByRole('list', { name: 'Exercices de Haut du corps' })
  assert((await haut.getByRole('listitem').allTextContents()).join(' | ') ===
    'Développé couché barre4 × 6–8 | Rowing barre4 × 8–10 | Développé militaire barre3 × 8–10 | Curl barre3 × 10',
  'aperçu de Haut du corps : exercices et séries dans l’ordre')
  assert(await page.getByRole('list', { name: 'Exercices de Bas du corps' }).getByText('5 × 5').isVisible(), 'aperçu de Bas du corps')
  await shot(page, 'mes-seances-page')

  step('Fenêtre de démarrage : l’aperçu dans la carte de chaque séance')
  await page.goto(`${APP}/seance`)
  await page.getByRole('heading', { name: 'Démarrer une séance' }).waitFor()
  await page.getByRole('list', { name: 'Exercices de Haut du corps' }).waitFor()
  assert(true, 'la séance conseillée montre ses exercices')
  await shot(page, 'mes-seances-demarrer')

  step('Séance démarrée : seul le premier exercice est déplié')
  await page.getByRole('button', { name: 'Démarrer Haut du corps' }).click()
  await page.getByRole('button', { name: 'C’est parti' }).click()
  const first = page.getByRole('region', { name: 'Développé couché barre' })
  await first.waitFor()
  assert(await first.getByLabel('Charge, Développé couché barre, série 1').isVisible(), 'premier exercice déplié')
  for (const name of ['Rowing barre', 'Développé militaire barre', 'Curl barre']) {
    assert(!(await page.getByLabel(`Charge, ${name}, série 1`).isVisible()), `${name} replié`)
  }
  await page.getByRole('region', { name: 'Curl barre' }).scrollIntoViewIfNeeded()
  await shot(page, 'seance-premier-deplie')
  await page.getByRole('button', { name: /Déplier Rowing barre/ }).click()
  await page.reload()
  await first.waitFor()
  assert(await page.getByLabel('Charge, Rowing barre, série 1').isVisible(), 'un exercice déplié le reste au rechargement')

  step('Drop set : le « + » prend toute la largeur de la série')
  const curl = page.getByRole('region', { name: 'Curl barre' })
  await page.getByRole('button', { name: /Déplier Curl barre/ }).click()
  const plus = curl.getByRole('button', { name: 'Ajouter un drop set à la série 1, Curl barre' })
  const row = curl.locator('tbody tr').first()
  const [plusBox, rowBox] = [await plus.boundingBox(), await row.boundingBox()]
  assert(plusBox.width > rowBox.width * 0.9, `« + » sur toute la largeur de la série (${Math.round(plusBox.width)} px sur ${Math.round(rowBox.width)})`)
  await curl.getByLabel('Série faite, Curl barre, série 1').check()
  await plus.click()
  await curl.getByLabel('Charge, Curl barre, drop set 1 de la série 1').waitFor()
  assert(true, 'le « + » ajoute un drop à la série')
  await curl.scrollIntoViewIfNeeded()
  await curl.screenshot({ path: `${SHOTS}/seance-drop-plein-large.png` })

  step('Accueil : bulle « Ma dernière séance » (nom, date, durée)')
  await page.getByRole('button', { name: 'Terminer la séance' }).click()
  await page.getByRole('button', { name: 'Enregistrer la séance' }).click()
  await page.waitForURL(/\/historique\//)
  await page.goto(APP)
  const bubble = page.getByRole('link', { name: /^Ma dernière séance : Haut du corps, / })
  await bubble.waitFor()
  const text = await bubble.innerText()
  assert(/Haut du corps/.test(text) && /\d+ déc/.test(text) && /min/.test(text), `bulle : nom, date et durée (${text.replaceAll('\n', ' | ')})`)
  await shot(page, 'accueil-derniere-seance')
  await bubble.click()
  await page.waitForURL(/\/historique\/[0-9a-f-]+$/)
  assert(true, 'la bulle ouvre le détail de la séance')

  assert(errors.length === 0, `aucune erreur dans la console${errors.length ? ` : ${errors.join(' / ')}` : ''}`)
  console.log('\nMes séances : tout est vert.')
} finally {
  await browser.close()
  server.kill()
}
