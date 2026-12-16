import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable, of } from 'rxjs';
import { catchError, map, shareReplay } from 'rxjs/operators';
import { environment } from '../../../environments/environment';
import { CustomersService } from './customers.service';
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
}

export interface SellerReport {
  from: string;
  to: string;
  rows: SellerRow[];
  totals: { count: number; total: number; units: number; profit: number; avgTicket: number; voidedCount: number; sellers: number };
}

export const NO_SELLER = 'SIN_VENDEDOR';
const PICK_KEY = 'inout_sale_seller';
const CLIENT_ROLES = ['clienteinout'];
const ROLE_LABELS: Record<string, string> = {
  admininout: 'Administrador', operatorinout: 'Operador', viewerinout: 'Consulta', cocinainout: 'Cocina',
};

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
 * Vendedores del negocio: el usuario en sesión, el dueño de la cuenta y los
 * usuarios con un rol de trabajo en InOut (no los clientes).
 */
@Injectable({ providedIn: 'root' })
export class SellersService {
  private cache$: Observable<Seller[]> | null = null;

  constructor(private http: HttpClient, private customers: CustomersService) {}

  list(): Observable<Seller[]> {
    if (this.cache$) return this.cache$;
    const me = currentSeller();
    const token = sessionStorage.getItem('token') || sessionStorage.getItem('authToken');
    const tenantId: string | null = (token && (decodeJwtPayload(token) as any)?.tenantId) || null;
    const base: Seller[] = me ? [me] : [];
    if (!tenantId) return of(base);
    this.cache$ = this.customers.getDependentsWithRoles(tenantId).pipe(
      map((deps: any[]) => {
        const out = new Map<string, Seller>(base.map((s) => [s.id, s]));
        // El dueño de la cuenta, si quien vende es otro usuario
        if (me && me.id !== tenantId && !out.has(tenantId)) out.set(tenantId, { id: tenantId, name: 'Administrador del negocio', role: 'Administrador' });
        for (const d of deps || []) {
          if (!d?.userId || d.isActive === false) continue;
          const roles: string[] = (d.roles || []).map((r: any) => String(r?.name || '').toLowerCase());
          const staff = roles.find((r) => !CLIENT_ROLES.includes(r));
          if (!staff) continue;
          const name = (d.businessName || [d.firstName, d.firstSurname].filter(Boolean).join(' ') || d.email || 'Usuario').trim();
          out.set(d.userId, { id: d.userId, name: me && d.userId === me.id ? me.name : name, role: ROLE_LABELS[staff] || null });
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

  updateSaleSeller(saleId: string, seller: Seller): Observable<{ id: string; sellerId: string; sellerName: string }> {
    return this.http.patch<{ id: string; sellerId: string; sellerName: string }>(`${environment.apiUrl}/sales/${saleId}/seller`, { sellerId: seller.id, sellerName: seller.name });
  }
}
