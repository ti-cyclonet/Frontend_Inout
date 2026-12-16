import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { BehaviorSubject, Observable, tap } from 'rxjs';
import { environment } from '../../../environments/environment';

/** Medio de pago configurado por el negocio (backend: cash/payment_methods). */
export interface PaymentMethodConfig {
  id: string;
  name: string;
  /** Tipo base: EFECTIVO, TRANSFERENCIA, TARJETA, NEQUI, DAVIPLATA u OTRO. */
  kind: string;
  active: boolean;
  requiresReference: boolean;
  commissionPercent: number;
  sortOrder: number;
}

export interface MethodTotal { key: string; methodId: string | null; name: string; kind: string; count: number; amount: number; commission: number }

export interface SellerTotal { sellerId: string | null; name: string; count: number; total: number }

export interface CashSummary {
  openingCash: number;
  /** Ventas vigentes por vendedor (cierres anteriores a esta función no lo traen). */
  bySeller?: SellerTotal[];
  sales: { count: number; total: number; cashSalesTotal: number; creditCount: number; creditTotal: number; voidedCount: number; voidedTotal: number; firstInvoice: string | null; lastInvoice: string | null };
  creditPayments: { count: number; total: number };
  orderPayments: { count: number; total: number };
  byMethod: MethodTotal[];
  collected: number;
  commissionTotal: number;
  movements: { withdrawals: number; expenses: number; deposits: number; count: number };
  cashIn: number;
  expectedCash: number;
}

export interface CashMovement { id: string; code: string; type: 'RETIRO' | 'GASTO' | 'INGRESO'; amount: number; reason: string; person: string | null; createdByEmail: string | null; createdAt: string }
export interface CashCut { id: string; kind: 'X' | 'Z'; number: number; expectedCash: number; countedCash: number | null; difference: number | null; summary: CashSummary; createdByEmail: string | null; createdAt: string }

export interface CashSession {
  id: string;
  code: string;
  registerName: string;
  status: 'OPEN' | 'CLOSED';
  openingCash: number;
  openedAt: string;
  openedByUserId: string | null;
  openedByEmail: string | null;
  closedAt: string | null;
  closedByEmail: string | null;
  expectedCash: number | null;
  countedCash: number | null;
  difference: number | null;
  notes: string | null;
  collected?: number | null;
  salesCount?: number | null;
}

export interface CashSessionDetail extends CashSession {
  summary: CashSummary;
  movements: CashMovement[];
  cuts: CashCut[];
}

export interface CashCurrent { session: CashSessionDetail | null; ownsSession: boolean; open: CashSession[] }

export const MOVEMENT_LABELS: Record<string, string> = { RETIRO: 'Retiro', GASTO: 'Gasto', INGRESO: 'Ingreso' };

/** Medios de pago y caja (apertura, retiros, cortes X y cierre Z). */
@Injectable({ providedIn: 'root' })
export class CashService {
  private readonly api = environment.apiUrl;
  /** Medios activos para cobrar (se cargan una vez y se refrescan al editarlos). */
  private readonly methods$ = new BehaviorSubject<PaymentMethodConfig[] | null>(null);

  constructor(private http: HttpClient) {}

  listMethods(): Observable<PaymentMethodConfig[]> {
    return this.http.get<PaymentMethodConfig[]>(`${this.api}/payment-methods`).pipe(tap((m) => this.methods$.next(m)));
  }

  /** Medios en caché (null si aún no se han pedido). */
  get cachedMethods(): PaymentMethodConfig[] | null {
    return this.methods$.value;
  }

  createMethod(body: Partial<PaymentMethodConfig>): Observable<PaymentMethodConfig> {
    return this.http.post<PaymentMethodConfig>(`${this.api}/payment-methods`, body).pipe(tap(() => this.methods$.next(null)));
  }

  updateMethod(id: string, body: Partial<PaymentMethodConfig>): Observable<PaymentMethodConfig> {
    return this.http.patch<PaymentMethodConfig>(`${this.api}/payment-methods/${id}`, body).pipe(tap(() => this.methods$.next(null)));
  }

  current(): Observable<CashCurrent> {
    return this.http.get<CashCurrent>(`${this.api}/cash/current`);
  }

  open(registerName: string, openingCash: number): Observable<CashSession> {
    return this.http.post<CashSession>(`${this.api}/cash/sessions`, { registerName, openingCash });
  }

  addMovement(sessionId: string, body: { type: string; amount: number; reason: string; person?: string }): Observable<CashMovement> {
    return this.http.post<CashMovement>(`${this.api}/cash/sessions/${sessionId}/movements`, body);
  }

  cutX(sessionId: string, countedCash: number | null): Observable<{ cut: CashCut; session: CashSession }> {
    return this.http.post<{ cut: CashCut; session: CashSession }>(`${this.api}/cash/sessions/${sessionId}/cut-x`, countedCash === null ? {} : { countedCash });
  }

  close(sessionId: string, countedCash: number, notes?: string): Observable<{ cut: CashCut; session: CashSession }> {
    return this.http.post<{ cut: CashCut; session: CashSession }>(`${this.api}/cash/sessions/${sessionId}/close`, { countedCash, notes });
  }

  list(from?: string, to?: string): Observable<CashSession[]> {
    const q = [from ? `from=${from}` : '', to ? `to=${to}` : ''].filter(Boolean).join('&');
    return this.http.get<CashSession[]>(`${this.api}/cash/sessions${q ? `?${q}` : ''}`);
  }

  detail(id: string): Observable<CashSessionDetail> {
    return this.http.get<CashSessionDetail>(`${this.api}/cash/sessions/${id}`);
  }
}

/** Un medio para elegir al cobrar: el configurado o, si aún no carga, el tipo base. */
export interface MethodOption {
  /** id del medio configurado, o el tipo base si no hay configuración. */
  key: string;
  id: string | null;
  kind: string;
  label: string;
  icon: string;
  requiresReference: boolean;
}

const KIND_ICONS: Record<string, string> = {
  EFECTIVO: 'cash-coin', TRANSFERENCIA: 'bank', TARJETA: 'credit-card', NEQUI: 'phone', DAVIPLATA: 'phone', OTRO: 'three-dots',
};
const KIND_LABELS: Record<string, string> = {
  EFECTIVO: 'Efectivo', TRANSFERENCIA: 'Transferencia', TARJETA: 'Tarjeta', NEQUI: 'Nequi', DAVIPLATA: 'Daviplata', OTRO: 'Otro',
};

/** Medios activos para cobrar, en el orden del negocio (o los tipos base). */
export function methodOptions(configured: PaymentMethodConfig[] | null | undefined): MethodOption[] {
  const active = (configured || []).filter((m) => m.active);
  if (!active.length) {
    return Object.keys(KIND_LABELS).map((k) => ({ key: k, id: null, kind: k, label: KIND_LABELS[k], icon: KIND_ICONS[k], requiresReference: false }));
  }
  return active.map((m) => ({ key: m.id, id: m.id, kind: m.kind, label: m.name, icon: KIND_ICONS[m.kind] || 'three-dots', requiresReference: !!m.requiresReference }));
}
