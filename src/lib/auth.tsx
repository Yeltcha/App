import { useEffect, useState, type ReactNode } from 'react'
import type { Session } from '@supabase/supabase-js'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { supabase, unwrap } from './supabase'
import type { Profile } from './types'
import { AuthContext, type AuthState, type Mode } from './useAuth'

const MODE_KEY = 'praug:mode'

function readMode(): Mode | null {
  try {
    const v = localStorage.getItem(MODE_KEY)
    return v === 'coach' || v === 'athlete' ? v : null
  } catch { return null }
}

function linkTypeFromUrl(): string | null {
  const hash = new URLSearchParams(window.location.hash.slice(1))
  const search = new URLSearchParams(window.location.search)
  return hash.get('type') ?? search.get('type')
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null)
  const [sessionLoading, setSessionLoading] = useState(true)
  const [mustSetPassword, setMustSetPassword] = useState(() => {
    const type = linkTypeFromUrl()
    return type === 'invite' || type === 'recovery'
  })

  const queryClient = useQueryClient()

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session)
      setSessionLoading(false)
    })
    const { data } = supabase.auth.onAuthStateChange((event, next) => {
      setSession(next)
      if (event === 'PASSWORD_RECOVERY') setMustSetPassword(true)
      if (event === 'SIGNED_OUT') queryClient.clear()
    })
    return () => data.subscription.unsubscribe()
  }, [queryClient])

  const userId = session?.user.id
  const profileQuery = useQuery({
    queryKey: ['profile', userId],
    enabled: Boolean(userId),
    queryFn: async () =>
      unwrap(await supabase.from('profiles').select('*').eq('id', userId!).single()) as Profile,
  })

  const profile = profileQuery.data ?? null
  const [storedMode, setStoredMode] = useState<Mode | null>(readMode)
  const modes: Mode[] = [profile?.is_coach && 'coach', profile?.is_athlete && 'athlete'].filter(Boolean) as Mode[]
  const mode: Mode = storedMode && modes.includes(storedMode) ? storedMode : (modes.includes('athlete') ? 'athlete' : 'coach')
  const value: AuthState = {
    session,
    profile,
    loading: sessionLoading || (Boolean(userId) && profileQuery.isPending),
    isCoach: Boolean(profile?.is_coach),
    isAthlete: Boolean(profile?.is_athlete),
    isAutonomous: Boolean(profile?.is_athlete && profile.is_autonomous),
    isAdmin: Boolean(profile?.is_admin),
    modes,
    mode,
    setMode: (next) => {
      setStoredMode(next)
      try { localStorage.setItem(MODE_KEY, next) } catch { /* stockage indisponible */ }
    },
    mustSetPassword,
    clearMustSetPassword: () => setMustSetPassword(false),
    refreshProfile: () => void profileQuery.refetch(),
  }

  return <AuthContext value={value}>{children}</AuthContext>
}
