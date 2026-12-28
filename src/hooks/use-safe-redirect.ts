'use client'

import { useCallback, useEffect, useRef } from 'react'
import { useRouter } from 'next/navigation'

const FALLBACK_MS = 4_000

/**
 * Cambia de página y, si la navegación interna no responde (p. ej. la pestaña tiene una versión
 * vieja de la app), la abre con una carga completa. Si la página cambia bien, el respaldo se cancela.
 */
export function useSafeRedirect() {
  const router = useRouter()
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(
    () => () => {
      if (timerRef.current) clearTimeout(timerRef.current)
    },
    []
  )

  return useCallback(
    (url: string) => {
      if (timerRef.current) clearTimeout(timerRef.current)
      timerRef.current = setTimeout(() => window.location.replace(url), FALLBACK_MS)
      router.replace(url)
    },
    [router]
  )
}
