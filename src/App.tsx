import { lazy, Suspense } from 'react'
import { NavLink, Navigate, Route, Routes, useNavigate } from 'react-router'
import { useAuth, type Mode } from './lib/auth'
import { Icon, type IconName } from './components/Icon'
import { Loading } from './components/Feedback'
import { LoginPage } from './pages/LoginPage'
import { SetPasswordPage } from './pages/SetPasswordPage'
import { HomePage } from './pages/HomePage'

const ActiveSessionPage = lazy(() => import('./pages/ActiveSessionPage'))
const HistoryPage = lazy(() => import('./pages/HistoryPage'))
const SessionDetailPage = lazy(() => import('./pages/SessionDetailPage'))
const StatsPage = lazy(() => import('./pages/StatsPage'))
const ProfilePage = lazy(() => import('./pages/ProfilePage'))
const LibraryPage = lazy(() => import('./pages/LibraryPage'))
const ProgramsPage = lazy(() => import('./pages/ProgramsPage'))
const ProgramEditPage = lazy(() => import('./pages/ProgramEditPage'))
const ProgramPlannerPage = lazy(() => import('./pages/ProgramPlannerPage'))
const ProgramImportPage = lazy(() => import('./pages/ProgramImportPage'))
const ForceBlocksPage = lazy(() => import('./pages/ForceBlocksPage'))
const ForceBlockEditPage = lazy(() => import('./pages/ForceBlockEditPage'))
const AthletesPage = lazy(() => import('./pages/AthletesPage'))

const MAIN_NAV: { to: string; label: string; icon: IconName }[] = [
  { to: '/', label: 'Accueil', icon: 'home' },
  { to: '/seance', label: 'Séance', icon: 'dumbbell' },
  { to: '/historique', label: 'Historique', icon: 'history' },
  { to: '/stats', label: 'Stats', icon: 'chart' },
  { to: '/profil', label: 'Profil', icon: 'user' },
]

const COACH_NAV: { to: string; label: string; icon: IconName }[] = [
  { to: '/athletes', label: 'Athlètes', icon: 'users' },
  { to: '/programmes', label: 'Programmes', icon: 'list' },
  { to: '/bibliotheque', label: 'Bibliothèque', icon: 'book' },
  { to: '/stats', label: 'Stats', icon: 'chart' },
  { to: '/profil', label: 'Profil', icon: 'user' },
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

export function App() {
  const { session, loading, mustSetPassword, profile, mode, isAutonomous } = useAuth()

  if (loading) return <main className="page"><Loading /></main>
  if (!session) return <LoginPage />
  if (mustSetPassword) return <SetPasswordPage />

  const coach = mode === 'coach'
  const nav = coach ? COACH_NAV : MAIN_NAV
  const home = coach ? '/athletes' : '/'

  return (
    <div className={coach ? 'shell coach' : 'shell'}>
      <header className="top-bar">
        <a href={home} className="brand">
          <span className="brand-mark" aria-hidden="true" />
          Praug
        </a>
        <ModeSwitch />
        <span className="user-name" role="img" title={profile?.full_name} aria-label={profile?.full_name}>{initials(profile?.full_name)}</span>
      </header>

      <main className="page" id="contenu">
        <Suspense fallback={<Loading />}>
          {coach ? (
            <Routes>
              <Route path="/athletes" element={<AthletesPage />} />
              <Route path="/programmes" element={<ProgramsPage />} />
              <Route path="/programmes/import" element={<ProgramImportPage />} />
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

      <nav aria-label={coach ? 'Espace coach' : 'Navigation principale'} className={coach ? 'tab-bar coach' : 'tab-bar'}>
        {nav.map((item) => (
          <NavLink key={item.to} to={item.to} end={item.to === '/'} className={item.to === '/seance' ? 'tab-main' : undefined}>
            <Icon name={item.icon} />
            <span className="visually-hidden">{item.label}</span>
          </NavLink>
        ))}
      </nav>
    </div>
  )
}
