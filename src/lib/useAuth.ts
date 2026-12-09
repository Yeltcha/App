import { createContext, use } from 'react'
import type { Session } from '@supabase/supabase-js'
import type { Profile } from './types'

/** Espace affiché : un compte coach et athlète bascule de l'un à l'autre sans se reconnecter */
export type Mode = 'coach' | 'athlete'

export interface AuthState {
  session: Session | null
  profile: Profile | null
  loading: boolean
  isCoach: boolean
  isAthlete: boolean
  isAutonomous: boolean
  isAdmin: boolean
  /** Espaces disponibles pour ce compte */
  modes: Mode[]
  mode: Mode
  setMode: (mode: Mode) => void
  /** Vrai quand l'utilisateur arrive d'un lien d'invitation ou de réinitialisation */
  mustSetPassword: boolean
  clearMustSetPassword: () => void
  refreshProfile: () => void
}

export const AuthContext = createContext<AuthState | null>(null)

export function useAuth(): AuthState {
  const ctx = use(AuthContext)
  if (!ctx) throw new Error('useAuth doit être utilisé dans AuthProvider')
  return ctx
}
