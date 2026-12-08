import { useQuery } from '@tanstack/react-query'
import { supabase, unwrap } from './supabase'
import type { Exercise, Profile } from './types'

export function useExercises() {
  return useQuery({
    queryKey: ['exercises'],
    queryFn: async () =>
      unwrap(await supabase.from('exercises').select('*').order('name')) as Exercise[],
    staleTime: 5 * 60_000,
  })
}

export function useProfiles(enabled = true) {
  return useQuery({
    queryKey: ['profiles'],
    enabled,
    queryFn: async () =>
      unwrap(await supabase.from('profiles').select('*').order('full_name')) as Profile[],
  })
}

export function byId<T extends { id: string }>(items: T[] | undefined): Map<string, T> {
  return new Map((items ?? []).map((item) => [item.id, item]))
}
