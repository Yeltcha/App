/** Taille d'une page : le plafond de lignes renvoyées par l'API Supabase (max_rows). */
export const PAGE_SIZE = 1000

type Page<T> = PromiseLike<{ data: T[] | null; error: { message: string } | null }>

/**
 * Toutes les lignes d'une requête, page par page.
 * L'API Supabase s'arrête à 1 000 lignes sans erreur : au-delà, les plus récentes disparaîtraient des stats.
 * La requête doit avoir un tri stable (ajouter une colonne unique en dernier tri).
 */
export async function selectAll<T>(page: (from: number, to: number) => Page<T>, size = PAGE_SIZE): Promise<T[]> {
  const rows: T[] = []
  for (let from = 0; ; from += size) {
    const { data, error } = await page(from, from + size - 1)
    if (error) throw new Error(error.message)
    rows.push(...(data ?? []))
    if (!data || data.length < size) return rows
  }
}
