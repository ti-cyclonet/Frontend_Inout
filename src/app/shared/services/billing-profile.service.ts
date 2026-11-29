import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable } from 'rxjs';
import { environment } from '../../../environments/environment';
import { nitCheckDigit } from './einvoicing.service';

/** Datos con los que CycloNet le factura al negocio (se guardan en Authoriza). */
export interface BillingProfile {
  personType: 'N' | 'J' | null;
  businessName: string;
  firstNames: string;
  lastNames: string;
  documentType: 'NIT' | 'CC' | 'CE' | 'PP' | null;
  documentNumber: string;
  checkDigit: number | null;
  address: string;
  city: string;
  phone: string;
  billingEmail: string;
  /** '48' responsable de IVA, '49' no responsable. */
  taxRegime: '48' | '49' | null;
  contactName: string;
  /** Solo en la respuesta: true cuando ya se guardaron. */
  configured?: boolean;
}

export const DOCUMENT_TYPES: { code: NonNullable<BillingProfile['documentType']>; label: string }[] = [
  { code: 'NIT', label: 'NIT' },
  { code: 'CC', label: 'Cédula de ciudadanía' },
  { code: 'CE', label: 'Cédula de extranjería' },
  { code: 'PP', label: 'Pasaporte' },
];

export function emptyBillingProfile(): BillingProfile {
  return {
    personType: 'J', businessName: '', firstNames: '', lastNames: '', documentType: 'NIT', documentNumber: '',
    checkDigit: null, address: '', city: '', phone: '', billingEmail: '', taxRegime: null, contactName: '',
  };
}

/**
 * Lo que falta o está mal antes de enviar (mismas reglas que Authoriza, que
 * vuelve a validar). Vacío = se puede guardar.
 */
export function billingProfileErrors(p: BillingProfile): string[] {
  const e: string[] = [];
  const t = (v: unknown) => String(v ?? '').trim();
  if (p.personType !== 'J' && p.personType !== 'N') e.push('Indica si eres persona natural o jurídica.');
  if (p.personType === 'J' && !t(p.businessName)) e.push('Escribe la razón social.');
  if (p.personType === 'N' && (!t(p.firstNames) || !t(p.lastNames))) e.push('Escribe tus nombres y apellidos.');
  if (!p.documentType) e.push('Elige el tipo de documento.');
  else if (p.personType === 'J' && p.documentType !== 'NIT') e.push('Una persona jurídica se factura con NIT.');
  const digits = t(p.documentNumber).replace(/\D/g, '');
  if (p.documentType === 'NIT') {
    if (digits.length < 5 || digits.length > 15) e.push('El NIT debe tener entre 5 y 15 dígitos (sin el dígito de verificación).');
    else if (p.checkDigit == null || String(p.checkDigit) === '') e.push('Escribe el dígito de verificación del NIT.');
    else if (nitCheckDigit(digits) !== Number(p.checkDigit)) e.push('El dígito de verificación no coincide con el NIT. Revisa el número en tu RUT.');
  } else if (p.documentType === 'CC' && (digits.length < 3 || digits.length > 15)) {
    e.push('Escribe un número de cédula válido (solo dígitos).');
  } else if (p.documentType && t(p.documentNumber).replace(/[^0-9A-Za-z]/g, '').length < 3) {
    e.push('Escribe un número de documento válido.');
  }
  if (!t(p.address)) e.push('Escribe la dirección.');
  if (!t(p.city)) e.push('Escribe la ciudad o municipio.');
  if (t(p.phone).replace(/\D/g, '').length < 7) e.push('Escribe un teléfono válido.');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(t(p.billingEmail))) e.push('Escribe el correo donde quieres recibir las facturas.');
  if (p.taxRegime !== '48' && p.taxRegime !== '49') e.push('Indica si eres responsable de IVA.');
  return e;
}

/** Configuración › Datos de facturación (backend de InOut → Authoriza). */
@Injectable({ providedIn: 'root' })
export class BillingProfileService {
  private readonly base = `${environment.apiUrl}/billing-profile`;

  constructor(private http: HttpClient) {}

  get(): Observable<BillingProfile> {
    return this.http.get<BillingProfile>(this.base);
  }

  save(p: BillingProfile): Observable<BillingProfile> {
    return this.http.put<BillingProfile>(this.base, p);
  }
}
