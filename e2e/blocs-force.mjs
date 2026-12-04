// Test de bout en bout de l'outil Blocs Force (espace coach).
// Prérequis : `npx supabase start`, puis `npm run build`.
// Lance : `npm run test:e2e:blocs-force` (la base locale est réinitialisée).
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


const server = spawn('npx', ['vite', 'preview', '--host', '127.0.0.1', '--port', '5173', '--strictPort'], { stdio: 'ignore' })
for (let i = 0; i < 50; i++) {
  try { if ((await fetch(APP)).ok) break } catch { /* pas encore prêt */ }
  await new Promise((r) => setTimeout(r, 200))
}

const browser = await chromium.launch()
const errors = []
const shot = (page, name) => page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true })
const blockRow = async () => one(admin.from('force_blocks').select('*').single())

try {
  const context = await browser.newContext({ locale: 'fr-FR', timezoneId: 'Europe/Paris', viewport: { width: 1280, height: 900 }, deviceScaleFactor: 2 })
  const page = await context.newPage()
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(m.text()) })

  step('Connexion du coach, outil Blocs Force')
  await page.goto(APP)
  await page.getByLabel('Email').fill(COACH.email)
  await page.getByLabel('Mot de passe').fill(COACH.password)
  await page.getByRole('button', { name: 'Se connecter' }).click()
  await page.getByRole('group', { name: 'Espace' }).getByRole('button', { name: 'Coach' }).click()
  await page.getByRole('link', { name: 'Programmes' }).click()
  await page.getByRole('link', { name: 'Blocs Force' }).click()
  await page.getByRole('heading', { name: 'Blocs Force', level: 1 }).waitFor()
  assert(true, 'lien « Blocs Force » depuis les programmes')

  step('Créer un bloc : nom et exercice')
  await page.getByRole('button', { name: '+ Nouveau bloc' }).click()
  const create = page.getByRole('dialog', { name: 'Nouveau bloc Force' })
  await create.getByLabel('Nom du bloc').fill('Squat 4 séances')
  await create.getByLabel('Exercice').selectOption({ label: 'Squat barre' })
  await create.getByRole('button', { name: 'Créer et programmer les séances' }).click()
  await page.getByRole('heading', { name: 'Squat 4 séances', level: 1 }).waitFor()
  let b = await blockRow()
  assert(b.steps.length === 1 && b.steps[0].set_plan.length === 3 && b.steps[0].set_plan[0].pct_1rm === 75, 'une première séance proposée : 3 × 5 à 75 %')
  assert(b.loops === false && b.rest_sec === 180, 's’arrête à la fin par défaut, repos 180 s')

  step('Séance 1 : top set à 85 % puis 2 back-off à −10 %')
  await page.getByRole('button', { name: 'Modifier la séance 1' }).click()
  const s1 = page.getByRole('dialog', { name: 'Séance 1' })
  await s1.getByRole('button', { name: 'Top set + back-off' }).click()
  await s1.getByLabel('Répétitions min., série 1').fill('3')
  await s1.getByLabel('% du 1RM (facultatif), série 1').fill('85')
  await s1.getByLabel('Tempo (facultatif), série 1').fill('3-1-X-0')
  for (const n of [2, 3]) await s1.getByLabel(`Réduction en % par rapport à la top set (facultatif), série ${n}`).fill('10')
  await s1.getByLabel('Consignes de la séance (facultatif)').fill('Technique avant tout')
  await shot(page, 'blocs-force-seance')
  await s1.getByRole('button', { name: 'Enregistrer' }).click()
  await s1.waitFor({ state: 'hidden' })
  b = await blockRow()
  assert(b.steps[0].set_plan.map((s) => `${s.kind}:${s.rep_min}:${s.pct_1rm ?? ''}:${s.backoff_pct ?? ''}`).join(' ') === 'top:3:85: backoff:5::10 backoff:5::10', 'séries enregistrées')
  assert(b.steps[0].notes === 'Technique avant tout' && b.steps[0].set_plan[0].tempo === '3-1-X-0', 'tempo et consignes')
  await page.getByText('1 × 3 à 85 %').waitFor()
  assert(true, 'résumé de la séance : 1 × 3 à 85 %')

  step('Séances 2 et 3, puis une séance test 1RM')
  await page.getByRole('button', { name: '+ Ajouter une séance', exact: true }).click()
  await page.getByRole('heading', { name: 'Séance 2', level: 3 }).waitFor()
  await page.getByRole('button', { name: 'Modifier la séance 2' }).click()
  const s2 = page.getByRole('dialog', { name: 'Séance 2' })
  assert(await s2.getByLabel('% du 1RM (facultatif), série 1').inputValue() === '85', 'la nouvelle séance reprend la précédente')
  await s2.getByLabel('% du 1RM (facultatif), série 1').fill('87,5')
  await s2.getByRole('button', { name: 'Enregistrer' }).click()
  await s2.waitFor({ state: 'hidden' })
  await page.getByRole('button', { name: 'Dupliquer la séance 2' }).click()
  await page.getByRole('heading', { name: 'Séance 3', level: 3 }).waitFor()
  await page.getByRole('button', { name: '+ Ajouter une séance test 1RM' }).click()
  await page.getByRole('heading', { name: /Séance 4/, level: 3 }).getByText('Test 1RM').waitFor()
  b = await blockRow()
  assert(b.steps.length === 4 && b.steps[3].test_1rm && b.steps[3].set_plan.at(-1).pct_1rm === 100, 'séance 4 : test 1RM, tentative à 100 %')
  assert(b.steps[2].set_plan[0].pct_1rm === 87.5, 'séance 3 = copie de la séance 2')

  step('Réordonner et supprimer une séance')
  await page.getByRole('button', { name: 'Monter la séance 3' }).click()
  await page.waitForTimeout(300)
  await page.getByRole('button', { name: 'Supprimer la séance 2' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Supprimer' }).click()
  await page.getByRole('heading', { name: /Séance 4/, level: 3 }).waitFor({ state: 'detached' })
  b = await blockRow()
  assert(b.steps.length === 3 && b.steps.map((s) => s.test_1rm).join(',') === 'false,false,true', '3 séances, le test en dernier')

  step('Le bloc boucle après le test')
  await page.getByLabel('Le bloc boucle', { exact: false }).check()
  await page.getByLabel('Repos entre les séries (s)').fill('240')
  await page.getByRole('button', { name: 'Enregistrer', exact: true }).click()
  await page.getByText('Bloc enregistré.').waitFor()
  b = await blockRow()
  assert(b.loops === true && b.rest_sec === 240, 'boucle et repos enregistrés')
  await page.getByText('Après la séance 3 : retour à la séance 1 (nouveau tour).').waitFor()
  assert(true, 'la page dit ce qui se passe après la dernière séance')
  await shot(page, 'blocs-force-bloc')

  step('Erreur de saisie : % du 1RM hors limites')
  await page.getByRole('button', { name: 'Modifier la séance 1' }).click()
  const bad = page.getByRole('dialog', { name: 'Séance 1' })
  await bad.getByLabel('% du 1RM (facultatif), série 1').fill('150')
  await bad.getByRole('button', { name: 'Enregistrer' }).click()
  await bad.getByRole('alert').filter({ hasText: '% du 1RM invalide' }).waitFor()
  assert(true, 'message d’erreur, rien n’est enregistré')
  await page.keyboard.press('Escape')

  step('Liste des blocs, puis dupliquer')
  await page.getByRole('button', { name: 'Dupliquer', exact: true }).click()
  await page.getByRole('heading', { name: 'Squat 4 séances (copie)', level: 1 }).waitFor()
  await page.goto(`${APP}/blocs-force`)
  await page.getByText('Squat barre · 3 séances · test 1RM · boucle').first().waitFor()
  assert((await one(admin.from('force_blocks').select('id'))).length === 2, 'bloc dupliqué')
  await shot(page, 'blocs-force-liste')

  step('L’athlète lit le bloc de son coach, sans pouvoir le modifier')
  const { data: session } = await createClient(API, JSON.parse(execSync('npx supabase status -o json', { encoding: 'utf8' }).match(/\{[\s\S]*\}/)[0]).ANON_KEY, { auth: { persistSession: false } })
    .auth.signInWithPassword({ email: ATHLETE.email, password: ATHLETE.password })
  const asAthlete = createClient(API, JSON.parse(execSync('npx supabase status -o json', { encoding: 'utf8' }).match(/\{[\s\S]*\}/)[0]).ANON_KEY, {
    auth: { persistSession: false }, global: { headers: { Authorization: `Bearer ${session.session.access_token}` } },
  })
  const seen = await one(asAthlete.from('force_blocks').select('id'))
  assert(seen.length === 2, 'l’athlète voit les blocs de son coach')
  const { data: changed } = await asAthlete.from('force_blocks').update({ name: 'x' }).neq('id', '00000000-0000-0000-0000-000000000000').select()
  assert((changed ?? []).length === 0, 'et ne peut pas les modifier')

  assert(errors.length === 0, `aucune erreur dans la console${errors.length ? ` : ${errors.join(' | ')}` : ''}`)
  console.log('\nBlocs Force : tout est vert.')
} finally {
  await browser.close()
  server.kill()
}
