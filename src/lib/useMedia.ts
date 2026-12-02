import { useSyncExternalStore } from 'react'

/** Écran large (ordinateur) : l'espace coach passe en mise en page bureau. */
export const WIDE_QUERY = '(min-width: 64rem)'

/** Suit une media query CSS (vraie ou fausse), mise à jour au redimensionnement. */
export function useMedia(query: string): boolean {
  return useSyncExternalStore(
    (onChange) => {
      const list = window.matchMedia(query)
      list.addEventListener('change', onChange)
      return () => list.removeEventListener('change', onChange)
    },
    () => window.matchMedia(query).matches,
    () => false,
  )
}

export const useWideScreen = () => useMedia(WIDE_QUERY)
