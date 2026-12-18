import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable, of } from 'rxjs';
import { catchError, map } from 'rxjs/operators';
import { Supplier } from '../models/supplier.model';
import { ApiConfigService } from './api-config.service';

/** Lo que se envía al crear o editar un proveedor. */
export type SupplierInput = Partial<Omit<Supplier, 'id' | 'code'>>;

const toSupplier = (s: any): Supplier => ({
  id: s.strId,
  code: s.strCode,
  name: s.strName,
  contactName: s.strContactName,
  address: s.strAddress,
  documentType: s.strDocumentType,
  documentNumber: s.strDocumentNumber,
  contactEmail: s.strContactEmail,
  contactPhone: s.strContactPhone,
  status: s.strStatus,
  paymentTermDays: Number(s.intPaymentTermDays) || 0,
  city: s.strCity ?? null,
  notes: s.strNotes ?? null,
  requiresSupportDoc: !!s.blnRequiresSupportDoc,
  withholdingConceptIds: Array.isArray(s.jsnWithholdingConceptIds) ? s.jsnWithholdingConceptIds : [],
});

@Injectable({
  providedIn: 'root'
})
export class SupplierService {
  constructor(
    private http: HttpClient,
    private apiConfig: ApiConfigService
  ) {}

  getSuppliers(): Observable<Supplier[]> {
    return this.http.get<any[]>(`${this.apiConfig.baseUrl}/suppliers`).pipe(
      map(suppliers => suppliers.map(toSupplier)),
      catchError(() => of([]))
    );
  }

  createSupplier(supplier: SupplierInput): Observable<Supplier> {
    return this.http.post<any>(`${this.apiConfig.baseUrl}/suppliers`, supplier).pipe(map(toSupplier));
  }

  /** Edita los datos y el plazo (el estado no: retirar es removeSupplier). */
  updateSupplier(id: string, changes: SupplierInput): Observable<Supplier> {
    const { status, ...body } = changes;
    return this.http.patch<any>(`${this.apiConfig.baseUrl}/suppliers/${id}`, body).pipe(map(toSupplier));
  }

  removeSupplier(id: string): Observable<unknown> {
    return this.http.delete(`${this.apiConfig.baseUrl}/suppliers/${id}`);
  }
}
