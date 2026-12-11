import { lazy, Suspense } from 'react'
import { Link, NavLink, Navigate, Route, Routes, useLocation, useNavigate } from 'react-router'
import { useAuth, type Mode } from './lib/useAuth'
import { useActiveSession, useSessionSets } from './lib/sessions'
import { Icon, type IconName } from './components/Icon'
import { Loading } from './components/Feedback'
import { LoginPage } from './pages/LoginPage'
import { SetPasswordPage } from './pages/SetPasswordPage'
import { HomePage } from './pages/HomePage'

const ActiveSessionPage = lazy(() => import('./pages/ActiveSessionPage'))
const HistoryPage = lazy(() => import('./pages/HistoryPage'))
const MySessionsPage = lazy(() => import('./pages/MySessionsPage'))
const SessionDetailPage = lazy(() => import('./pages/SessionDetailPage'))
const StatsPage = lazy(() => import('./pages/StatsPage'))
const ProfilePage = lazy(() => import('./pages/ProfilePage'))
const LibraryPage = lazy(() => import('./pages/LibraryPage'))
const ProgramsPage = lazy(() => import('./pages/ProgramsPage'))
const ProgramEditPage = lazy(() => import('./pages/ProgramEditPage'))
const ProgramPlannerPage = lazy(() => import('./pages/ProgramPlannerPage'))
const ForceBlocksPage = lazy(() => import('./pages/ForceBlocksPage'))
const ForceBlockEditPage = lazy(() => import('./pages/ForceBlockEditPage'))
const AthletesPage = lazy(() => import('./pages/AthletesPage'))

const MAIN_NAV: { to: string; label: string; icon: IconName }[] = [
  { to: '/', label: 'Accueil', icon: 'home' },
  { to: '/seance', label: 'Séance', icon: 'dumbbell' },
  { to: '/historique', label: 'Historique', icon: 'history' },
  { to: '/stats', label: 'Stats', icon: 'chart' },
]

const COACH_NAV: { to: string; label: string; icon: IconName }[] = [
  { to: '/athletes', label: 'Athlètes', icon: 'users' },
  { to: '/programmes', label: 'Programmes', icon: 'list' },
  { to: '/bibliotheque', label: 'Exercices', icon: 'book' },
  { to: '/stats', label: 'Stats', icon: 'chart' },
]

function initials(name: string | undefined): string {
  if (!name) return ''
  return name.split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]!.toLocaleUpperCase('fr')).join('')
}

/** Bascule entre l'espace coach et l'espace athlète d'un même compte, sans reconnexion. */
function ModeSwitch() {
  const { modes, mode, setMode } = useAuth()
  const navigate = useNavigate()
  if (modes.length < 2) return null
  const go = (next: Mode) => {
    if (next === mode) return
    setMode(next)
    navigate(next === 'coach' ? '/athletes' : '/')
  }
  return (
    <div className="mode-switch" role="group" aria-label="Espace">
      <button type="button" aria-pressed={mode === 'coach'} onClick={() => go('coach')}>Coach</button>
      <button type="button" aria-pressed={mode === 'athlete'} onClick={() => go('athlete')}>Athlète</button>
    </div>
  )
}

/** Progression de la séance en cours (séries cochées sur le total), pour l'anneau de l'onglet Séance. */
function useSessionRatio(userId: string | undefined, enabled: boolean): number | null {
  const active = useActiveSession(enabled ? userId : undefined)
  const sets = useSessionSets(active.data?.id)
  if (!active.data || !sets.data || sets.data.length === 0) return null
  return sets.data.filter((s) => s.done).length / sets.data.length
}

/**
 * Menu flottant : une plaque noire accrochée au bord de l'écran (en bas sur téléphone,
 * à gauche sur ordinateur), chaque icône dans un anneau. L'anneau de la séance suit les séries faites.
 */
function NavRail({ coach, label }: { coach: boolean; label: string }) {
  const { profile } = useAuth()
  const nav = coach ? COACH_NAV : MAIN_NAV
  const sessionRatio = useSessionRatio(profile?.id, !coach)
  return (
    <nav aria-label={label} className={coach ? 'tab-bar coach' : 'tab-bar'}>
      <svg className="nav-defs" aria-hidden="true" width="0" height="0" focusable="false">
        <defs>
          <linearGradient id="nav-aube" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#c4ecee" />
            <stop offset="100%" stopColor="var(--aube-1)" />
          </linearGradient>
        </defs>
      </svg>
      {nav.map((item) => {
        const main = item.to === '/seance'
        return (
          <NavLink key={item.to} to={item.to} end={item.to === '/'} className={main ? 'nav-item tab-main' : 'nav-item'} title={item.label}>
            {({ isActive }) => {
              const ratio = main && sessionRatio !== null ? sessionRatio : isActive ? 1 : 0
              return (
                <>
                  <span className="nav-ring" aria-hidden="true">
                    <svg viewBox="0 0 44 44" width="44" height="44">
                      <circle className="nav-ring-track" cx="22" cy="22" r="20" pathLength="100" />
                      {ratio > 0 && (
                        <circle className="nav-ring-fill" cx="22" cy="22" r="20" pathLength="100"
                          strokeDasharray={`${ratio * 100} 100`} />
                      )}
                    </svg>
                    <Icon name={item.icon} />
                  </span>
                  <span className="visually-hidden">{item.label}</span>
                </>
              )
            }}
          </NavLink>
        )
      })}
    </nav>
  )
}

export function App() {
  const { session, loading, mustSetPassword, profile, mode, isAutonomous } = useAuth()
  const { pathname } = useLocation()

  if (loading) return <main className="page"><Loading /></main>
  if (!session) return <LoginPage />
  if (mustSetPassword) return <SetPasswordPage />

  const coach = mode === 'coach'
  const home = coach ? '/athletes' : '/'

  return (
    <div className={coach ? 'shell coach' : pathname === '/' ? 'shell home-shell' : 'shell'}>
      <header className="top-bar">
        <Link to={home} className="brand">Praug</Link>
        <ModeSwitch />
        {/* Les initiales du compte mènent au profil (plus d'entrée Profil dans le menu) */}
        <NavLink to="/profil" className="user-name" title={`Profil${profile?.full_name ? ` de ${profile.full_name}` : ''}`}>
          <span aria-hidden="true">{initials(profile?.full_name)}</span>
          <span className="visually-hidden">Profil</span>
        </NavLink>
      </header>

      <main className="page" id="contenu">
        <Suspense fallback={<Loading />}>
          {coach ? (
            <Routes>
              <Route path="/athletes" element={<AthletesPage />} />
              <Route path="/programmes" element={<ProgramsPage />} />
              <Route path="/programmes/:id" element={<ProgramEditPage />} />
              <Route path="/programmes/:id/blocs" element={<ProgramPlannerPage />} />
              <Route path="/blocs-force" element={<ForceBlocksPage />} />
              <Route path="/blocs-force/:id" element={<ForceBlockEditPage />} />
              <Route path="/bibliotheque" element={<LibraryPage />} />
              <Route path="/stats" element={<StatsPage />} />
              <Route path="/historique" element={<HistoryPage />} />
              <Route path="/historique/:id" element={<SessionDetailPage />} />
              <Route path="/profil" element={<ProfilePage />} />
              <Route path="*" element={<Navigate to={home} replace />} />
            </Routes>
          ) : (
            <Routes>
              <Route path="/" element={<HomePage />} />
              <Route path="/seance" element={<ActiveSessionPage />} />
              <Route path="/mes-seances" element={<MySessionsPage />} />
              <Route path="/historique" element={<HistoryPage />} />
              <Route path="/historique/:id" element={<SessionDetailPage />} />
              <Route path="/stats" element={<StatsPage />} />
              <Route path="/profil" element={<ProfilePage />} />
              {isAutonomous && (
                <>
                  <Route path="/programmes" element={<ProgramsPage />} />
                  <Route path="/programmes/:id" element={<ProgramEditPage />} />
                  <Route path="/programmes/:id/blocs" element={<ProgramPlannerPage />} />
                </>
              )}
              <Route path="*" element={<Navigate to={home} replace />} />
            </Routes>
          )}
        </Suspense>
      </main>

      {/* L'accueil athlète porte son propre menu, en cercle autour du prochain entraînement */}
      {(coach || pathname !== '/') && <NavRail coach={coach} label={coach ? 'Espace coach' : 'Navigation principale'} />}
    </div>
  )
}
