// Test de bout en bout de l'import d'un programme depuis un tableur.
// Prérequis : `npx supabase start`, puis `npm run build`.
// Lance : `npm run test:e2e:import` (la base locale est réinitialisée).
import { execSync, spawn } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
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

execSync('npx supabase db reset', { stdio: 'ignore' })
const admin = createClient(API, SERVICE_KEY, { auth: { persistSession: false } })
for (const u of [COACH, ATHLETE]) {
  const { error } = await admin.auth.admin.createUser({
    email: u.email, password: u.password, email_confirm: true, user_metadata: { full_name: u.name },
  })
  if (error) throw error
}

const server = spawn('npx', ['vite', 'preview', '--host', '127.0.0.1', '--port', '5173', '--strictPort'], { stdio: 'ignore' })
for (let i = 0; i < 50; i++) {
  try { if ((await fetch(APP)).ok) break } catch { /* pas encore prêt */ }
  await new Promise((r) => setTimeout(r, 200))
}

const browser = await chromium.launch()
const errors = []
const shot = (page, name) => page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true })

try {
  const context = await browser.newContext({ locale: 'fr-FR', timezoneId: 'Europe/Paris', viewport: { width: 1280, height: 900 }, deviceScaleFactor: 2 })
  const page = await context.newPage()
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(m.text()) })

  step('Connexion du coach, espace coach')
  await page.goto(APP)
  await page.getByLabel('Email').fill(COACH.email)
  await page.getByLabel('Mot de passe').fill(COACH.password)
  await page.getByRole('button', { name: 'Se connecter' }).click()
  await page.getByRole('group', { name: 'Espace' }).getByRole('button', { name: 'Coach' }).click()
  await page.getByRole('link', { name: 'Programmes' }).click()

  step('Un tableur avec des erreurs')
  await page.getByRole('link', { name: 'Importer depuis un tableur' }).click()
  await page.getByRole('heading', { name: 'Importer un programme' }).waitFor()
  const bad = join(tmpdir(), 'programme-erreurs.csv')
  writeFileSync(bad, 'Séance;Exercice;Séries;Reps;RPE\nPush;Developpe couche barre;4;8;8\nPush;Dips;3;08/10/2026;12\n')
  await page.getByLabel('Ou un fichier Excel (.xlsx) ou CSV').setInputFiles(bad)
  await page.getByRole('heading', { name: 'À corriger dans le tableur' }).waitFor()
  const problems = await page.getByRole('region', { name: 'À corriger dans le tableur' }).getByRole('listitem').allTextContents()
  assert(problems.some((p) => p.startsWith('Ligne 3 : Répétitions') && p.includes('date')), 'une fourchette changée en date est signalée')
  assert(problems.some((p) => p.startsWith('Ligne 3 : RPE')), 'un RPE hors limites est signalé')
  assert(problems.length === 2, 'un nom d’exercice sans accents est quand même reconnu')
  assert(await page.getByRole('button', { name: 'Créer le programme' }).count() === 0, 'rien ne peut être créé tant qu’il reste une erreur')
  await shot(page, 'import-erreurs')

  step('Le modèle Excel livré : séances fixes et bloc Force')
  await page.getByLabel('Ou un fichier Excel (.xlsx) ou CSV').setInputFiles('public/modele-programme-praug.xlsx')
  await page.getByRole('heading', { name: 'Aperçu' }).waitFor()
  const summary = await page.getByRole('region', { name: 'Aperçu' }).locator('p').first().textContent()
  assert(summary.includes('2 blocs Force (7 séances de bloc), 2 séances, 13 exercices'), `aperçu : ${summary}`)
  assert(await page.getByText('Abduction machine (Abducteurs)').isVisible(), 'le nouvel exercice est annoncé')
  assert(await page.getByRole('heading', { name: 'Blocs Force' }).isVisible(), 'les blocs Force sont détaillés séance par séance')
  assert(await page.getByText('Squat barre · 4 séances, boucle, repos 240 s').isVisible(), 'bloc squat : 4 séances, boucle')
  assert(await page.getByText('suit le bloc Squat 4 séances').isVisible(), 'le squat de la séance Bas suit son bloc')
  await shot(page, 'import-apercu')
  await page.getByLabel('Nom du programme').fill('Prépa printemps')
  await page.getByLabel('Attribuer à').selectOption({ label: ATHLETE.name })
  await page.getByRole('button', { name: 'Créer le programme' }).click()
  await page.waitForURL(/\/programmes\/[0-9a-f-]+$/)
  await page.getByText('Prépa printemps').first().waitFor()
  await page.waitForTimeout(800)
  await shot(page, 'import-programme-cree')

  step('Contenu en base')
  const { data: programs } = await admin.from('programs').select('id, name, athlete_id').eq('name', 'Prépa printemps')
  assert(programs.length === 1, 'un programme créé')
  const id = programs[0].id
  const { data: blocks } = await admin.from('program_blocks').select('*').eq('program_id', id)
  assert(blocks.length === 0, 'pas de blocs dans le programme : les exercices Force deviennent des blocs Force')
  const { data: workouts } = await admin.from('workouts').select('id, name, block_id, workout_exercises(*)').eq('program_id', id)
  assert(workouts.length === 2 && workouts.every((w) => w.block_id === null), '2 séances fixes, hors bloc')
  const haut = workouts.find((w) => w.name === 'Haut').workout_exercises.sort((a, b) => a.position - b.position)
  assert(haut[0].specialty === 'force', 'le développé couché est un exercice Force')
  assert(haut[1].set_plan.map((s) => s.target_rpe).join(',') === ',,10,10,10', 'bodybuilding : RPE 10 par défaut, sauf l’échauffement et la montée en gamme')
  assert(haut[1].set_plan.map((s) => `${s.kind}:${s.work_pct ?? ''}`).join(' ') === 'warmup: ramp:80 normal: normal: normal:', 'montée en gamme à 80 % de la charge de travail')
  const ss = haut.map((e) => e.superset_with_previous)
  assert(ss.join(',') === 'false,false,false,true,false,true,false', 'supersets A1/A2 et B1/B2')
  const ski = haut[6]
  assert(ski.specialty === 'cardio' && ski.set_plan.length === 6 && ski.set_plan.every((s) => s.distance_m === 250), 'cardio : SkiErg 6 × 250 m')
  const { data: forceBlocks } = await admin.from('force_blocks').select('*').order('name')
  assert(forceBlocks.map((b) => `${b.name}/${b.steps.length}/${b.loops}`).join(' ') === 'Développé couché RPE/3/false Squat 4 séances/4/true',
    `2 blocs Force (3 séances ; 4 séances qui bouclent) : ${forceBlocks.map((b) => b.name).join(', ')}`)
  const squatBlock = forceBlocks.find((b) => b.name.startsWith('Squat'))
  assert(squatBlock.steps[1].set_plan.length === 6 && squatBlock.steps[1].set_plan[2].pct_1rm === 87.5, 'squat séance 2 : top set à 87,5 % du 1RM')
  assert(squatBlock.steps.map((st) => st.test_1rm).join() === 'false,false,false,true' && squatBlock.rest_sec === 240, 'squat séance 4 : test 1RM ; repos du bloc 240 s')
  const bas = workouts.find((w) => w.name === 'Bas').workout_exercises.sort((a, b) => a.position - b.position)
  assert(bas[0].force_block_id === squatBlock.id && bas[0].rest_sec === 240, 'le squat de la séance Bas suit son bloc')
  assert(haut[0].force_block_id === forceBlocks[0].id, 'le développé couché de la séance Haut suit son bloc')
  const { data: abduction } = await admin.from('exercises').select('muscle_group').eq('name', 'Abduction machine').single()
  assert(abduction.muscle_group === 'abducteurs', 'exercice créé dans la bibliothèque')

  assert(errors.length === 0, `aucune erreur dans la console${errors.length ? ` : ${errors.join(' | ')}` : ''}`)
  console.log('\nImport : tout est vert.')
} finally {
  await browser.close()
  server.kill()
}
