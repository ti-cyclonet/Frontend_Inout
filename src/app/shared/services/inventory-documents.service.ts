import { Injectable } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Observable } from 'rxjs';
import { environment } from '../../../environments/environment';

export type DocType = 'IN' | 'OUT';
export type ItemType = 'material' | 'composite' | 'product';

export interface InventoryReason {
  id: string;
  type: DocType;
  name: string;
  /** EXPIRY: baja por vencimiento (sale de un lote vencido). */
  kind: 'GENERAL' | 'EXPIRY';
  active: boolean;
}

export interface InventoryDocLine {
  itemType: ItemType;
  itemId: string;
  code: string | null;
  name: string;
  unit: string | null;
  quantity: number;
  unitCost: number;
  total: number;
  stockBefore: number;
  stockAfter: number;
  lots?: { lotId: string | null; code: string | null; expiration: string | null; quantity: number }[];
}

export interface InventoryDoc {
  id: string;
  code: string;
  type: DocType;
  reasonId: string | null;
  reasonName: string;
  reasonKind: string;
  date: string;
  notes: string | null;
  lines: InventoryDocLine[];
  items?: number;
  total: number;
  status: 'ACTIVE' | 'VOIDED';
  createdBy: string | null;
  voidReason: string | null;
  voidedBy: string | null;
  voidedAt: string | null;
  createdAt: string;
}

export interface NewDocLine { itemType: ItemType; itemId: string; quantity: number; unitCost?: number | null; lotId?: string | null }

/** Entradas y salidas de inventario con documento (ENT-00001 / SAL-00001). */
@Injectable({ providedIn: 'root' })
export class InventoryDocumentsService {
  private url = `${environment.apiUrl}/inventory-documents`;
  constructor(private http: HttpClient) {}

  reasons(all = false): Observable<InventoryReason[]> {
    return this.http.get<InventoryReason[]>(`${this.url}/reasons`, { params: all ? { all: '1' } : {} });
  }
  createReason(type: DocType, name: string): Observable<InventoryReason> {
    return this.http.post<InventoryReason>(`${this.url}/reasons`, { type, name });
  }
  updateReason(id: string, change: { name?: string; active?: boolean }): Observable<InventoryReason> {
    return this.http.patch<InventoryReason>(`${this.url}/reasons/${id}`, change);
  }
  list(f: { type?: string; status?: string; from?: string; to?: string } = {}): Observable<InventoryDoc[]> {
    let params = new HttpParams();
    for (const [k, v] of Object.entries(f)) if (v) params = params.set(k, v);
    return this.http.get<InventoryDoc[]>(this.url, { params });
  }
  detail(id: string): Observable<InventoryDoc> {
    return this.http.get<InventoryDoc>(`${this.url}/${id}`);
  }
  create(body: { type: DocType; reasonId: string; date?: string; notes?: string; lines: NewDocLine[] }): Observable<InventoryDoc> {
    return this.http.post<InventoryDoc>(this.url, body);
  }
  void(id: string, reason: string): Observable<InventoryDoc> {
    return this.http.post<InventoryDoc>(`${this.url}/${id}/void`, { reason });
  }
}
