'use client'

import { useEffect, useState } from 'react'

const CHECK_INTERVAL_MS = 5 * 60_000
const MIN_GAP_MS = 30_000

/** Versión con la que se cargó esta pestaña. Vacía en desarrollo: ahí no se revisa. */
const LOADED_VERSION = process.env.NEXT_PUBLIC_APP_VERSION || ''

/** true cuando ya se publicó una versión distinta a la que tiene abierta esta pestaña. */
export function useAppUpdate(): boolean {
  const [hasUpdate, setHasUpdate] = useState(false)

  useEffect(() => {
    if (!LOADED_VERSION || hasUpdate) return
    let cancelled = false
    let lastCheck = 0

    const check = async () => {
      if (document.visibilityState === 'hidden') return
      if (Date.now() - lastCheck < MIN_GAP_MS) return
      lastCheck = Date.now()
      try {
        const response = await fetch('/api/version', { cache: 'no-store' })
        if (!response.ok) return
        const { version } = (await response.json()) as { version?: string }
        if (!cancelled && version && version !== LOADED_VERSION) setHasUpdate(true)
      } catch {
        // Sin conexión: se reintenta en la próxima revisión
      }
    }

    void check()
    const interval = setInterval(check, CHECK_INTERVAL_MS)
    window.addEventListener('focus', check)
    document.addEventListener('visibilitychange', check)
    return () => {
      cancelled = true
      clearInterval(interval)
      window.removeEventListener('focus', check)
      document.removeEventListener('visibilitychange', check)
    }
  }, [hasUpdate])

  return hasUpdate
}
