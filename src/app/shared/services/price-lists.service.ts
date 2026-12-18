import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable } from 'rxjs';
import { environment } from '../../../environments/environment';

export type PriceItemType = 'product' | 'material' | 'material_t' | 'kit';

export interface PriceList {
  id: string;
  name: string;
  /** % sobre el precio normal para los ítems sin precio propio. */
  discountPercent: number;
  active: boolean;
  items: number;
  customers: number;
}

export interface PriceListLine {
  itemType: PriceItemType;
  itemId: string;
  code: string;
  name: string;
  basePrice: number;
  minQuantity: number;
  price: number;
  missing: boolean;
}

export interface PriceListDetail extends PriceList { lines: PriceListLine[] }

export interface CustomerPricing {
  customerId: string;
  customerName: string | null;
  priceListId: string | null;
  discountPercent: number;
}

/** Listas de precios y descuento por cliente (backend: /price-lists). */
@Injectable({ providedIn: 'root' })
export class PriceListsService {
  private readonly url = `${environment.apiUrl}/price-lists`;

  constructor(private http: HttpClient) {}

  list(): Observable<PriceList[]> { return this.http.get<PriceList[]>(this.url); }
  detail(id: string): Observable<PriceListDetail> { return this.http.get<PriceListDetail>(`${this.url}/${id}`); }
  create(name: string, discountPercent: number): Observable<PriceList> { return this.http.post<PriceList>(this.url, { name, discountPercent }); }
  update(id: string, body: Partial<Pick<PriceList, 'name' | 'discountPercent' | 'active'>>): Observable<PriceList> {
    return this.http.patch<PriceList>(`${this.url}/${id}`, body);
  }
  setItems(id: string, items: { itemType: PriceItemType; itemId: string; minQuantity: number; price: number }[]): Observable<PriceListDetail> {
    return this.http.put<PriceListDetail>(`${this.url}/${id}/items`, { items });
  }
  customers(): Observable<CustomerPricing[]> { return this.http.get<CustomerPricing[]>(`${this.url}/customers`); }
  setCustomer(customerId: string, body: { priceListId: string | null; discountPercent: number; customerName?: string }): Observable<CustomerPricing> {
    return this.http.put<CustomerPricing>(`${this.url}/customers/${customerId}`, body);
  }
}
