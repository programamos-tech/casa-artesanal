'use client'

import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
  type ReactNode,
} from 'react'
import { useRouter } from 'next/navigation'
import { toast } from 'sonner'
import { CashRequiredModal } from '@/components/caja/cash-required-modal'
import {
  getCashOperationGate,
  type CashGateAction,
  type CashGateStatus,
} from '@/lib/cash-operation-gate'

interface CashOperationGateContextValue {
  ensureCashReady: (
    action: CashGateAction,
    options?: { allowPreviousDay?: boolean }
  ) => Promise<boolean>
}

const CashOperationGateContext = createContext<CashOperationGateContextValue | null>(
  null
)

export function CashOperationGateProvider({ children }: { children: ReactNode }) {
  const router = useRouter()
  const [blocked, setBlocked] = useState<{
    status: Exclude<CashGateStatus, 'ok'>
    action: CashGateAction
    options?: { allowPreviousDay?: boolean }
  } | null>(null)
  const [retrying, setRetrying] = useState(false)

  const ensureCashReady = useCallback(
    async (action: CashGateAction, options?: { allowPreviousDay?: boolean }) => {
      const gate = await getCashOperationGate()
      if (gate.status === 'ok') {
        setBlocked(null)
        return true
      }
      if (gate.status === 'must_close' && options?.allowPreviousDay) {
        setBlocked(null)
        return true
      }
      setBlocked({ status: gate.status, action, options })
      return false
    },
    []
  )

  const retry = async () => {
    if (!blocked || retrying) return
    setRetrying(true)
    try {
      const ok = await ensureCashReady(blocked.action, blocked.options)
      if (ok) toast.success('Conexión recuperada: la caja está abierta. Ya puedes continuar.')
    } finally {
      setRetrying(false)
    }
  }

  const value = useMemo(() => ({ ensureCashReady }), [ensureCashReady])

  return (
    <CashOperationGateContext.Provider value={value}>
      {children}
      <CashRequiredModal
        isOpen={Boolean(blocked)}
        status={blocked?.status || 'must_open'}
        action={blocked?.action || 'sale'}
        retrying={retrying}
        onDismiss={() => setBlocked(null)}
        onRetry={() => void retry()}
        onGoToCaja={() => {
          setBlocked(null)
          router.push('/caja')
        }}
      />
    </CashOperationGateContext.Provider>
  )
}

export function useCashOperationGate() {
  const ctx = useContext(CashOperationGateContext)
  if (!ctx) {
    throw new Error('useCashOperationGate debe usarse dentro de CashOperationGateProvider')
  }
  return ctx
}
