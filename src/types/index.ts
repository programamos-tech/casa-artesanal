export interface User {
  id: string
  name: string
  email: string
  password: string
  role: 'superadmin' | 'admin' | 'vendedor' | 'cajero' | 'inventario' | 'contador' | 'supervisor_tienda'
  permissions: Permission[]
  isActive: boolean
  storeId?: string // ID de la tienda a la que pertenece el usuario
  lastLogin?: string
  createdAt: string
  updatedAt: string
}

export interface Permission {
  module: string
  actions: string[]
}

export interface Role {
  id: string
  name: string
  description: string
  permissions: Permission[]
  isSystem: boolean
  createdAt: string
  updatedAt: string
}

export interface Product {
  id: string
  name: string
  reference: string
  description: string
  /** Precio de venta a cliente final (minorista / consumidor final) */
  retailPrice: number
  /** Precio de venta a cliente mayorista */
  wholesalePrice: number
  /** Alias de retailPrice para compatibilidad con catálogo y código legado */
  price: number
  /** Precio de adquisición */
  cost: number
  stock: {
    warehouse: number
    store: number
    total: number
  }
  categoryId: string
  /** Nombre de categoría desde la BD (join); evita depender solo del contexto de categorías */
  categoryName?: string
  brand: string
  status: 'active' | 'inactive' | 'discontinued' | 'out_of_stock'
  /** URL pública (Storage) para catálogo / ficha del producto */
  imageUrl?: string | null
  createdAt: string
  updatedAt: string
}

// StockTransfer antiguo (mantener para compatibilidad)
export interface StockTransfer {
  id: string
  productId: string
  productName: string
  fromLocation: 'warehouse' | 'store'
  toLocation: 'warehouse' | 'store'
  quantity: number
  reason: string
  userId: string
  userName: string
  createdAt: string
}

// Item individual de una transferencia
export type TransferLineApprovalStatus = 'pending' | 'approved' | 'rejected'

export type StoreStockTransferStatus =
  | 'requested'
  | 'pending'
  | 'in_transit'
  | 'received'
  | 'partially_received'
  | 'cancelled'
  | 'rejected'

export interface TransferItem {
  id: string
  transferId: string
  productId: string
  productName: string
  productReference?: string
  quantity: number // Cantidad esperada/enviada
  quantityReceived?: number // Cantidad recibida (solo para recepciones)
  fromLocation?: 'warehouse' | 'store' // Ubicación de origen (bodega o local)
  unitPrice?: number // Precio unitario de transferencia (se convierte en cost para la microtienda)
  notes?: string // Nota específica del item (para recepciones)
  /** Decisión de la tienda origen sobre esta referencia */
  approvalStatus?: TransferLineApprovalStatus
  approvedBy?: string
  approvedByName?: string
  approvedAt?: string
  approvalNotes?: string
  createdAt: string
  updatedAt: string
}

// Transferencia entre tiendas (puede tener múltiples productos)
export interface StoreStockTransfer {
  id: string
  transferNumber?: string // Número único de transferencia (ej: TRF-20260110-0001)
  fromStoreId: string
  fromStoreName?: string
  toStoreId: string
  toStoreName?: string
  status: StoreStockTransferStatus
  description?: string // Descripción general de la transferencia
  notes?: string
  createdBy?: string
  createdByName?: string
  receivedBy?: string
  receivedByName?: string
  receivedAt?: string
  /** Factura generada al aprobar/enviar el traslado (si aplica) */
  saleId?: string
  createdAt: string
  updatedAt: string
  // Items de la transferencia (múltiples productos)
  items?: TransferItem[]
  // Campos legacy para compatibilidad (deprecated)
  productId?: string
  productName?: string
  quantity?: number
}

export interface StockAdjustment {
  id: string
  productId: string
  productName: string
  location: 'warehouse' | 'store'
  type: 'add' | 'remove'
  quantity: number
  reason: string
  userId: string
  userName: string
  createdAt: string
}

export interface Category {
  id: string
  name: string
  description: string
  status: 'active' | 'inactive'
  storeId?: string // ID de la tienda a la que pertenece la categoría (opcional)
  createdAt: string
  updatedAt: string
}

export interface Client {
  id: string
  name: string
  email: string
  phone: string
  document: string
  address: string
  city: string
  state: string
  type: 'minorista' | 'mayorista' | 'consumidor_final'
  creditLimit: number
  currentDebt: number
  status: 'active' | 'inactive'
  nit?: string
  storeId?: string // ID de la tienda a la que pertenece el cliente
  createdAt: string
}

export interface CompanyConfig {
  id: string
  name: string
  nit: string
  address: string
  phone: string
  email: string
  logo?: string
  dianResolution?: string
  numberingRange?: string
  createdAt: string
  updatedAt: string
}

export interface SalePayment {
  id: string
  saleId: string
  paymentType: 'cash' | 'transfer' | 'nequi' | 'bancolombia' | 'credit' | 'warranty' | 'card'
  amount: number
  reference?: string
  notes?: string
  createdAt: string
  updatedAt: string
}

export interface Warranty {
  id: string
  originalSaleId: string | null
  clientId: string | null
  clientName: string
  productReceivedId: string
  productReceivedName: string
  productReceivedSerial?: string
  productDeliveredId?: string
  productDeliveredName?: string
  reason: string
  status: 'pending' | 'in_progress' | 'completed' | 'rejected' | 'discarded'
  notes?: string
  storeId?: string // ID de la tienda a la que pertenece la garantía
  createdAt: string
  updatedAt: string
  completedAt?: string
  createdBy?: string
  quantityReceived?: number
  quantityDelivered?: number
  /** Total de la factura al registrar la garantía. */
  saleTotalSnapshot?: number
  // Relaciones
  originalSale?: Sale
  client?: Client
  productReceived?: Product
  productDelivered?: Product
  warrantyProducts?: WarrantyProduct[]
  statusHistory?: WarrantyStatusHistory[]
}

export interface WarrantyProduct {
  id: string
  warrantyId: string
  productId: string
  productName?: string
  serialNumber?: string
  role?: 'received' | 'delivered'
  quantity?: number
  unitPrice?: number
  lineTotal?: number
  saleItemId?: string
  condition: 'defective' | 'repaired' | 'discarded'
  notes?: string
  createdAt: string
  updatedAt: string
  // Relaciones
  product?: Product
}

export interface WarrantyStatusHistory {
  id: string
  warrantyId: string
  previousStatus?: string
  newStatus: string
  notes?: string
  changedBy?: string
  changedAt: string
  // Relaciones
  changedByUser?: User
}

export interface Sale {
  id: string
  /** Puede ser null/vacío en borradores incompletos. */
  clientId: string
  clientName: string
  total: number
  subtotal: number
  tax: number
  /** Cobro por domicilio/transporte (no incluido en subtotal de productos). */
  transportPrice?: number
  discount: number
  discountType?: 'percentage' | 'amount'
  status: 'pending' | 'completed' | 'cancelled' | 'draft'
  /** pending = borrador sin método de pago asignado aún */
  paymentMethod: 'cash' | 'credit' | 'transfer' | 'nequi' | 'bancolombia' | 'warranty' | 'mixed' | 'card' | 'pending'
  payments?: SalePayment[] // Para pagos mixtos
  invoiceNumber?: string
  sellerId?: string
  sellerName?: string
  sellerEmail?: string
  storeId?: string // ID de la tienda donde se realizó la venta
  /** Notas u observaciones de la factura */
  notes?: string | null
  createdAt: string
  items: SaleItem[]
  creditStatus?: 'pending' | 'partial' | 'completed' | 'overdue' | 'cancelled' // Estado del crédito asociado (solo para ventas a crédito)
  cancellationReason?: string // Motivo de cancelación si la venta fue anulada
  /** Crédito para la lista de ventas. null = no tiene; undefined = no consultado. */
  listCredit?: { id: string; clientName: string } | null
  /** Traslado para la lista de ventas. null = no tiene; undefined = no consultado. */
  listTransfer?: { id: string; transferNumber?: string } | null
}

export interface SaleItem {
  id: string
  productId: string
  productName: string
  productReferenceCode?: string
  quantity: number
  unitPrice: number
  discount?: number
  discountType?: 'percentage' | 'amount'
  tax?: number
  total: number
  addedAt?: number
}

export interface Credit {
  id: string
  saleId: string
  clientId: string
  clientName: string
  invoiceNumber: string
  totalAmount: number
  paidAmount: number
  pendingAmount: number
  lastPaymentAmount?: number
  lastPaymentDate?: string
  lastPaymentUser?: string
  status: 'pending' | 'partial' | 'completed' | 'overdue' | 'cancelled'
  dueDate?: string
  createdBy?: string
  createdByName?: string
  storeId?: string // ID de la tienda a la que pertenece el crédito
  createdAt: string
  updatedAt: string
  credits?: Credit[] // Para créditos agrupados, contiene los créditos individuales
}

export interface Supplier {
  id: string
  name: string
  contact?: string
  phone?: string
  email?: string
  document?: string
  storeId: string
  isActive: boolean
  createdAt: string
  updatedAt: string
}

export type SupplierInvoiceStatus = 'pending' | 'partial' | 'paid' | 'cancelled'

export interface SupplierInvoice {
  id: string
  supplierId: string
  supplierName?: string
  storeId: string
  invoiceNumber: string
  issueDate: string
  dueDate?: string
  totalAmount: number
  paidAmount: number
  status: SupplierInvoiceStatus
  /** Rutas guardadas en storage o URLs absolutas (hasta 5). */
  attachmentRefs?: string[]
  /** URLs públicas resueltas para mostrar comprobantes. */
  attachmentUrls?: string[]
  /** Primer comprobante (compatibilidad con vistas que solo usaban uno). */
  imageUrl?: string
  notes?: string
  /** Motivo de anulación (solo si status === cancelled) */
  cancellationReason?: string
  createdBy?: string
  createdAt: string
  updatedAt: string
}

export type SupplierPaymentSourceChannel =
  | 'cash'
  | 'transfer'
  | 'nequi'
  | 'bancolombia'
  | 'card'

/** Cobro de una venta disponible para destinar a un abono de proveedor. */
export interface SaleCollectionOption {
  saleId: string
  invoiceNumber: string
  clientName: string
  createdAt: string
  channel: SupplierPaymentSourceChannel
  collectedAmount: number
  usedAmount: number
  availableAmount: number
}

export interface SupplierPaymentRecord {
  id: string
  invoiceId: string
  amount: number
  paymentDate: string
  paymentMethod: 'cash' | 'transfer' | 'mixed'
  /** Solo cuando paymentMethod === 'mixed' */
  cashAmount?: number
  /** Solo cuando paymentMethod === 'mixed' */
  transferAmount?: number
  notes?: string
  /** Comprobante del abono (mismo bucket que facturas: ruta `payments/…` o URL). */
  imageUrl?: string
  /** Venta cuyo cobro financió este abono. */
  sourceSaleId?: string
  /** Canal del cobro de la venta (nequi, bancolombia, etc.). */
  sourceChannel?: SupplierPaymentSourceChannel
  sourceSaleInvoiceNumber?: string
  sourceSaleClientName?: string
  linkedEgresoId?: string
  userId: string
  userName: string
  storeId?: string
  status?: 'active' | 'cancelled'
  createdAt: string
  updatedAt?: string
}

export interface PaymentRecord {
  id: string
  creditId: string
  amount: number
  paymentDate: string
  paymentMethod: 'cash' | 'transfer' | 'nequi' | 'bancolombia' | 'mixed' | 'card'
  /** En abonos mixtos: canal del monto que no es efectivo */
  digitalTransferMethod?: 'nequi' | 'bancolombia'
  cashAmount?: number
  transferAmount?: number
  description?: string
  /** Comprobante del abono: ruta en bucket credit-payments (receipts/…) o URL pública. */
  imageUrl?: string
  userId: string
  userName: string
  storeId?: string // ID de la tienda a la que pertenece el registro de pago
  status?: 'active' | 'cancelled'
  cancelledAt?: string
  cancelledBy?: string
  cancelledByName?: string
  cancellationReason?: string
  createdAt: string
}

// Mantener Payment para compatibilidad
export interface Payment extends Credit {}

export type EgresoStatus = 'active' | 'cancelled'
export type EgresoKind = 'caja' | 'cuenta'

export interface Egreso {
  id: string
  storeId: string
  concept: string
  conceptOther?: string | null
  description?: string | null
  amount: number
  expenseDate: string
  paymentMethod: 'cash' | 'transfer' | 'nequi' | 'bancolombia' | 'card' | 'other'
  /** caja = turno; cuenta = mensual/alto desde Nequi/Bancolombia/etc. */
  expenseKind: EgresoKind
  /** Primer día del mes al que aplica (egresos de cuenta). */
  periodMonth?: string | null
  status: EgresoStatus
  createdBy?: string | null
  createdByName?: string
  cancelledBy?: string | null
  cancelledByName?: string | null
  cancelledAt?: string | null
  cancelReason?: string | null
  /** Comprobante de la transferencia (ruta o URL pública). */
  imageUrl?: string | null
  createdAt: string
  updatedAt: string
}

export type CashSessionStatus = 'open' | 'closed' | 'cancelled'

export interface CashSession {
  id: string
  storeId: string
  status: CashSessionStatus
  openingCash: number
  openedAt: string
  openedBy?: string | null
  openedByName: string
  closedAt?: string | null
  closedBy?: string | null
  closedByName?: string | null
  salesCash: number
  salesTransfer: number
  salesNequi: number
  salesBancolombia: number
  salesCard: number
  salesOther: number
  salesCredit: number
  creditAbonosCash: number
  creditAbonosOther: number
  egresosCash: number
  egresosOther: number
  salesCount: number
  egresosCount: number
  totalIngresos: number
  totalEgresos: number
  expectedCash: number
  countedCash?: number | null
  difference?: number | null
  notes?: string | null
  createdAt: string
  updatedAt: string
}

export interface CashSessionLiveSummary {
  salesCash: number
  salesTransfer: number
  salesNequi: number
  salesBancolombia: number
  salesCard: number
  salesOther: number
  salesCredit: number
  creditAbonosCash: number
  creditAbonosOther: number
  egresosCash: number
  egresosOther: number
  salesCount: number
  egresosCount: number
  totalIngresos: number
  totalEgresos: number
  expectedCash: number
  /** Ventas + abonos efectivo − egresos efectivo (puede ser negativo si salió más de lo que entró). */
  dayNetCash: number
  /** Cuánto del fondo inicial se usó porque los egresos en efectivo superaron lo que entró. */
  usedFromOpening: number
  /** Egresos de cuenta del turno: no salen de la gaveta ni entran al cierre. */
  egresosCuentaCount: number
  egresosCuentaAmount: number
}

// Store interface moved to store.ts for better module resolution
export type { Store } from './store'

export interface StoreStock {
  id: string
  storeId: string
  storeName?: string
  productId: string
  productName?: string
  quantity: number
  location?: string
  createdAt: string
  updatedAt: string
}

export interface DashboardStats {
  totalSales: number
  totalInvestment: number
  totalProfit: number
  profitMargin: number
  totalProducts: number
  totalClients: number
  pendingPayments: number
  lowStockProducts: number
}

