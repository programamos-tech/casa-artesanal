'use client'

import { useEffect, useState } from 'react'
import { usePathname } from 'next/navigation'
import { RefreshCw } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useAppUpdate } from '@/hooks/use-app-update'

const SNOOZE_MS = 10 * 60_000

/** Avisa que hay versión nueva. Nunca recarga sola: podría perderse una factura a medias. */
export function AppUpdateNotice() {
  const pathname = usePathname()
  const hasUpdate = useAppUpdate()
  const [snoozed, setSnoozed] = useState(false)

  useEffect(() => {
    if (!snoozed) return
    const timer = setTimeout(() => setSnoozed(false), SNOOZE_MS)
    return () => clearTimeout(timer)
  }, [snoozed])

  // El catálogo público no lo usan los cajeros
  if (!hasUpdate || snoozed || pathname?.startsWith('/tienda')) return null

  const isEditingSale = pathname === '/sales/new'

  return (
    <div
      role="status"
      className="fixed inset-x-4 bottom-24 z-[200] mx-auto flex max-w-md flex-col gap-3 rounded-xl border border-amber-300 bg-amber-50 p-4 shadow-lg dark:border-amber-800 dark:bg-zinc-900 lg:bottom-6"
    >
      <div>
        <p className="text-sm font-semibold text-zinc-900 dark:text-zinc-50">Hay una versión nueva</p>
        <p className="mt-0.5 text-sm text-zinc-600 dark:text-zinc-300">
          {isEditingSale
            ? 'Termina esta factura o guárdala como borrador, y luego recarga.'
            : 'Recarga para seguir trabajando con la versión actualizada.'}
        </p>
      </div>
      <div className="flex justify-end gap-2">
        <Button type="button" size="sm" variant="outline" onClick={() => setSnoozed(true)}>
          Después
        </Button>
        <Button type="button" size="sm" onClick={() => window.location.reload()}>
          <RefreshCw className="mr-1.5 h-4 w-4" />
          Recargar
        </Button>
      </div>
    </div>
  )
}
