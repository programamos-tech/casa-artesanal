'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import type { Product } from '@/types'
import { ProductsService } from '@/lib/products-service'

const CATALOG_MAX_AGE_MS = 30_000

/**
 * Catálogo de la tienda en memoria para buscar sin ir al servidor en cada tecla.
 * `catalog` es null hasta que carga (o si falla): quien lo use debe tener un respaldo.
 */
export function useSaleCatalog(storeId: string | null | undefined, enabled: boolean) {
  const [loaded, setLoaded] = useState<{ storeId: typeof storeId; products: Product[] } | null>(null)
  const lastRequestRef = useRef<{ storeId: typeof storeId; at: number } | null>(null)

  const refreshIfStale = useCallback(async () => {
    if (!enabled) return
    const last = lastRequestRef.current
    if (last && last.storeId === storeId && Date.now() - last.at < CATALOG_MAX_AGE_MS) return

    const request = { storeId, at: Date.now() }
    lastRequestRef.current = request
    try {
      const products = await ProductsService.getSaleCatalog(storeId)
      if (lastRequestRef.current === request) setLoaded({ storeId, products })
    } catch {
      // Se conserva lo último cargado y se reintenta en el próximo uso
      if (lastRequestRef.current === request) lastRequestRef.current = null
    }
  }, [storeId, enabled])

  useEffect(() => {
    void refreshIfStale()
  }, [refreshIfStale])

  return {
    catalog: loaded && loaded.storeId === storeId ? loaded.products : null,
    refreshIfStale,
  }
}
