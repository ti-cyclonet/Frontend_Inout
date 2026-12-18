import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable } from 'rxjs';
import { environment } from '../../../environments/environment';
import { AppliedWithholding } from './withholdings.service';

export type InvoiceStatus = 'PENDIENTE' | 'PARCIAL' | 'PAGADA' | 'ANULADA';
export type InvoiceAging = 'VENCIDA' | 'VENCE_PRONTO' | 'AL_DIA';
export type InvoiceFilter = 'open' | 'paid' | 'void' | 'all';

export interface PurchaseInvoice {
  id: string;
  code: string;
  supplierId: string;
  supplierName: string | null;
  supplierInvoiceNumber: string;
  date: string;
  paymentTermDays: number;
  dueDate: string;
  subtotal: number;
  discount: number;
  tax: number;
  charges: number;
  total: number;
  /** Retenciones practicadas al proveedor. */
  withholdings?: AppliedWithholding[];
  withheldTotal?: number;
  /** A pagar al proveedor (total − retenciones). */
  netTotal?: number;
  /** Documento soporte (proveedor que no factura). */
  supportDocCode?: string | null;
  paid: number;
  balance: number;
  status: InvoiceStatus;
  aging: InvoiceAging | null;
  daysToDue: number | null;
  notes: string | null;
  createdByEmail: string | null;
  createdAt: string;
  voidedAt: string | null;
  voidedByEmail: string | null;
  voidReason: string | null;
}

export interface SupplierPayment {
  id: string;
  code: string;
  date: string;
  amount: number;
  method: string;
  methodName: string | null;
  reference: string | null;
  fromCash: boolean;
  notes: string | null;
  createdByEmail: string | null;
  createdAt: string;
}

export interface PurchaseInvoiceDetail extends PurchaseInvoice {
  supplier: { id: string; code: string; name: string; documentNumber: string | null; phone: string | null } | null;
  lines: { id: string; materialId: string; materialName: string; unit: string | null; quantity: number; unitPrice: number; subtotal: number; expirationDate: string | null; voided: boolean }[];
  payments: SupplierPayment[];
}

export interface PayablesSummary {
  today: string;
  total: number;
  overdue: number;
  dueSoon: number;
  invoices: number;
  bySupplier: { supplierId: string; name: string; balance: number; overdue: number; invoices: number; nextDue: string | null }[];
}

export interface CreatePurchaseInvoice {
  supplierId: string;
  /** Opcional si el proveedor no factura (va el documento soporte). */
  supplierInvoiceNumber?: string;
  /** Retenciones a practicar ([] = ninguna; sin enviar = las del proveedor). */
  withholdingConceptIds?: string[];
  date: string;
  paymentTermDays?: number;
  discount?: number;
  tax?: number;
  charges?: number;
  notes?: string;
  items: { materialId: string; quantity: number; unitPrice: number; expirationDate?: string }[];
}

export interface SupplierPaymentInput {
  amount: number;
  date?: string;
  paymentMethodId?: string;
  method?: string;
  reference?: string;
  fromCash?: boolean;
  notes?: string;
}

export const INVOICE_STATUS_LABELS: Record<InvoiceStatus, string> = {
  PENDIENTE: 'Pendiente', PARCIAL: 'Abonada', PAGADA: 'Pagada', ANULADA: 'Anulada',
};

/** Vencimiento: fecha + plazo (0 = de contado). Igual que en el backend. */
export function dueDateOf(date: string, termDays: number): string {
  const d = new Date(`${(date || '').slice(0, 10)}T00:00:00Z`);
  if (isNaN(d.getTime())) return '';
  d.setUTCDate(d.getUTCDate() + Math.max(0, Math.min(365, Math.round(Number(termDays) || 0))));
  return d.toISOString().slice(0, 10);
}

/** Facturas de compra y cuentas por pagar a proveedores. */
@Injectable({ providedIn: 'root' })
export class PayablesService {
  private readonly api = `${environment.apiUrl}/purchase-invoices`;

  constructor(private http: HttpClient) {}

  list(status: InvoiceFilter = 'open', supplierId?: string): Observable<PurchaseInvoice[]> {
    const q = [`status=${status}`, supplierId ? `supplierId=${supplierId}` : ''].filter(Boolean).join('&');
    return this.http.get<PurchaseInvoice[]>(`${this.api}?${q}`);
  }

  summary(): Observable<PayablesSummary> {
    return this.http.get<PayablesSummary>(`${this.api}/summary`);
  }

  detail(id: string): Observable<PurchaseInvoiceDetail> {
    return this.http.get<PurchaseInvoiceDetail>(`${this.api}/${id}`);
  }

  create(body: CreatePurchaseInvoice): Observable<PurchaseInvoice> {
    return this.http.post<PurchaseInvoice>(this.api, body);
  }

  pay(id: string, body: SupplierPaymentInput): Observable<{ payment: SupplierPayment; invoice: PurchaseInvoice }> {
    return this.http.post<{ payment: SupplierPayment; invoice: PurchaseInvoice }>(`${this.api}/${id}/payments`, body);
  }

  void(id: string, reason: string): Observable<PurchaseInvoice> {
    return this.http.post<PurchaseInvoice>(`${this.api}/${id}/void`, { reason });
  }
}
