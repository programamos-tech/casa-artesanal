import { supabaseAdmin } from './supabase'
import type { CashSession, CashSessionLiveSummary } from '@/types'
import { getCurrentUserStoreId, getCurrentUser } from './store-helper'
import {
  buildCashCloseWhatsAppMessage,
  type CashCloseEgresoLine,
  type CashCloseReportInput,
  type CashCloseSaleLine,
} from './cash-close-whatsapp'
import { getEgresoConceptLabel } from './egreso-concepts'

const MAIN_STORE_ID = '00000000-0000-0000-0000-000000000001'

const BOGOTA_TZ = 'America/Bogota'

const OPEN_SESSION_ATTEMPTS = 3
const OPEN_SESSION_TIMEOUT_MS = 3000
const OPEN_SESSION_RETRY_MS = 400

/** No se pudo consultar la caja (red caída, tiempo agotado…). No significa que esté cerrada. */
export class CashSessionLookupError extends Error {
  constructor() {
    super('Sin conexión: no pudimos verificar la caja. Revisa el internet y vuelve a intentar.')
    this.name = 'CashSessionLookupError'
  }
}

export function isCashSessionLookupError(error: unknown): error is CashSessionLookupError {
  return error instanceof CashSessionLookupError
}

export function getCashRegisterStoreId(): string {
  return getCurrentUserStoreId() || MAIN_STORE_ID
}

/** Fecha calendario YYYY-MM-DD en zona Colombia. */
export function getBogotaDateKey(isoOrDate: string | Date = new Date()): string {
  const d = typeof isoOrDate === 'string' ? new Date(isoOrDate) : isoOrDate
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: BOGOTA_TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(d)
}

/** Medianoche del día calendario en Colombia (UTC-5, sin DST). */
export function getBogotaDayStartISO(isoOrDate: string | Date = new Date()): string {
  const key = getBogotaDateKey(isoOrDate)
  return `${key}T00:00:00-05:00`
}

export type TodaySalesBeforeOpen = {
  salesCount: number
  salesTotal: number
  invoiceNumbers: string[]
  dayStart: string
  canInclude: boolean
}

/** true si la caja se abrió en un día calendario anterior (Colombia). */
export function isCashSessionFromPreviousDay(openedAt: string, now: Date = new Date()): boolean {
  return getBogotaDateKey(openedAt) < getBogotaDateKey(now)
}

/** Hora local Colombia (0–23). */
export function getBogotaHour(now: Date = new Date()): number {
  const hour = new Intl.DateTimeFormat('en-US', {
    timeZone: BOGOTA_TZ,
    hour: 'numeric',
    hour12: false,
  }).format(now)
  return Number(hour)
}

/** A partir de las 19:00 (Colombia) se avisa que conviene cerrar el turno del día. */
export const CASH_CLOSING_REMINDER_HOUR = 19

export type CashSessionSemaphore = 'green' | 'orange' | 'red'

export function getCashSessionSemaphore(
  openedAt: string,
  now: Date = new Date()
): CashSessionSemaphore {
  if (isCashSessionFromPreviousDay(openedAt, now)) return 'red'
  if (getBogotaHour(now) >= CASH_CLOSING_REMINDER_HOUR) return 'orange'
  return 'green'
}

export type CashOpenSessionStatus = {
  sessionId: string
  storeId: string
  storeName: string
  openedAt: string
  openedByName: string
  status: CashSessionSemaphore
}

/** @deprecated Use CashOpenSessionStatus */
export type CashStaleOpenAlert = CashOpenSessionStatus

export type CashCloseBlocker = {
  kind: 'draft' | 'empty_items'
  id: string
  invoiceNumber: string
  clientName: string
  total: number
  status: string
}

export type CashSessionDifferenceView = {
  amount: number
  kind: 'match' | 'over' | 'under' | 'remaining'
  label: string
}

/** Cómo mostrar la columna de diferencia en historial / detalle. */
export function getCashSessionDifferenceView(
  session: Pick<CashSession, 'countedCash' | 'expectedCash' | 'difference'>
): CashSessionDifferenceView {
  const expected = session.expectedCash || 0
  const counted = session.countedCash

  // Sin conteo físico registrado: es lo que quedó en gaveta, no un faltante negativo.
  if (counted == null || counted === 0) {
    if (expected > 0) {
      return { amount: expected, kind: 'remaining', label: 'Quedó' }
    }
    return { amount: 0, kind: 'match', label: 'Cuadra' }
  }

  const diff = session.difference ?? counted - expected
  if (diff === 0) return { amount: 0, kind: 'match', label: 'Cuadra' }
  if (diff > 0) return { amount: diff, kind: 'over', label: 'Sobra' }
  return { amount: diff, kind: 'under', label: 'Falta' }
}

export function cashSessionDifferenceTone(
  kind: CashSessionDifferenceView['kind']
): string {
  switch (kind) {
    case 'match':
      return 'text-emerald-700 dark:text-emerald-400'
    case 'over':
      return 'text-sky-700 dark:text-sky-400'
    case 'under':
      return 'text-red-600 dark:text-red-400'
    case 'remaining':
      return 'text-zinc-700 dark:text-zinc-300'
  }
}

export function formatCashCloseBlockersMessage(blockers: CashCloseBlocker[]): string {
  if (blockers.length === 0) return ''
  const drafts = blockers.filter((b) => b.kind === 'draft')
  const empty = blockers.filter((b) => b.kind === 'empty_items')
  const parts: string[] = [
    'No se puede cerrar la caja: hay facturas que debes corregir o anular primero.',
  ]
  if (empty.length > 0) {
    parts.push(
      `Ventas sin productos (${empty.length}): ${empty
        .slice(0, 5)
        .map((b) => `${b.invoiceNumber || 'S/N'} ($${Math.round(b.total).toLocaleString('es-CO')})`)
        .join(', ')}${empty.length > 5 ? '…' : ''}`
    )
  }
  if (drafts.length > 0) {
    parts.push(
      `Borradores abiertos (${drafts.length}): ${drafts
        .slice(0, 5)
        .map((b) => b.invoiceNumber || 'Sin número')
        .join(', ')}${drafts.length > 5 ? '…' : ''}`
    )
  }
  return parts.join(' ')
}

function mapRow(row: any): CashSession {
  return {
    id: row.id,
    storeId: row.store_id,
    status: row.status,
    openingCash: Number(row.opening_cash) || 0,
    openedAt: row.opened_at,
    openedBy: row.opened_by ?? null,
    openedByName: row.opened_by_name || '',
    closedAt: row.closed_at ?? null,
    closedBy: row.closed_by ?? null,
    closedByName: row.closed_by_name ?? null,
    salesCash: Number(row.sales_cash) || 0,
    salesTransfer: Number(row.sales_transfer) || 0,
    salesNequi: Number(row.sales_nequi) || 0,
    salesBancolombia: Number(row.sales_bancolombia) || 0,
    salesCard: Number(row.sales_card) || 0,
    salesOther: Number(row.sales_other) || 0,
    salesCredit: Number(row.sales_credit) || 0,
    creditAbonosCash: Number(row.credit_abonos_cash) || 0,
    creditAbonosOther: Number(row.credit_abonos_other) || 0,
    egresosCash: Number(row.egresos_cash) || 0,
    egresosOther: Number(row.egresos_other) || 0,
    salesCount: Number(row.sales_count) || 0,
    egresosCount: Number(row.egresos_count) || 0,
    totalIngresos: Number(row.total_ingresos) || 0,
    totalEgresos: Number(row.total_egresos) || 0,
    expectedCash: Number(row.expected_cash) || 0,
    countedCash: row.counted_cash != null ? Number(row.counted_cash) : null,
    difference: row.difference != null ? Number(row.difference) : null,
    notes: row.notes ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

function emptySummary(openingCash = 0): CashSessionLiveSummary {
  return {
    salesCash: 0,
    salesTransfer: 0,
    salesNequi: 0,
    salesBancolombia: 0,
    salesCard: 0,
    salesOther: 0,
    salesCredit: 0,
    creditAbonosCash: 0,
    creditAbonosOther: 0,
    egresosCash: 0,
    egresosOther: 0,
    salesCount: 0,
    egresosCount: 0,
    totalIngresos: 0,
    totalEgresos: 0,
    // El fondo no entra al esperado del cierre: solo el neto del turno.
    expectedCash: 0,
    dayNetCash: 0,
    usedFromOpening: 0,
    egresosCuentaCount: 0,
    egresosCuentaAmount: 0,
  }
}

function applyExpectedCash(
  summary: CashSessionLiveSummary,
  openingCash: number
): CashSessionLiveSummary {
  const dayNet = summary.salesCash + summary.creditAbonosCash - summary.egresosCash
  summary.dayNetCash = dayNet
  const deficit = Math.max(0, -dayNet)
  summary.usedFromOpening = Math.min(openingCash, deficit)
  // El fondo/base no cuenta en el cierre: esperado = neto del turno (ventas/abonos − egresos).
  // Así el conteo cuadra con lo del día y no aparece un “faltante” igual al fondo.
  summary.expectedCash = Math.max(0, dayNet)
  return summary
}

function applySalesStoreFilter<T extends { or: Function; eq: Function }>(query: T, storeId: string): T {
  if (storeId === MAIN_STORE_ID) {
    return query.or(`store_id.is.null,store_id.eq.${MAIN_STORE_ID}`) as T
  }
  return query.eq('store_id', storeId) as T
}

export class CashSessionsService {
  /**
   * `null` solo cuando la consulta respondió y no hay caja abierta.
   * Si no se pudo consultar, reintenta y luego lanza CashSessionLookupError.
   */
  static async getOpenSession(storeId?: string | null): Promise<CashSession | null> {
    const sid = storeId || getCashRegisterStoreId()

    for (let attempt = 1; attempt <= OPEN_SESSION_ATTEMPTS; attempt++) {
      const controller = new AbortController()
      const timer = setTimeout(() => controller.abort(), OPEN_SESSION_TIMEOUT_MS)
      try {
        const { data, error } = await supabaseAdmin
          .from('cash_sessions')
          .select('*')
          .eq('store_id', sid)
          .eq('status', 'open')
          .abortSignal(controller.signal)
          .maybeSingle()

        if (!error) return data ? mapRow(data) : null
        console.error(`Error getOpenSession (intento ${attempt}):`, error)
      } finally {
        clearTimeout(timer)
      }
      if (attempt < OPEN_SESSION_ATTEMPTS) {
        await new Promise((resolve) => setTimeout(resolve, OPEN_SESSION_RETRY_MS * attempt))
      }
    }

    throw new CashSessionLookupError()
  }

  static async hasOpenSession(storeId?: string | null): Promise<boolean> {
    const open = await this.getOpenSession(storeId)
    return Boolean(open)
  }

  /** Turnos abiertos con semáforo (verde / naranja / rojo), opcionalmente filtrados por tienda. */
  static async listOpenSessionStatuses(
    storeId?: string | null
  ): Promise<CashOpenSessionStatus[]> {
    const { data, error } = await supabaseAdmin
      .from('cash_sessions')
      .select('id, store_id, opened_at, opened_by_name')
      .eq('status', 'open')
      .order('opened_at', { ascending: true })

    if (error) {
      console.error('listOpenSessionStatuses:', error)
      return []
    }

    const scopedId = storeId || MAIN_STORE_ID
    const openRows = (data || []).filter((row) => {
      const rowStoreId = String(row.store_id || MAIN_STORE_ID)
      if (!storeId) return true

      return (
        rowStoreId === scopedId ||
        (scopedId === MAIN_STORE_ID && (row.store_id == null || rowStoreId === MAIN_STORE_ID))
      )
    })

    const storeIds = [...new Set(openRows.map((row) => String(row.store_id || MAIN_STORE_ID)))]
    const storeNameById = new Map<string, string>()

    if (storeIds.length > 0) {
      const { data: stores, error: storesError } = await supabaseAdmin
        .from('stores')
        .select('id, name, city')
        .in('id', storeIds)

      if (storesError) {
        console.error('listOpenSessionStatuses stores:', storesError)
      } else {
        for (const store of stores || []) {
          const id = String(store.id)
          storeNameById.set(
            id,
            store.city ? `${store.name} — ${store.city}` : String(store.name)
          )
        }
      }
    }

    const statusRank: Record<CashSessionSemaphore, number> = { red: 0, orange: 1, green: 2 }

    return openRows
      .map((row) => {
        const rowStoreId = String(row.store_id || MAIN_STORE_ID)
        const openedAt = String(row.opened_at)
        return {
          sessionId: String(row.id),
          storeId: rowStoreId,
          storeName:
            storeNameById.get(rowStoreId) ||
            (rowStoreId === MAIN_STORE_ID ? 'Tienda principal' : 'Sede'),
          openedAt,
          openedByName: String(row.opened_by_name || ''),
          status: getCashSessionSemaphore(openedAt),
        }
      })
      .sort((a, b) => statusRank[a.status] - statusRank[b.status])
  }

  /** @deprecated Use listOpenSessionStatuses and filter status === 'red' */
  static async listStaleOpenSessions(
    storeId?: string | null
  ): Promise<CashOpenSessionStatus[]> {
    const sessions = await this.listOpenSessionStatuses(storeId)
    return sessions.filter((session) => session.status === 'red')
  }

  /**
   * Facturas del turno que impiden cerrar: borradores o ventas completadas sin ítems.
   */
  static async findCloseBlockers(
    session: Pick<CashSession, 'storeId' | 'openedAt' | 'closedAt'>
  ): Promise<CashCloseBlocker[]> {
    const from = session.openedAt
    const to = session.closedAt || new Date().toISOString()
    const storeId = session.storeId

    let salesQuery = supabaseAdmin
      .from('sales')
      .select('id, invoice_number, client_name, total, status, sale_items(id)')
      .gte('created_at', from)
      .lte('created_at', to)
      .neq('status', 'cancelled')

    salesQuery = applySalesStoreFilter(salesQuery, storeId)
    const { data, error } = await salesQuery
    if (error) {
      console.error('findCloseBlockers:', error)
      throw new Error('No se pudo validar las facturas del turno')
    }

    const blockers: CashCloseBlocker[] = []
    for (const s of data || []) {
      const invoiceNumber = String(s.invoice_number || 'S/N')
      const clientName = String(s.client_name || 'Cliente')
      const total = Number(s.total) || 0
      const status = String(s.status || '')
      const itemCount = Array.isArray(s.sale_items) ? s.sale_items.length : 0

      if (status === 'draft') {
        blockers.push({
          kind: 'draft',
          id: s.id,
          invoiceNumber,
          clientName,
          total,
          status,
        })
        continue
      }

      if (status === 'completed' && itemCount === 0) {
        blockers.push({
          kind: 'empty_items',
          id: s.id,
          invoiceNumber,
          clientName,
          total,
          status,
        })
      }
    }

    return blockers
  }

  static async getSessionById(id: string): Promise<CashSession | null> {
    const { data, error } = await supabaseAdmin
      .from('cash_sessions')
      .select('*')
      .eq('id', id)
      .maybeSingle()

    if (error) {
      console.error('Error getSessionById:', error)
      return null
    }
    return data ? mapRow(data) : null
  }

  static async getSessions(options?: {
    storeId?: string | null
    limit?: number
  }): Promise<CashSession[]> {
    const sid = options?.storeId || getCashRegisterStoreId()
    let query = supabaseAdmin
      .from('cash_sessions')
      .select('*')
      .eq('store_id', sid)
      .order('opened_at', { ascending: false })
      .limit(options?.limit ?? 30)

    const { data, error } = await query
    if (error) {
      console.error('Error getSessions:', error)
      return []
    }
    return (data || []).map(mapRow)
  }

  static async openSession(input: {
    openingCash: number
    notes?: string
    storeId?: string
    userId?: string
    userName?: string
  }): Promise<{ success: boolean; session?: CashSession; error?: string }> {
    const user = getCurrentUser()
    const sid = input.storeId || getCashRegisterStoreId()
    const openingCash = Math.max(0, Math.round(Number(input.openingCash) || 0))

    let existing: CashSession | null
    try {
      existing = await this.getOpenSession(sid)
    } catch (error) {
      if (!isCashSessionLookupError(error)) throw error
      return { success: false, error: error.message }
    }
    if (existing) {
      return { success: false, error: 'Ya hay una caja abierta en esta tienda. Ciérrala antes de abrir otra.' }
    }

    const { data, error } = await supabaseAdmin
      .from('cash_sessions')
      .insert({
        store_id: sid,
        status: 'open',
        opening_cash: openingCash,
        opened_at: new Date().toISOString(),
        opened_by: input.userId || user?.id || null,
        opened_by_name: input.userName || user?.name || 'Usuario',
        notes: input.notes?.trim() || null,
      })
      .select('*')
      .single()

    if (error || !data) {
      console.error('Error openSession:', error)
      return { success: false, error: error?.message || 'No se pudo abrir la caja' }
    }

    return { success: true, session: mapRow(data) }
  }

  /** Ventas completadas hoy antes de la hora de apertura (no entran al resumen del turno). */
  static async getTodaySalesBeforeSessionOpen(
    session: Pick<CashSession, 'storeId' | 'openedAt' | 'status'>
  ): Promise<TodaySalesBeforeOpen> {
    const dayStart = getBogotaDayStartISO(session.openedAt)
    const empty: TodaySalesBeforeOpen = {
      salesCount: 0,
      salesTotal: 0,
      invoiceNumbers: [],
      dayStart,
      canInclude: false,
    }

    if (session.status !== 'open') return empty
    if (getBogotaDateKey(session.openedAt) !== getBogotaDateKey()) return empty
    if (new Date(session.openedAt).getTime() <= new Date(dayStart).getTime()) return empty

    let salesQuery = supabaseAdmin
      .from('sales')
      .select('id, invoice_number, total, payment_method, status, created_at')
      .gte('created_at', dayStart)
      .lt('created_at', session.openedAt)
      .neq('status', 'cancelled')
      .neq('status', 'draft')
      .order('created_at', { ascending: true })

    salesQuery = applySalesStoreFilter(salesQuery, session.storeId)
    const { data, error } = await salesQuery
    if (error) {
      console.error('getTodaySalesBeforeSessionOpen:', error)
      throw new Error('No se pudieron consultar las ventas del día')
    }

    const rows = data || []
    const invoiceNumbers: string[] = []
    let salesTotal = 0
    let salesCount = 0

    for (const sale of rows) {
      if (String(sale.payment_method || '') === 'credit') continue
      salesCount += 1
      salesTotal += Number(sale.total) || 0
      invoiceNumbers.push(String(sale.invoice_number || 'S/N'))
    }

    return {
      salesCount,
      salesTotal,
      invoiceNumbers,
      dayStart,
      canInclude: salesCount > 0,
    }
  }

  /**
   * Retrocede opened_at al inicio del día (Colombia) para que ventas/abonos/egresos
   * de hoy queden dentro del cierre del turno abierto.
   */
  static async includeTodaySalesInOpenSession(input: {
    storeId?: string
    sessionId?: string
  }): Promise<{
    success: boolean
    session?: CashSession
    previousOpenedAt?: string
    newOpenedAt?: string
    salesIncluded?: number
    error?: string
  }> {
    const sid = input.storeId || getCashRegisterStoreId()
    const session =
      input.sessionId != null
        ? await this.getSessionById(input.sessionId)
        : await this.getOpenSession(sid)

    if (!session || session.status !== 'open') {
      return { success: false, error: 'No hay una caja abierta en esta tienda.' }
    }
    if (session.storeId !== sid) {
      return { success: false, error: 'La sesión no corresponde a esta tienda.' }
    }

    const pending = await this.getTodaySalesBeforeSessionOpen(session)
    if (!pending.canInclude) {
      return {
        success: false,
        error: 'No hay ventas de hoy anteriores a la apertura que incluir en este turno.',
      }
    }

    const noteLine = `[${new Date().toISOString()}] Apertura ajustada al inicio del día para incluir ${pending.salesCount} venta(s) facturadas antes de abrir caja.`
    const notes = session.notes?.trim()
      ? `${session.notes.trim()}\n${noteLine}`
      : noteLine

    const { data, error } = await supabaseAdmin
      .from('cash_sessions')
      .update({
        opened_at: pending.dayStart,
        notes,
        updated_at: new Date().toISOString(),
      })
      .eq('id', session.id)
      .eq('status', 'open')
      .select('*')
      .single()

    if (error || !data) {
      console.error('includeTodaySalesInOpenSession:', error)
      return { success: false, error: error?.message || 'No se pudo ajustar la apertura de caja' }
    }

    return {
      success: true,
      session: mapRow(data),
      previousOpenedAt: session.openedAt,
      newOpenedAt: pending.dayStart,
      salesIncluded: pending.salesCount,
    }
  }

  /** Calcula ingresos/egresos de la ventana de la sesión (hasta ahora o closedAt). */
  static async computeLiveSummary(
    session: Pick<CashSession, 'storeId' | 'openedAt' | 'openingCash' | 'closedAt'>
  ): Promise<CashSessionLiveSummary> {
    const from = session.openedAt
    const to = session.closedAt || new Date().toISOString()
    const storeId = session.storeId
    const summary = emptySummary(session.openingCash)

    try {
      // Ventas completadas en la ventana
      let salesQuery = supabaseAdmin
        .from('sales')
        .select('id, total, payment_method, status, created_at, store_id')
        .gte('created_at', from)
        .lte('created_at', to)
        .neq('status', 'cancelled')
        .neq('status', 'draft')

      salesQuery = applySalesStoreFilter(salesQuery, storeId)
      const { data: sales, error: salesError } = await salesQuery
      if (salesError) {
        console.error('cash summary sales:', salesError)
      }

      const saleRows = sales || []
      const mixedIds = saleRows.filter((s) => s.payment_method === 'mixed').map((s) => s.id)

      const mixedCashBySale = new Map<string, number>()
      const mixedOtherBySale = new Map<string, Record<string, number>>()

      if (mixedIds.length > 0) {
        const { data: payments } = await supabaseAdmin
          .from('sale_payments')
          .select('sale_id, payment_type, amount')
          .in('sale_id', mixedIds)

        for (const p of payments || []) {
          const amt = Number(p.amount) || 0
          const type = String(p.payment_type || '')
          if (type === 'cash') {
            mixedCashBySale.set(p.sale_id, (mixedCashBySale.get(p.sale_id) || 0) + amt)
          } else {
            const bag = mixedOtherBySale.get(p.sale_id) || {}
            bag[type] = (bag[type] || 0) + amt
            mixedOtherBySale.set(p.sale_id, bag)
          }
        }
      }

      for (const sale of saleRows) {
        const total = Number(sale.total) || 0
        const method = String(sale.payment_method || '')

        // Crédito: no entra dinero; se registra aparte (no suma a ventas cobradas ni a ingresos)
        if (method === 'credit') {
          summary.salesCredit += total
          continue
        }

        summary.salesCount += 1

        if (method === 'cash') {
          summary.salesCash += total
        } else if (method === 'nequi') {
          summary.salesNequi += total
        } else if (method === 'bancolombia') {
          summary.salesBancolombia += total
        } else if (method === 'transfer') {
          summary.salesTransfer += total
        } else if (method === 'card') {
          summary.salesCard += total
        } else if (method === 'mixed') {
          summary.salesCash += mixedCashBySale.get(sale.id) || 0
          const bag = mixedOtherBySale.get(sale.id) || {}
          for (const [type, amt] of Object.entries(bag)) {
            if (type === 'nequi') summary.salesNequi += amt
            else if (type === 'bancolombia') summary.salesBancolombia += amt
            else if (type === 'transfer') summary.salesTransfer += amt
            else if (type === 'card') summary.salesCard += amt
            else summary.salesOther += amt
          }
        } else if (method === 'warranty') {
          summary.salesOther += total
        } else {
          summary.salesOther += total
        }
      }

      // Abonos a créditos: entran al turno en que se registran (created_at) aunque luego se anulen,
      // y se descuentan del turno en que se anulan (cancelled_at). Así un cierre ya hecho no cambia.
      // Nota: payment_records NO tiene cash_amount/transfer_amount; en mixto se crean 2 filas.
      let abonosQuery = supabaseAdmin
        .from('payment_records')
        .select('amount, payment_method, status, created_at, store_id')
        .gte('created_at', from)
        .lte('created_at', to)

      abonosQuery = applySalesStoreFilter(abonosQuery, storeId)
      const { data: abonos, error: abonosError } = await abonosQuery
      if (abonosError) {
        console.error('cash summary abonos:', abonosError)
      }

      let abonosAnuladosQuery = supabaseAdmin
        .from('payment_records')
        .select('amount, payment_method, status, cancelled_at, store_id')
        .eq('status', 'cancelled')
        .gte('cancelled_at', from)
        .lte('cancelled_at', to)

      abonosAnuladosQuery = applySalesStoreFilter(abonosAnuladosQuery, storeId)
      const { data: abonosAnulados, error: abonosAnuladosError } = await abonosAnuladosQuery
      if (abonosAnuladosError) {
        console.error('cash summary abonos anulados:', abonosAnuladosError)
      }

      const addAbono = (method: string, amount: number) => {
        if (method === 'cash' || method === 'efectivo') {
          summary.creditAbonosCash += amount
        } else {
          summary.creditAbonosOther += amount
        }
      }
      for (const a of abonos || []) {
        addAbono(String(a.payment_method || ''), Number(a.amount) || 0)
      }
      for (const a of abonosAnulados || []) {
        addAbono(String(a.payment_method || ''), -(Number(a.amount) || 0))
      }

      // Solo egresos de caja del turno (los de cuenta/mensuales no afectan cierre)
      let egresosQuery = supabaseAdmin
        .from('egresos')
        .select('amount, payment_method, status, created_at, expense_date, store_id, expense_kind')
        .eq('status', 'active')
        .eq('expense_kind', 'caja')
        .gte('created_at', from)
        .lte('created_at', to)

      egresosQuery = applySalesStoreFilter(egresosQuery, storeId)
      const { data: egresos } = await egresosQuery

      for (const e of egresos || []) {
        const amount = Number(e.amount) || 0
        summary.egresosCount += 1
        if (String(e.payment_method) === 'cash') {
          summary.egresosCash += amount
        } else {
          summary.egresosOther += amount
        }
      }

      let cuentaQuery = supabaseAdmin
        .from('egresos')
        .select('amount, store_id, status, created_at, expense_kind')
        .eq('status', 'active')
        .eq('expense_kind', 'cuenta')
        .gte('created_at', from)
        .lte('created_at', to)
      cuentaQuery = applySalesStoreFilter(cuentaQuery, storeId)
      const { data: cuentaEgresos } = await cuentaQuery
      for (const e of cuentaEgresos || []) {
        summary.egresosCuentaCount += 1
        summary.egresosCuentaAmount += Number(e.amount) || 0
      }

      // Solo dinero que realmente entró (ventas cobradas + abonos). El crédito facturado va aparte.
      summary.totalIngresos =
        summary.salesCash +
        summary.salesNequi +
        summary.salesBancolombia +
        summary.salesTransfer +
        summary.salesCard +
        summary.salesOther +
        summary.creditAbonosCash +
        summary.creditAbonosOther

      summary.totalEgresos = summary.egresosCash + summary.egresosOther

      applyExpectedCash(summary, session.openingCash)

      return summary
    } catch (error) {
      console.error('Error computeLiveSummary:', error)
      return summary
    }
  }

  static async closeSession(input: {
    sessionId: string
    countedCash?: number
    notes?: string
    userId?: string
    userName?: string
    /** El contado debe enviarse explícitamente (conteo ciego); no aceptar “olvidé el campo”. */
    countedProvided?: boolean
    /** Cierra con el efectivo esperado del sistema, sin conteo físico. */
    useExpectedCash?: boolean
  }): Promise<{ success: boolean; session?: CashSession; error?: string; blockers?: CashCloseBlocker[] }> {
    const user = getCurrentUser()
    const { data: row, error: fetchError } = await supabaseAdmin
      .from('cash_sessions')
      .select('*')
      .eq('id', input.sessionId)
      .single()

    if (fetchError || !row) {
      return { success: false, error: 'Sesión de caja no encontrada' }
    }
    if (row.status !== 'open') {
      return { success: false, error: 'Esta caja ya está cerrada' }
    }

    if (!input.useExpectedCash && input.countedProvided === false) {
      return {
        success: false,
        error: 'Debes contar el efectivo físico e ingresar el monto antes de cerrar.',
      }
    }

    const session = mapRow(row)

    try {
      const blockers = await this.findCloseBlockers(session)
      if (blockers.length > 0) {
        return {
          success: false,
          error: formatCashCloseBlockersMessage(blockers),
          blockers,
        }
      }
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : 'No se pudo validar las facturas del turno',
      }
    }

    const closedAt = new Date().toISOString()
    const live = await this.computeLiveSummary({ ...session, closedAt })
    const countedCash = input.useExpectedCash
      ? live.expectedCash
      : Math.max(0, Math.round(Number(input.countedCash) || 0))
    const difference = countedCash - live.expectedCash
    const notes =
      input.notes?.trim() ||
      (input.useExpectedCash ? 'Cierre desde caja del día (sin conteo físico).' : '')

    if (difference !== 0 && notes.length < 15) {
      return {
        success: false,
        error:
          'Hay diferencia entre lo contado y lo esperado. Escribe una nota de al menos 15 caracteres explicando el sobrante o faltante.',
      }
    }

    const { data, error } = await supabaseAdmin
      .from('cash_sessions')
      .update({
        status: 'closed',
        closed_at: closedAt,
        closed_by: input.userId || user?.id || null,
        closed_by_name: input.userName || user?.name || 'Usuario',
        sales_cash: live.salesCash,
        sales_transfer: live.salesTransfer,
        sales_nequi: live.salesNequi,
        sales_bancolombia: live.salesBancolombia,
        sales_card: live.salesCard,
        sales_other: live.salesOther,
        sales_credit: live.salesCredit,
        credit_abonos_cash: live.creditAbonosCash,
        credit_abonos_other: live.creditAbonosOther,
        egresos_cash: live.egresosCash,
        egresos_other: live.egresosOther,
        sales_count: live.salesCount,
        egresos_count: live.egresosCount,
        total_ingresos: live.totalIngresos,
        total_egresos: live.totalEgresos,
        expected_cash: live.expectedCash,
        counted_cash: countedCash,
        difference,
        notes: notes || session.notes || null,
        updated_at: closedAt,
      })
      .eq('id', input.sessionId)
      .eq('status', 'open')
      .select('*')
      .single()

    if (error || !data) {
      console.error('Error closeSession:', error)
      return { success: false, error: error?.message || 'No se pudo cerrar la caja' }
    }

    return { success: true, session: mapRow(data) }
  }

  /** Armar informe detallado (ventas + egresos) de una sesión cerrada o abierta. */
  static async buildCloseReportMessage(
    session: CashSession
  ): Promise<{ message: string; report: CashCloseReportInput }> {
    const from = session.openedAt
    const to = session.closedAt || new Date().toISOString()
    const storeId = session.storeId

    const { data: storeRow } = await supabaseAdmin
      .from('stores')
      .select('name')
      .eq('id', storeId)
      .maybeSingle()

    let salesQuery = supabaseAdmin
      .from('sales')
      .select(
        'id, invoice_number, client_name, payment_method, total, created_at, seller_name, store_id, status, sale_items(product_name, quantity, total)'
      )
      .gte('created_at', from)
      .lte('created_at', to)
      .neq('status', 'cancelled')
      .neq('status', 'draft')
      .order('created_at', { ascending: true })

    salesQuery = applySalesStoreFilter(salesQuery, storeId)
    const { data: salesRows } = await salesQuery

    const sales: CashCloseSaleLine[] = (salesRows || [])
      .filter((s: any) => String(s.payment_method || '') !== 'credit')
      .map((s: any) => ({
      invoiceNumber: s.invoice_number || 'S/N',
      clientName: s.client_name || 'Cliente',
      paymentMethod: s.payment_method || '',
      total: Number(s.total) || 0,
      createdAt: s.created_at,
      sellerName: s.seller_name ?? null,
      items: (s.sale_items || []).map((item: any) => ({
        productName: item.product_name || 'Producto',
        quantity: Number(item.quantity) || 0,
        total: Number(item.total) || 0,
      })),
    }))

    let egresosQuery = supabaseAdmin
      .from('egresos')
      .select(
        'concept, concept_other, description, payment_method, amount, expense_date, created_at, store_id, status, expense_kind'
      )
      .eq('status', 'active')
      .eq('expense_kind', 'caja')
      .gte('created_at', from)
      .lte('created_at', to)
      .order('created_at', { ascending: true })

    egresosQuery = applySalesStoreFilter(egresosQuery, storeId)
    const { data: egresosRows } = await egresosQuery

    const egresos: CashCloseEgresoLine[] = (egresosRows || []).map((e: any) => ({
      concept: getEgresoConceptLabel(e.concept, e.concept_other),
      description: e.description ?? null,
      paymentMethod: e.payment_method || 'cash',
      amount: Number(e.amount) || 0,
      expenseDate: e.expense_date ?? null,
      createdAt: e.created_at,
    }))

    const diffView = getCashSessionDifferenceView(session)

    const report: CashCloseReportInput = {
      storeName: storeRow?.name || 'Tienda',
      openedAt: session.openedAt,
      closedAt: to,
      openedByName: session.openedByName,
      closedByName: session.closedByName || '',
      openingCash: session.openingCash,
      countedCash: session.countedCash ?? session.expectedCash,
      expectedCash: session.expectedCash,
      difference: diffView.amount,
      differenceKind: diffView.kind,
      totalIngresos: session.totalIngresos,
      totalEgresos: session.totalEgresos,
      salesCash: session.salesCash,
      salesNequi: session.salesNequi,
      salesBancolombia: session.salesBancolombia,
      salesTransfer: session.salesTransfer,
      salesCard: session.salesCard,
      salesCredit: session.salesCredit,
      salesOther: session.salesOther,
      creditAbonosCash: session.creditAbonosCash,
      creditAbonosOther: session.creditAbonosOther,
      egresosCash: session.egresosCash,
      egresosOther: session.egresosOther,
      salesCount: session.salesCount,
      egresosCount: session.egresosCount,
      notes: session.notes,
      sales,
      egresos,
    }

    return {
      message: buildCashCloseWhatsAppMessage(report),
      report,
    }
  }
}
