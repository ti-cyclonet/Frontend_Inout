import { Component, Input, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import Swal from 'sweetalert2';
import { nitCheckDigit } from '../../shared/services/einvoicing.service';
import {
  BillingProfile,
  BillingProfileService,
  DOCUMENT_TYPES,
  billingProfileErrors,
  emptyBillingProfile,
} from '../../shared/services/billing-profile.service';

/**
 * Configuración › Datos de facturación: con qué nombre, documento, dirección
 * y correo te factura CycloNet (tu plan de InOut). Los datos viven en
 * Authoriza; si nunca los guardaste, el formulario arranca con lo que diste
 * al registrarte. Solo el administrador (dueño) los ve y los cambia.
 */
@Component({
  selector: 'app-billing-profile-settings',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './billing-profile-settings.component.html',
  styleUrls: ['./billing-profile-settings.component.css'],
})
export class BillingProfileSettingsComponent implements OnInit {
  @Input() isAdmin = false;

  p: BillingProfile = emptyBillingProfile();
  configured = false;
  loading = true;
  error = '';
  saving = false;
  /** Errores que se muestran después del primer intento de guardar. */
  errors: string[] = [];
  documentTypes = DOCUMENT_TYPES;

  constructor(private api: BillingProfileService) {}

  ngOnInit(): void {
    if (!this.isAdmin) {
      this.loading = false;
      return;
    }
    this.api.get().subscribe({
      next: (r) => this.apply(r),
      error: (e) => {
        this.loading = false;
        this.error = e?.error?.message || 'No pudimos consultar tus datos de facturación. Intenta de nuevo en un momento.';
      },
    });
  }

  private apply(r: BillingProfile): void {
    const base = emptyBillingProfile();
    this.p = { ...base, ...r, personType: r.personType || base.personType, documentType: r.documentType || (r.personType === 'N' ? 'CC' : 'NIT') };
    this.configured = !!r.configured;
    this.loading = false;
    this.error = '';
  }

  /** DV que corresponde al NIT escrito (para avisar en vivo si no coincide). */
  get expectedDv(): number | null {
    return this.p.documentType === 'NIT' ? nitCheckDigit(this.p.documentNumber) : null;
  }

  get dvMismatch(): boolean {
    const dv = this.p.checkDigit;
    return this.expectedDv !== null && dv !== null && String(dv) !== '' && Number(dv) !== this.expectedDv;
  }

  onPersonType(t: 'N' | 'J'): void {
    this.p.personType = t;
    if (t === 'J') this.p.documentType = 'NIT';
    this.revalidate();
  }

  onDocumentType(): void {
    if (this.p.documentType !== 'NIT') this.p.checkDigit = null;
    this.revalidate();
  }

  revalidate(): void {
    if (this.errors.length) this.errors = billingProfileErrors(this.p);
  }

  save(): void {
    this.errors = billingProfileErrors(this.p);
    if (this.errors.length) return;
    this.saving = true;
    const body: BillingProfile = { ...this.p, checkDigit: this.p.checkDigit === null || String(this.p.checkDigit) === '' ? null : Number(this.p.checkDigit) };
    this.api.save(body).subscribe({
      next: (r) => {
        this.saving = false;
        this.apply(r);
        Swal.fire({ icon: 'success', title: 'Datos de facturación guardados', text: 'Tus próximas facturas de CycloNet saldrán con estos datos.', timer: 2500, showConfirmButton: false });
      },
      error: (e) => {
        this.saving = false;
        const m = e?.error?.errors?.length ? e.error.errors : e?.error?.message;
        this.errors = Array.isArray(m) ? m : [m || 'No pudimos guardar tus datos de facturación. Intenta de nuevo.'];
      },
    });
  }
}
