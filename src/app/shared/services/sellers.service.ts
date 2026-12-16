import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable, of } from 'rxjs';
import { catchError, map, shareReplay } from 'rxjs/operators';
import { environment } from '../../../environments/environment';
import { decodeJwtPayload } from '../utils/jwt.util';

export interface Seller {
  id: string;
  name: string;
  /** Rol en InOut (para mostrarlo al elegir). */
  role?: string | null;
}

export interface SellerRow {
  sellerId: string;
  sellerName: string;
  count: number;
  total: number;
  creditTotal: number;
  units: number;
  profit: number;
  avgTicket: number;
  voidedCount: number;
  voidedTotal: number;
  share: number;
  /** Lo vendido sin IVA/INC: base de la comisión (null = no visible para ti). */
  commissionBase: number | null;
  commissionPercent: number | null;
  commission: number | null;
  /** Meta del período y su avance en % (null = sin meta o no visible). */
  goal: number | null;
  goalProgress: number | null;
}

/** Comisión y meta mensual de un vendedor; sellerId NEGOCIO = meta del negocio. */
export interface SellerSetting {
  sellerId: string;
  sellerName: string | null;
  commissionPercent: number;
  monthlyGoal: number | null;
}

export const BUSINESS_GOAL = 'NEGOCIO';

export interface SellerReport {
  from: string;
  to: string;
  rows: SellerRow[];
  totals: {
    count: number; total: number; units: number; profit: number | null; avgTicket: number; voidedCount: number; sellers: number;
    commission: number | null; goal: number | null; goalProgress: number | null;
  };
  /** Meses completos del período (0 = las metas no aplican, p. ej. «Hoy»). */
  goalMonths: number;
}

export const NO_SELLER = 'SIN_VENDEDOR';
const PICK_KEY = 'inout_sale_seller';

/** Usuario en sesión (id del token y nombre de la sesión). */
export function currentSeller(): Seller | null {
  const token = sessionStorage.getItem('token') || sessionStorage.getItem('authToken');
  const p: any = token ? decodeJwtPayload(token) : null;
  const id = p?.sub || p?.id || sessionStorage.getItem('user_id');
  if (!id) return null;
  const name = sessionStorage.getItem('user_displayName') || sessionStorage.getItem('user_name') || p?.email || sessionStorage.getItem('user_email') || 'Yo';
  return { id: String(id), name: String(name).trim() };
}

/**
 * Vendedores del negocio: el usuario en sesión, el dueño de la cuenta y el
 * equipo con rol de trabajo en InOut (no los clientes). El equipo lo entrega
 * el backend de InOut (GET /customers/team), así también lo ve el operador.
 */
@Injectable({ providedIn: 'root' })
export class SellersService {
  private cache$: Observable<Seller[]> | null = null;
  private cacheKey = '';

  constructor(private http: HttpClient) {}

  list(): Observable<Seller[]> {
    const me = currentSeller();
    const token = sessionStorage.getItem('token') || sessionStorage.getItem('authToken');
    const tenantId: string | null = (token && (decodeJwtPayload(token) as any)?.tenantId) || null;
    const key = `${tenantId}|${me?.id}`;
    if (this.cache$ && this.cacheKey === key) return this.cache$;
    const base: Seller[] = me ? [me] : [];
    if (!tenantId) return of(base);
    this.cacheKey = key;
    this.cache$ = this.http.get<Seller[]>(`${environment.apiUrl}/customers/team`).pipe(
      map((team) => {
        const out = new Map<string, Seller>(base.map((s) => [s.id, s]));
        // El dueño de la cuenta, si quien vende es otro usuario
        if (me && me.id !== tenantId && !out.has(tenantId)) out.set(tenantId, { id: tenantId, name: 'Administrador del negocio', role: 'Administrador' });
        for (const t of team || []) {
          if (!t?.id) continue;
          out.set(t.id, { id: t.id, name: me && t.id === me.id ? me.name : t.name, role: t.role || null });
        }
        return [...out.values()].sort((a, b) => (a.id === me?.id ? -1 : 0) - (b.id === me?.id ? -1 : 0) || a.name.localeCompare(b.name));
      }),
      catchError(() => of(base)),
      shareReplay(1),
    );
    return this.cache$;
  }

  /** Último vendedor elegido en este navegador (se mantiene durante el turno). */
  get lastPick(): string | null {
    try { return sessionStorage.getItem(PICK_KEY); } catch { return null; }
  }

  set lastPick(id: string | null) {
    try { id ? sessionStorage.setItem(PICK_KEY, id) : sessionStorage.removeItem(PICK_KEY); } catch { /* nada */ }
  }

  report(from?: string, to?: string): Observable<SellerReport> {
    const q = [from ? `from=${from}` : '', to ? `to=${to}` : ''].filter(Boolean).join('&');
    return this.http.get<SellerReport>(`${environment.apiUrl}/sales/by-seller${q ? `?${q}` : ''}`);
  }

  settings(): Observable<SellerSetting[]> {
    return this.http.get<SellerSetting[]>(`${environment.apiUrl}/sales/seller-settings`);
  }

  saveSetting(sellerId: string, body: { sellerName?: string; commissionPercent?: number; monthlyGoal?: number | null }): Observable<SellerSetting> {
    return this.http.put<SellerSetting>(`${environment.apiUrl}/sales/seller-settings/${encodeURIComponent(sellerId)}`, body);
  }

  updateSaleSeller(saleId: string, seller: Seller): Observable<{ id: string; sellerId: string; sellerName: string }> {
    return this.http.patch<{ id: string; sellerId: string; sellerName: string }>(`${environment.apiUrl}/sales/${saleId}/seller`, { sellerId: seller.id, sellerName: seller.name });
  }
}
