// Test de bout en bout : séance libre renommée, historique en calendrier filtré par type,
// sections dépliables du profil et des stats.
// Prérequis : `npx supabase start`, puis `npm run build`.
// Lance : `npm run test:e2e:historique` (la base locale est réinitialisée).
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

const exercises = await one(admin.from('exercises').select('id, name'))
const exerciseId = (name) => {
  const found = exercises.find((e) => e.name === name)
  if (!found) throw new Error(`Exercice introuvable : ${name}`)
  return found.id
}

// Séances passées : une du programme (force, avec un test 1RM), une bonus, une libre de cardio le mois dernier
const now = new Date()
const utcNoon = (y, m, d) => new Date(Date.UTC(y, m, d, 12))
const daysAgo = (n) => utcNoon(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - n)
const lastMonth = utcNoon(now.getUTCFullYear(), now.getUTCMonth() - 1, 11)
const program = await one(admin.from('programs').insert({ name: 'Force 3 jours', created_by: ids.coach, is_active: true }).select().single())
await one(admin.from('program_athletes').insert({ program_id: program.id, athlete_id: ids.athlete }).select().single())
const [forceA, bras] = await one(admin.from('workouts').insert([
  { program_id: program.id, name: 'Force A', position: 0, is_bonus: false },
  { program_id: program.id, name: 'Bras plaisir', position: 1, is_bonus: true },
]).select().order('position'))
async function pastSession({ name, workout, date, sets }) {
  const end = new Date(date.getTime() + 60 * 60_000)
  const session = await one(admin.from('sessions').insert({
    athlete_id: ids.athlete, name, workout_id: workout?.id ?? null, started_at: date.toISOString(), ended_at: end.toISOString(),
  }).select().single())
  await one(admin.from('session_sets').insert(sets.map((s, i) => ({
    session_id: session.id, exercise_position: i, set_number: 1, done: true, completed_at: end.toISOString(), reps: 5, weight_kg: 100, ...s,
  }))))
  return session
}
const force = await pastSession({ name: 'Force A', workout: forceA, date: daysAgo(2), sets: [{ exercise_id: exerciseId('Squat barre'), specialty: 'force' }] })
await one(admin.from('one_rep_maxes').insert({ athlete_id: ids.athlete, exercise_id: exerciseId('Squat barre'), weight_kg: 140, tested_on: daysAgo(2).toISOString().slice(0, 10), session_id: force.id }))
await pastSession({ name: 'Bras plaisir', workout: bras, date: daysAgo(1), sets: [{ exercise_id: exerciseId('Curl marteau'), specialty: 'bodybuilding' }] })
await pastSession({ name: 'Force A', workout: forceA, date: new Date(lastMonth.getTime() + 3 * 3_600_000), sets: [{ exercise_id: exerciseId('Squat barre'), specialty: 'force' }] })
// Trois séances « Jambes » il y a deux mois : de quoi dépasser les 6 dernières séances
for (const d of [5, 12, 19]) {
  await pastSession({ name: 'Jambes', date: utcNoon(now.getUTCFullYear(), now.getUTCMonth() - 2, d), sets: [{ exercise_id: exerciseId('Presse à cuisses'), specialty: 'bodybuilding' }] })
}
await pastSession({ name: 'Rameur 5 km', date: lastMonth, sets: [{ exercise_id: exerciseId('Rameur'), specialty: 'cardio', reps: 0, weight_kg: 0, distance_m: 5000 }] })
await one(admin.from('body_weights').insert({ athlete_id: ids.athlete, weight_kg: 81.5, measured_on: daysAgo(3).toISOString().slice(0, 10) }))

const server = spawn('npx', ['vite', 'preview', '--host', '127.0.0.1', '--port', '5173', '--strictPort'], { stdio: 'ignore' })
for (let i = 0; i < 50; i++) {
  try { if ((await fetch(APP)).ok) break } catch { /* pas encore prêt */ }
  await new Promise((r) => setTimeout(r, 200))
}

const browser = await chromium.launch()
const errors = []
const shot = (page, name) => page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true })
const dayLabel = (date) => date.toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Europe/Paris' })
const monthLabel = (date) => date.toLocaleDateString('fr-FR', { month: 'long', year: 'numeric', timeZone: 'Europe/Paris' })

try {
  const context = await browser.newContext({ locale: 'fr-FR', timezoneId: 'Europe/Paris', ...devices['Pixel 7'] })
  const athlete = await context.newPage()
  athlete.on('pageerror', (e) => errors.push(e.message))
  athlete.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(m.text()) })

  await athlete.goto(APP)
  await athlete.getByLabel('Email').fill(ATHLETE.email)
  await athlete.getByLabel('Mot de passe').fill(ATHLETE.password)
  await athlete.getByRole('button', { name: 'Se connecter' }).click()

  step('Séance libre : un nom au lancement, puis renommée en cours de séance')
  await athlete.getByRole('navigation', { name: 'Navigation principale' }).getByRole('link', { name: 'Séance' }).click()
  await athlete.getByRole('button', { name: 'Démarrer une séance libre' }).click()
  await athlete.getByLabel('Nom de la séance').fill('Dos maison')
  await shot(athlete, 'libre-nom')
  await athlete.getByRole('button', { name: 'C’est parti' }).click()
  await athlete.getByRole('heading', { name: 'Dos maison', level: 1 }).waitFor()
  assert(true, 'la séance libre démarre avec le nom choisi')
  await athlete.getByRole('button', { name: 'Renommer la séance' }).click()
  await athlete.getByLabel('Nouveau nom de la séance').fill('Dos et biceps')
  await shot(athlete, 'libre-renommer')
  await athlete.getByRole('button', { name: 'Enregistrer' }).click()
  await athlete.getByRole('heading', { name: 'Dos et biceps', level: 1 }).waitFor()
  await athlete.reload()
  await athlete.getByRole('heading', { name: 'Dos et biceps', level: 1 }).waitFor()
  const [active] = await one(admin.from('sessions').select('name').is('ended_at', null))
  assert(active.name === 'Dos et biceps', 'nouveau nom enregistré')
  await athlete.getByRole('button', { name: 'Ajouter un exercice' }).click()
  await athlete.getByRole('searchbox', { name: 'Rechercher un exercice' }).fill('curl marteau')
  await athlete.getByRole('dialog').getByRole('button', { name: /Curl marteau/ }).click()
  await athlete.getByLabel('Série faite, Curl marteau, série 1').check()
  await athlete.getByRole('button', { name: 'Terminer la séance' }).click()
  await athlete.getByRole('button', { name: 'Enregistrer la séance' }).click()
  await athlete.waitForURL(/\/historique\/[0-9a-f-]+$/)
  await athlete.getByRole('heading', { name: 'Dos et biceps', level: 1 }).waitFor()
  assert(true, 'la séance terminée garde son nom')

  step('Historique en calendrier')
  await athlete.getByRole('navigation', { name: 'Navigation principale' }).getByRole('link', { name: 'Historique' }).click()
  await athlete.getByRole('heading', { name: monthLabel(now), level: 2, exact: true }).waitFor()
  assert(true, 'le calendrier s’ouvre sur le mois de la dernière séance')
  const recentList = athlete.getByRole('list', { name: 'Dernières séances' })
  const card = (list, name) => list.getByRole('button', { name: new RegExp(name) })
  await card(recentList, 'Dos et biceps').waitFor()
  assert(await recentList.getByRole('listitem').count() === 6, 'les 6 dernières séances, tous mois confondus')
  assert(await athlete.getByText('6 sur 8 séances').isVisible(), 'compteur des séances affichées')
  const filter = athlete.getByRole('combobox', { name: 'Filtrer par séance' })
  assert(await athlete.locator('label').getByText('Séance', { exact: true }).count() === 0, 'plus de libellé « Séance » au-dessus du calendrier')
  const title = await athlete.getByRole('heading', { name: 'Dernières séances', level: 2 }).boundingBox()
  const select = await filter.boundingBox()
  assert(Math.abs((title.y + title.height / 2) - (select.y + select.height / 2)) < 12 && select.x > title.x + title.width, 'le menu déroulant est sur la même ligne, à droite du titre « Dernières séances »')
  const labels = (await filter.locator('option').allTextContents()).join('|')
  assert(labels === 'Toutes (8)|Bras plaisir (1)|Dos et biceps (1)|Force A (2)|Jambes (3)|Rameur 5 km (1)', `menu déroulant des noms de séances, avec leur nombre : ${labels}`)
  const dos = card(recentList, 'Dos et biceps')
  const dosText = await dos.textContent()
  assert(await dos.getAttribute('aria-expanded') === 'false' && dosText.includes(`${String(now.getUTCDate()).padStart(2, '0')}/${String(now.getUTCMonth() + 1).padStart(2, '0')}/${now.getUTCFullYear()}`), `carte repliée : date en JJ/MM/AAAA (${dosText})`)
  const forceText = await card(recentList, 'Force A').first().textContent()
  assert(/60 min/.test(forceText) && /1 série/.test(forceText) && !/durée/.test(forceText), `durée en minutes sans « durée », nombre de séries (${forceText})`)
  const setsColor = await recentList.locator('.session-fold-sets b').first().evaluate((el) => getComputedStyle(el).color)
  assert(setsColor === 'rgb(255, 176, 138)', `nombre de séries en couleur d’accent (${setsColor})`)
  assert(await recentList.locator('.kind-tag').first().isHidden(), 'types et volume cachés tant que la carte est repliée')
  await shot(athlete, 'historique-calendrier')
  await athlete.getByRole('button', { name: 'Afficher 2 séances de plus' }).click()
  await athlete.getByText('8 sur 8 séances').waitFor()
  assert(await recentList.getByRole('listitem').count() === 8 && await athlete.locator('.more-button').count() === 0, 'le bouton + charge les séances suivantes, puis disparaît')
  await shot(athlete, 'historique-plus')

  await athlete.locator('.calendar').getByRole('button', { name: new RegExp(`${dayLabel(daysAgo(2))}, 1 séance`) }).click()
  const dayList = athlete.getByRole('list', { name: new RegExp(dayLabel(daysAgo(2))) })
  await card(dayList, 'Force A').waitFor()
  assert(await dayList.getByRole('listitem').count() === 1, 'un jour choisi : ses séances seulement')
  await card(dayList, 'Force A').click()
  await dayList.locator('.kind-tag').first().waitFor()
  assert((await dayList.locator('.kind-tag').allTextContents()).join('|') === 'Programme|Force|Test 1RM', 'carte dépliée : les types de la séance en pastilles')
  assert(await athlete.locator('.calendar').getByRole('button', { name: new RegExp(dayLabel(daysAgo(2))) }).getAttribute('aria-pressed') === 'true', 'le jour choisi est marqué')
  await shot(athlete, 'historique-jour')
  await dayList.getByRole('link', { name: /Voir la séance Force A/ }).click()
  await athlete.getByRole('heading', { name: 'Force A', level: 1 }).waitFor()
  await athlete.goBack()
  await athlete.getByRole('list', { name: new RegExp(dayLabel(daysAgo(2))) }).waitFor()
  assert(true, 'retour depuis le détail : le jour choisi est conservé')
  await athlete.getByRole('button', { name: 'Revenir aux dernières séances' }).click()
  await recentList.waitFor()
  assert(true, 'retour aux dernières séances')

  step('Filtre par nom de séance')
  await filter.selectOption({ label: 'Force A (2)' })
  await athlete.getByText('2 sur 2 séances').waitFor()
  assert(await recentList.getByRole('listitem').count() === 2 && await athlete.locator('.more-button').count() === 0, 'filtre « Force A » : ses deux séances, sur deux mois')
  await shot(athlete, 'historique-filtre')
  await filter.selectOption({ label: 'Rameur 5 km (1)' })
  await athlete.getByRole('heading', { name: monthLabel(lastMonth), level: 2, exact: true }).waitFor()
  await card(recentList, 'Rameur 5 km').waitFor()
  assert(await recentList.getByRole('listitem').count() === 1, 'filtre « Rameur 5 km » : le calendrier va au mois de cette séance')
  await athlete.locator('.calendar').getByRole('button', { name: new RegExp(`${dayLabel(lastMonth)}, 1 séance`) }).click()
  await card(athlete.getByRole('list', { name: new RegExp(dayLabel(lastMonth)) }), 'Rameur 5 km').waitFor()
  await shot(athlete, 'historique-cardio')
  await filter.selectOption({ label: 'Jambes (3)' })
  await card(recentList, 'Jambes').first().waitFor()
  assert(await recentList.getByRole('listitem').count() === 3, 'filtre « Jambes » : ses trois séances')
  await filter.selectOption({ label: 'Toutes (8)' })
  await athlete.getByText('6 sur 8 séances').waitFor()
  assert(true, 'retour à toutes les séances : de nouveau les 6 dernières')

  step('Profil : sections dépliables')
  await athlete.getByRole('navigation', { name: 'Navigation principale' }).getByRole('link', { name: 'Profil' }).click()
  const poids = athlete.getByRole('button', { name: /^Évolution du poids/ })
  await poids.waitFor()
  assert(await poids.getAttribute('aria-expanded') === 'false', 'sections repliées au départ')
  assert(/Dernière pesée : 81,5\s?kg/.test(await poids.textContent()), 'le résumé de la section reste lisible replié')
  assert(/1 mouvement suivi/.test(await athlete.getByRole('button', { name: /1RM et objectifs/ }).textContent()), 'résumé des 1RM')
  await shot(athlete, 'profil-replie')
  await poids.click()
  await athlete.getByRole('form', { name: 'Ajouter une pesée' }).waitFor()
  await athlete.reload()
  await athlete.getByRole('form', { name: 'Ajouter une pesée' }).waitFor()
  assert(true, 'la section ouverte le reste au retour sur la page')
  await athlete.getByRole('button', { name: /1RM et objectifs/ }).click()
  await athlete.locator('.max-row').filter({ hasText: 'Squat barre' }).waitFor()
  await shot(athlete, 'profil-deplie')

  step('Stats : sections dépliables')
  await athlete.getByRole('navigation', { name: 'Navigation principale' }).getByRole('link', { name: 'Stats' }).click()
  await athlete.locator('.kpi dd').first().waitFor()
  const recent = 3 + (now.getTime() - lastMonth.getTime() < 30 * 86_400_000 ? 2 : 0)
  assert(await athlete.locator('.kpi dd').first().textContent() === String(recent), 'indicateurs ouverts au départ')
  const progression = athlete.getByRole('button', { name: /^Progression par exercice/ })
  assert(await progression.getAttribute('aria-expanded') === 'false', 'progression repliée au départ')
  await shot(athlete, 'stats-replie')
  await progression.click()
  await athlete.getByLabel('Exercice', { exact: true }).waitFor()
  assert(!(await athlete.getByRole('button', { name: /Tout (dé|re)plier/ }).count()), 'stats : plus de bouton « Tout déplier »')
  await athlete.getByRole('button', { name: /^Indicateurs/ }).click()
  await athlete.locator('.kpi').first().waitFor({ state: 'detached' })
  assert(await athlete.locator('.kpi').count() === 0, 'indicateurs repliés d’un geste')
  assert(errors.length === 0, `aucune erreur dans la console${errors.length ? ` : ${errors.join(' | ')}` : ''}`)
} finally {
  await browser.close()
  server.kill()
}
console.log('\nSéance libre renommée, historique en calendrier, profil et stats dépliables : tout est bon.')
