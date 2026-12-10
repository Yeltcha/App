// Test de bout en bout d'un bloc Force ajouté dans une séance de programme.
// Prérequis : `npx supabase start`, puis `npm run build`.
// Lance : `npm run test:e2e:force` (la base locale est réinitialisée).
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

step('Bloc Force (3 séances, boucle) et programme Haut / Bas, préparés en base')
const exercise = async (name) => (await one(admin.from('exercises').select('id').eq('name', name).single())).id
const [squat, legCurl, bench] = await Promise.all(['Squat barre', 'Leg curl', 'Développé couché barre'].map(exercise))
const S = (kind, rep_min, extra = {}) => ({ kind, rep_min, rep_max: null, target_rpe: null, target_weight_kg: null, tempo: null, backoff_pct: null, pct_1rm: null, ...extra })
const block = await one(admin.from('force_blocks').insert({
  name: 'Squat 3 séances', exercise_id: squat, loops: true, rest_sec: 240, created_by: ids.coach,
  steps: [
    { set_plan: [S('top', 3, { pct_1rm: 85, tempo: '3-1-X-0' }), S('backoff', 5, { backoff_pct: 10 }), S('backoff', 5, { backoff_pct: 10 })], notes: 'Séance 1 : technique', test_1rm: false },
    { set_plan: [S('top', 2, { pct_1rm: 90, target_rpe: 9 })], notes: null, test_1rm: false },
    { set_plan: [S('warmup', 1, { pct_1rm: 90 }), S('top', 1, { pct_1rm: 100 })], notes: 'Test 1RM', test_1rm: true },
  ],
}).select().single())
const program = await one(admin.from('programs').insert({ name: 'Force + BB', created_by: ids.coach }).select().single())
await one(admin.from('program_athletes').insert({ program_id: program.id, athlete_id: ids.athlete }).select().single())
const [haut, bas] = await one(admin.from('workouts').insert([
  { program_id: program.id, name: 'Haut', position: 0 },
  { program_id: program.id, name: 'Bas', position: 1 },
]).select().order('position'))
await one(admin.from('workout_exercises').insert([
  { workout_id: bas.id, exercise_id: legCurl, position: 0, specialty: 'bodybuilding', target_sets: 3, rep_min: 10, rep_max: 12, target_rpe: 10, rest_sec: 90 },
  { workout_id: haut.id, exercise_id: bench, position: 0, specialty: 'bodybuilding', target_sets: 3, rep_min: 8, rep_max: null, target_rpe: 10, rest_sec: 90 },
]))
await one(admin.from('one_rep_maxes').insert({ athlete_id: ids.athlete, exercise_id: squat, weight_kg: 140, tested_on: '2026-11-20' }))
// Dernière fois sur le leg curl : 40 kg × 13
const old = await one(admin.from('sessions').insert({ athlete_id: ids.athlete, name: 'Avant', started_at: '2026-11-01T10:00:00Z', ended_at: '2026-11-01T11:00:00Z' }).select().single())
await one(admin.from('session_sets').insert([1, 2, 3].map((n) => ({
  session_id: old.id, exercise_id: legCurl, exercise_position: 0, set_number: n, reps: 13, weight_kg: 40, done: true, completed_at: '2026-11-01T10:30:00Z',
}))))
assert(true, 'bloc Squat 3 séances (85 %, 90 %, test 1RM), 1RM squat 140 kg')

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

let now = Date.now()
const tick = () => (now = Math.max(now, Date.now()) + 1000)
/** Termine la séance en cours de l'athlète, toutes ses séries cochées (comme en fin de séance) */
async function finish(sessionId) {
  await one(admin.from('session_sets').update({ done: true, completed_at: new Date(now).toISOString() }).eq('session_id', sessionId))
  await one(admin.from('sessions').update({ ended_at: new Date(tick()).toISOString() }).eq('id', sessionId))
}
const progress = async () => (await admin.from('force_block_progress').select('*').eq('athlete_id', ids.athlete).eq('block_id', block.id).maybeSingle()).data

try {
  step('Le coach ajoute le bloc dans la séance Bas, comme un exercice')
  const coachContext = await browser.newContext({ locale: 'fr-FR', timezoneId: 'Europe/Paris', viewport: { width: 1280, height: 900 }, deviceScaleFactor: 2 })
  const coach = await coachContext.newPage()
  watch(coach)
  await login(coach, COACH)
  await coach.getByRole('group', { name: 'Espace' }).getByRole('button', { name: 'Coach' }).click()
  await coach.goto(`${APP}/programmes/${program.id}`)
  const basCard = coach.locator('li.card', { has: coach.getByRole('heading', { name: /Bas/ }) })
  await basCard.getByRole('button', { name: '+ Ajouter un exercice' }).click()
  const add = coach.getByRole('dialog', { name: 'Ajouter à Bas' })
  await add.getByLabel('Exercice').selectOption({ label: 'Squat 3 séances (bloc Force)' })
  await add.getByText('suit le bloc Force').waitFor()
  assert(await add.getByLabel('Séries').count() === 0, 'pas de séries à régler : elles viennent du bloc')
  await shot(coach, 'bloc-force-ajout')
  await add.getByRole('button', { name: 'Enregistrer' }).click()
  await add.waitFor({ state: 'hidden' })
  const item = await one(admin.from('workout_exercises').select('*').eq('workout_id', bas.id).eq('exercise_id', squat).single())
  assert(item.force_block_id === block.id && item.specialty === 'force' && item.rest_sec === 240, 'squat ajouté, relié au bloc, repos du bloc')
  await basCard.getByRole('link', { name: 'Squat 3 séances' }).waitFor()
  assert(true, 'la séance affiche le bloc suivi')
  await shot(coach, 'bloc-force-programme')

  step('Séance 1 du bloc')
  const athleteContext = await browser.newContext({ locale: 'fr-FR', timezoneId: 'Europe/Paris', ...devices['Pixel 7'] })
  const page = await athleteContext.newPage()
  watch(page)
  await login(page, ATHLETE)
  await page.getByRole('heading', { name: HOME_DATE, level: 1 }).waitFor()
  async function start(name) {
    await page.goto(`${APP}/seance`)
    // Séances en cartes empilées : on sort la carte de la pile si besoin, puis on la démarre
    const card = page.getByRole('list', { name: 'Séances du programme' }).locator('.wallet-card', { hasText: name })
    if (await card.locator('.wallet-head[aria-expanded="false"]').count()) await card.locator('.wallet-head').click()
    await card.getByRole('button', { name: /^Démarrer / }).click()
    await page.getByRole('button', { name: 'C’est parti' }).click()
    await page.getByRole('heading', { name, level: 1 }).waitFor()
    const session = await one(admin.from('sessions').select('id').eq('athlete_id', ids.athlete).is('ended_at', null).single())
    const sets = await one(admin.from('session_sets').select('*').eq('session_id', session.id).order('exercise_position').order('set_number'))
    return { session, sets, squat: sets.filter((s) => s.exercise_id === squat) }
  }
  const s1 = await start('Bas')
  assert(s1.squat.map((s) => s.set_kind).join(',') === 'top,backoff,backoff', 'top set puis 2 back-off')
  assert(s1.squat.map((s) => Number(s.weight_kg)).join(',') === '120,107.5,107.5', '85 % de 140 kg = 120 kg, back-off à −10 %')
  assert(s1.squat.every((s) => s.force_block_id === block.id && s.force_step === 1 && s.rest_sec === 240), 'séries notées « bloc, séance 1 »')
  await page.getByText('Squat 3 séances · séance 1/3').waitFor()
  await page.getByText('Séance 1 : technique').waitFor()
  assert(true, 'en-tête et consignes de la séance du bloc')
  const curl = s1.sets.filter((s) => s.exercise_id === legCurl)
  assert(curl.length === 3 && curl.every((s) => Number(s.weight_kg) === 40 && s.reps === 13 && Number(s.target_rpe) === 10), 'bodybuilding : dernière perf préremplie, RPE 10')
  await shot(page, 'bloc-force-seance-1')
  await finish(s1.session.id)
  assert((await progress()).next_step === 2, 'séance terminée : prochaine = séance 2 du bloc')

  step('Haut (sans le bloc) ne fait pas avancer le bloc')
  const h = await start('Haut')
  await finish(h.session.id)
  assert((await progress()).next_step === 2, 'toujours séance 2')

  step('Séance 2 du bloc')
  const s2 = await start('Bas')
  assert(s2.squat.length === 1 && Number(s2.squat[0].weight_kg) === 125 && s2.squat[0].reps === 2 && Number(s2.squat[0].target_rpe) === 9 && s2.squat[0].force_step === 2,
    'séance 2 : 1 × 2 à 90 % (125 kg), RPE 9')
  // Séance abandonnée sans série faite : le bloc n'avance pas
  await one(admin.from('session_sets').update({ done: false }).eq('session_id', s2.session.id))
  await one(admin.from('sessions').update({ ended_at: new Date(tick()).toISOString() }).eq('id', s2.session.id))
  assert((await progress()).next_step === 2, 'séance terminée sans série faite : le bloc reste à la séance 2')

  step('Le coach corrige la progression : séance 3 (test 1RM)')
  await coach.goto(`${APP}/blocs-force/${block.id}`)
  await coach.getByRole('heading', { name: 'Athlètes' }).waitFor()
  await coach.getByText('Force + BB › Bas').waitFor()
  assert(await coach.getByLabel(`Prochaine séance du bloc, ${ATHLETE.name}`).inputValue() === '2', 'le coach voit la prochaine séance de l’athlète')
  await coach.getByLabel(`Prochaine séance du bloc, ${ATHLETE.name}`).selectOption('3')
  await coach.waitForTimeout(500)
  assert((await progress()).next_step === 3, 'progression corrigée')
  await shot(coach, 'bloc-force-athletes')

  step('Séance 3 (test), puis le bloc boucle')
  const s3 = await start('Bas')
  assert(s3.squat.at(-1).set_kind === 'top' && Number(s3.squat.at(-1).weight_kg) === 140 && s3.squat[0].force_step === 3, 'test : tentative à 100 % = 140 kg')
  const testCard = page.getByRole('group', { name: 'Test 1RM' })
  await testCard.waitFor()
  assert(await testCard.count() === 1, 'carte Test 1RM sur le squat seulement')
  // L'athlète réussit 150 kg sur sa tentative et coche ses séries
  const squatName = 'Squat barre'
  const charge = page.getByLabel(new RegExp(`^Charge, ${squatName}, série`))
  await charge.last().fill('150')
  await charge.last().blur()
  for (const box of await page.getByRole('checkbox', { name: new RegExp(`Série faite, ${squatName}`) }).all()) {
    await box.check({ force: true })
  }
  const best = testCard.getByLabel(`Meilleure barre réussie (kg), ${squatName}`)
  await page.waitForFunction(() => document.querySelector('.test-1rm input')?.value === '150')
  assert(true, 'meilleure barre réussie préremplie : 150 kg')
  await shot(page, 'bloc-force-test-1rm')
  await testCard.getByRole('button', { name: 'Valider ce 1RM' }).click()
  await testCard.getByText('1RM validé : 150 kg.').waitFor()
  let maxes = await one(admin.from('one_rep_maxes').select('*').eq('athlete_id', ids.athlete).eq('session_id', s3.session.id))
  assert(maxes.length === 1 && Number(maxes[0].weight_kg) === 150 && maxes[0].exercise_id === squat, '1RM testé enregistré, relié à la séance')
  // Correction : 152,5 kg, puis retour à 150 kg (un seul 1RM par séance)
  await testCard.getByRole('button', { name: `Modifier le 1RM validé, ${squatName}` }).click()
  await best.fill('152,5')
  await testCard.getByRole('button', { name: 'Valider ce 1RM' }).click()
  await testCard.getByText('1RM validé : 152,5 kg.').waitFor()
  await testCard.getByRole('button', { name: `Modifier le 1RM validé, ${squatName}` }).click()
  await best.fill('150')
  await testCard.getByRole('button', { name: 'Valider ce 1RM' }).click()
  await testCard.getByText('1RM validé : 150 kg.').waitFor()
  maxes = await one(admin.from('one_rep_maxes').select('*').eq('athlete_id', ids.athlete).eq('session_id', s3.session.id))
  assert(maxes.length === 1 && Number(maxes[0].weight_kg) === 150, 'correction : toujours un seul 1RM pour cette séance')
  // Tant que ça passe : une tentative de plus, autant qu'on veut
  await testCard.getByRole('button', { name: /^Tenter une barre plus haute, Squat barre \(152,5\s?kg\)$/ }).click()
  await page.waitForFunction(() => document.querySelectorAll('input[aria-label^="Charge, Squat barre"]').length === 3)
  const attempts = await one(admin.from('session_sets').select('*').eq('session_id', s3.session.id).eq('exercise_id', squat).order('set_number'))
  assert(attempts.length === 3 && Number(attempts[2].weight_kg) === 152.5 && attempts[2].reps === 1 && attempts[2].set_kind === 'top'
    && attempts[2].force_step === 3, 'tentative ajoutée : 1 × 1 à 152,5 kg (meilleure barre + 2,5 kg)')
  const third = page.getByRole('checkbox', { name: new RegExp(`Série faite, ${squatName}`) }).last()
  await third.check({ force: true })
  await testCard.getByText(/Nouvelle meilleure barre : 152,5\s?kg/).waitFor()
  assert(await best.inputValue() === '152,5', 'barre plus lourde réussie : proposée pour remplacer le 1RM validé')
  await shot(page, 'bloc-force-test-1rm-tentative')
  // Tentative ratée : décochée, le 1RM validé reste 150 kg
  await third.uncheck({ force: true })
  await testCard.getByText('1RM validé : 150 kg.').waitFor()
  assert(true, 'tentative ratée : le 1RM validé reste 150 kg')
  await shot(page, 'bloc-force-test-1rm-valide')
  await finish(s3.session.id)
  const p = await progress()
  assert(p.next_step === 1 && p.laps === 1, 'après la dernière séance : retour à la séance 1, un tour terminé')
  // Le 1RM validé sert aux charges du tour suivant
  const s4 = await start('Bas')
  assert(Number(s4.squat[0].weight_kg) === 127.5 && s4.squat[0].force_step === 1, 'tour 2, séance 1 : 85 % du nouveau 1RM (150 kg) = 127,5 kg')
  assert(await page.getByRole('group', { name: 'Test 1RM' }).count() === 0, 'pas de carte Test 1RM hors séance de test')

  step('Séance libre : test 1RM lancé à la demande')
  await finish(s4.session.id)
  const libre = await one(admin.from('sessions').insert({ athlete_id: ids.athlete, name: 'Séance libre', started_at: new Date(tick()).toISOString() }).select().single())
  await one(admin.from('session_sets').insert([1, 2].map((n) => ({
    session_id: libre.id, exercise_id: bench, exercise_position: 0, set_number: n, reps: 3, weight_kg: 90, rest_sec: 180,
  }))))
  await page.goto(`${APP}/seance`)
  await page.getByRole('heading', { name: 'Séance libre', level: 1 }).waitFor()
  const benchName = 'Développé couché barre'
  await page.getByRole('button', { name: `Options, ${benchName}` }).click()
  await page.getByRole('button', { name: `Tester le 1RM, ${benchName}` }).click()
  const freeCard = page.getByRole('group', { name: 'Test 1RM' })
  await freeCard.waitFor()
  await freeCard.getByRole('button', { name: `Annuler le test 1RM, ${benchName}` }).click()
  await freeCard.waitFor({ state: 'hidden' })
  await page.getByRole('button', { name: `Options, ${benchName}` }).click()
  await page.getByRole('button', { name: `Tester le 1RM, ${benchName}` }).click()
  await freeCard.getByRole('button', { name: new RegExp(`^Tenter une barre plus haute, ${benchName}`) }).click()
  await page.waitForFunction(() => document.querySelectorAll('input[aria-label^="Charge, Développé couché barre"]').length === 3)
  const benchCharge = page.getByLabel(new RegExp(`^Charge, ${benchName}, série`)).last()
  await benchCharge.fill('105')
  await benchCharge.blur()
  for (const box of await page.getByRole('checkbox', { name: new RegExp(`Série faite, ${benchName}`) }).all()) await box.check({ force: true })
  await page.waitForFunction(() => document.querySelector('.test-1rm input[name="kg"]')?.value === '105')
  await freeCard.getByRole('button', { name: 'Valider ce 1RM' }).click()
  await freeCard.getByText('1RM validé : 105 kg.').waitFor()
  const benchMax = await one(admin.from('one_rep_maxes').select('*').eq('session_id', libre.id).single())
  assert(benchMax.exercise_id === bench && Number(benchMax.weight_kg) === 105 && benchMax.notes === 'Test 1RM en séance', 'séance libre : 1RM du développé couché validé à 105 kg')
  await shot(page, 'test-1rm-seance-libre')

  assert(errors.length === 0, `aucune erreur dans la console${errors.length ? ` : ${errors.join(' | ')}` : ''}`)
  console.log('\nBloc Force dans une séance : tout est vert.')
} finally {
  await browser.close()
  server.kill()
}
