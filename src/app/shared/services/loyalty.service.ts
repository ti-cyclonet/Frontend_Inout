import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable, of, shareReplay, catchError } from 'rxjs';
import { environment } from '../../../environments/environment';

/** Programa de puntos del negocio. */
export interface LoyaltySettings {
  enabled: boolean;
  /** Cada cuántos pesos de compra se gana 1 punto. */
  pesosPerPoint: number;
  /** Puntos extra por compra. */
  pointsPerPurchase: number;
  /** Cuántos pesos vale 1 punto al redimirlo. */
  pointValue: number;
  minRedeem: number;
  /** Meses sin compras para que venza el saldo (0 = no vence). */
  expiryMonths: number;
  /** % de cada compra que vuelve en puntos. */
  cashbackPercent: number;
}

export interface LoyaltyMovement {
  id: string;
  type: 'EARN' | 'REDEEM' | 'REVERSE_EARN' | 'REFUND_REDEEM' | 'ADJUST' | 'EXPIRE';
  points: number;
  value: number;
  balanceAfter: number;
  documentCode: string | null;
  notes: string | null;
  createdBy: string | null;
  createdAt: string;
}

export interface CustomerPoints {
  customerId: string;
  enabled: boolean;
  balance: number;
  value: number;
  earnedTotal: number;
  redeemedTotal: number;
  minRedeem: number;
  pointValue: number;
  canRedeem: boolean;
  expiresAt: string | null;
  movements: LoyaltyMovement[];
}

export interface LoyaltySummary extends LoyaltySettings {
  customers: number;
  points: number;
  value: number;
  expiringSoon: { customers: number; points: number };
  month: { earned: number; redeemed: number; redeemedValue: number };
  top: { customerId: string; customerName: string; balance: number; value: number; expiresAt: string | null }[];
}

export const MOVEMENT_LABELS: Record<LoyaltyMovement['type'], string> = {
  EARN: 'Ganados', REDEEM: 'Redimidos', REVERSE_EARN: 'Reversados (venta anulada)', REFUND_REDEEM: 'Devueltos (venta anulada)', ADJUST: 'Ajuste', EXPIRE: 'Vencidos',
};

/** Puntos que gana una compra pagada con `base` pesos (igual que el backend). */
export function previewEarned(base: number, s: LoyaltySettings | null): number {
  if (!s?.enabled || !(base > 0)) return 0;
  return Math.floor(base / s.pesosPerPoint) + (s.pointsPerPurchase || 0);
}

@Injectable({ providedIn: 'root' })
export class LoyaltyService {
  private base = `${environment.apiUrl}/loyalty`;
  private settings$?: Observable<LoyaltySettings | null>;

  constructor(private http: HttpClient) {}

  /** Configuración (en caché hasta que se guarde). */
  settings(refresh = false): Observable<LoyaltySettings | null> {
    if (!this.settings$ || refresh) {
      this.settings$ = this.http.get<LoyaltySettings>(`${this.base}/settings`).pipe(catchError(() => of(null)), shareReplay(1));
    }
    return this.settings$;
  }

  saveSettings(body: Partial<LoyaltySettings>): Observable<LoyaltySettings> {
    this.settings$ = undefined;
    return this.http.put<LoyaltySettings>(`${this.base}/settings`, body);
  }

  customer(customerId: string): Observable<CustomerPoints> {
    return this.http.get<CustomerPoints>(`${this.base}/customers/${encodeURIComponent(customerId)}`);
  }

  adjust(customerId: string, points: number, reason: string, customerName?: string): Observable<{ balance: number; value: number }> {
    return this.http.post<{ balance: number; value: number }>(`${this.base}/customers/${encodeURIComponent(customerId)}/adjust`, { points, reason, customerName });
  }

  summary(): Observable<LoyaltySummary> {
    return this.http.get<LoyaltySummary>(`${this.base}/summary`);
  }

  balances(ids: string[]): Observable<Record<string, { balance: number; value: number }>> {
    if (!ids.length) return of({});
    return this.http.get<Record<string, { balance: number; value: number }>>(`${this.base}/balances`, { params: { ids: ids.slice(0, 500).join(',') } });
  }
}
