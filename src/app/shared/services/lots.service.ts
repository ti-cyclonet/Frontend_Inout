import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable } from 'rxjs';
import { environment } from '../../../environments/environment';

/** Un lote = una compra del material, con lo que queda (FEFO al vender). */
export interface MaterialLot {
  id: string;
  code: string | null;
  date: string;
  expiration: string | null;
  expired: boolean;
  quantity: number;
  remaining: number;
  sold: number;
  documents: number;
  /** Salió por documentos de inventario (vencimiento, merma…): no es venta. */
  writtenOff?: number;
  writeOffDocuments?: number;
  supplier: string | null;
  document: string | null;
}

export interface LotPick {
  lotId: string | null;
  code: string | null;
  expiration: string | null;
  quantity: number;
}

export interface MaterialLots {
  materialId: string;
  materialName: string;
  unit: string | null;
  onHand: number;
  /** Stock que no está en ningún lote (saldos iniciales, ajustes…). */
  untracked: number;
  lots: MaterialLot[];
}

export interface LotOptions extends MaterialLots {
  /** Lo que tomaría la venta automáticamente (primero el que vence primero). */
  fefo: LotPick[];
  /** Solo quedan unidades de un lote vencido: la venta no se puede hacer. */
  blockedByExpired: boolean;
}

export interface LotMovement {
  sourceType: 'SALE' | 'ORDER' | 'ADJUST';
  sourceId: string;
  code: string | null;
  date: string;
  customerId: string | null;
  customerName: string | null;
  quantity: number;
  reversed: boolean;
}

const ddmmyyyy = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}`;

/** Nombre corto de un lote: su número, o su vencimiento si no tiene. */
export function lotLabel(l: { code?: string | null; expiration?: string | null; date?: string | null }): string {
  if (l.code) return l.code;
  if (l.expiration) return `vence ${ddmmyyyy(l.expiration)}`;
  if (l.date) return `compra ${ddmmyyyy(l.date)}`;
  return 'sin N°';
}

export const formatLotDate = (d: string | null | undefined) => (d ? ddmmyyyy(d) : '');

@Injectable({ providedIn: 'root' })
export class LotsService {
  private url = `${environment.apiUrl}/lots`;
  constructor(private http: HttpClient) {}

  list(materialId: string): Observable<MaterialLots> {
    return this.http.get<MaterialLots>(this.url, { params: { materialId } });
  }

  options(materialId: string, quantity: number): Observable<LotOptions> {
    return this.http.get<LotOptions>(`${this.url}/options`, { params: { materialId, quantity: String(quantity || 1) } });
  }

  movements(lotId: string): Observable<LotMovement[]> {
    return this.http.get<LotMovement[]>(`${this.url}/${lotId}/movements`);
  }

  updateCode(lotId: string, code: string | null): Observable<{ id: string; code: string | null }> {
    return this.http.patch<{ id: string; code: string | null }>(`${this.url}/${lotId}`, { code });
  }
}
