import { useState } from 'react'

function readStates(key: string): Record<string, boolean> {
  try {
    const value = JSON.parse(localStorage.getItem(key) ?? '{}')
    return value && typeof value === 'object' && !Array.isArray(value) ? value : {}
  } catch { return {} }
}

/**
 * Sections dépliables d'une page (Profil, Stats) : chaque section a un état par défaut,
 * et le choix de l'utilisateur est gardé dans le navigateur.
 */
export function useFoldSections(key: string, defaults: Record<string, boolean>) {
  const [states, setStates] = useState<Record<string, boolean>>(() => readStates(key))
  const save = (next: Record<string, boolean>) => {
    setStates(next)
    try { localStorage.setItem(key, JSON.stringify(next)) } catch { /* stockage indisponible */ }
  }
  const isOpen = (id: string) => states[id] ?? defaults[id] ?? false
  const all = Object.keys(defaults)
  return {
    isOpen,
    setOpen: (id: string, open: boolean) => save({ ...states, [id]: open }),
    /** Tout déplier (true) ou tout replier (false), parmi les sections affichées (toutes par défaut) */
    setAll: (open: boolean, ids: string[] = all) => save({ ...states, ...Object.fromEntries(ids.map((id) => [id, open])) }),
    allOpen: (ids: string[] = all) => ids.every(isOpen),
  }
}
