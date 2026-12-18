import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable } from 'rxjs';
import { environment } from '../../../environments/environment';

export type WithholdingType = 'FUENTE' | 'IVA' | 'ICA';
export type WithholdingSide = 'COMPRAS' | 'VENTAS' | 'AMBAS';

export const WITHHOLDING_TYPE_LABEL: Record<WithholdingType, string> = { FUENTE: 'Retención en la fuente', IVA: 'ReteIVA', ICA: 'ReteICA' };
export const WITHHOLDING_SIDE_LABEL: Record<WithholdingSide, string> = { COMPRAS: 'Compras', VENTAS: 'Ventas', AMBAS: 'Compras y ventas' };

export interface WithholdingConcept {
  id: string;
  type: WithholdingType;
  typeLabel: string;
  name: string;
  dianCode: string | null;
  /** Tarifa propia en %; null si usa la del período. */
  rate: number | null;
  /** Usa la tarifa general del período (RETENCION_FUENTE / RETENCION_ICA). */
  usePeriodRate: boolean;
  /** Base mínima en UVT. */
  minBaseUvt: number;
  appliesTo: WithholdingSide;
  active: boolean;
  /** Con el período activo: tarifa y base mínima en pesos (null si al período le falta algo). */
  effectiveRate: number | null;
  minBase: number | null;
  /** Qué le falta al período para usar este concepto. */
  problem: string | null;
}

export interface WithholdingPreset { type: WithholdingType; name: string; rate: number | null; usePeriodRate: boolean; uvt: number; appliesTo: WithholdingSide }

/** Lo que aporta el período activo (0 = no configurado) y el nombre de cada parámetro. */
export interface WithholdingPeriod { uvt: number; fuente: number; ica: number; params: { uvt: string; fuente: string; ica: string } }

/** Retención aplicada a un documento (con la tarifa y la base de ese día). */
export interface AppliedWithholding {
  conceptId: string;
  type: WithholdingType;
  name: string;
  dianCode: string | null;
  rate: number;
  rateSource?: 'PERIODO' | 'CONCEPTO';
  base: number;
  amount: number;
  minBase?: number;
  uvt?: number | null;
}

export interface WithholdingConceptInput {
  type?: WithholdingType;
  name?: string;
  dianCode?: string;
  rate?: number;
  usePeriodRate?: boolean;
  minBaseUvt?: number;
  appliesTo?: WithholdingSide;
  active?: boolean;
}

export interface ConceptTotal { type: WithholdingType; typeLabel: string; name: string; dianCode: string | null; rate: number; base: number; amount: number; count: number }
export interface PartyTotal { id: string | null; name: string; documentNumber: string | null; amount: number; count: number }
interface ReportSide { total: number; byType: { type: WithholdingType; label: string; amount: number }[]; byConcept: ConceptTotal[]; byParty: PartyTotal[] }

export interface WithholdingsReport {
  from: string;
  to: string;
  purchases: ReportSide & { documents: { id: string; code: string; date: string; supplier: string; supplierInvoiceNumber: string; total: number; withheld: number }[] };
  sales: ReportSide & { documents: { id: string; code: string; date: string; customer: string; total: number; withheld: number }[] };
}

export interface WithholdingCertificate {
  from: string;
  to: string;
  supplier: { id: string; name: string; documentType: string | null; documentNumber: string | null; address: string | null; city: string | null };
  byConcept: ConceptTotal[];
  total: number;
  documents: { code: string; date: string; supplierInvoiceNumber: string; withheld: number }[];
}

/**
 * Retenciones del documento, igual que el backend (vista previa) con la tarifa
 * y la base del período activo: fuente e ICA sobre el valor antes de IVA,
 * ReteIVA sobre el IVA; la base mínima se mide con el valor antes de IVA.
 * Los conceptos a los que el período les falta algo no se calculan.
 */
export function previewWithholdings(concepts: WithholdingConcept[], amounts: { taxable: number; tax: number }): AppliedWithholding[] {
  const r2 = (n: number) => Math.round((Number(n) || 0) * 100) / 100;
  const out: AppliedWithholding[] = [];
  for (const c of concepts) {
    if (c.problem || c.effectiveRate === null) continue;
    if (r2(amounts.taxable) + 0.005 < Number(c.minBase || 0)) continue;
    const base = r2(c.type === 'IVA' ? amounts.tax : amounts.taxable);
    const amount = r2((base * Number(c.effectiveRate)) / 100);
    if (!(base > 0) || !(amount > 0)) continue;
    out.push({ conceptId: c.id, type: c.type, name: c.name, dianCode: c.dianCode, rate: Number(c.effectiveRate), base, amount });
  }
  return out;
}

/** Maestro de retenciones, informe del periodo y certificados (backend: /withholdings). */
@Injectable({ providedIn: 'root' })
export class WithholdingsService {
  private readonly url = `${environment.apiUrl}/withholdings`;

  constructor(private http: HttpClient) {}

  list(): Observable<{ concepts: WithholdingConcept[]; presets: WithholdingPreset[]; period: WithholdingPeriod }> {
    return this.http.get<{ concepts: WithholdingConcept[]; presets: WithholdingPreset[]; period: WithholdingPeriod }>(this.url);
  }
  create(body: WithholdingConceptInput): Observable<WithholdingConcept> { return this.http.post<WithholdingConcept>(this.url, body); }
  update(id: string, body: WithholdingConceptInput): Observable<WithholdingConcept> { return this.http.patch<WithholdingConcept>(`${this.url}/${id}`, body); }
  report(from: string, to: string): Observable<WithholdingsReport> {
    return this.http.get<WithholdingsReport>(`${this.url}/report`, { params: { from, to } });
  }
  certificate(supplierId: string, from: string, to: string): Observable<WithholdingCertificate> {
    return this.http.get<WithholdingCertificate>(`${this.url}/certificate/${supplierId}`, { params: { from, to } });
  }
}
