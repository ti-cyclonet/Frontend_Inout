import { Component, EventEmitter, OnInit, Output } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import Swal from 'sweetalert2';
import { firstValueFrom } from 'rxjs';
import { Supplier } from '../../shared/models/supplier.model';
import { SupplierInput, SupplierService } from '../../shared/services/supplier.service';
import { PayablesService } from '../../shared/services/payables.service';
import { decodeJwtPayload } from '../../shared/utils/jwt.util';
import { BusinessModulesService } from '../../shared/services/business-modules.service';
import { WITHHOLDING_TYPE_LABEL, WithholdingConcept, WithholdingsService } from '../../shared/services/withholdings.service';

const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
const DOC_TYPES = ['NIT', 'CC', 'CE', 'PASAPORTE', 'OTRO'];

/** Proveedores: datos de contacto, plazo de pago y lo que se les debe. */
@Component({
  selector: 'app-suppliers-admin',
  standalone: true,
  imports: [CommonModule, FormsModule],
  template: `
  <div class="io-form io-view">
    <div class="io-toolbar">
      <input type="search" class="form-control io-search" [(ngModel)]="query" placeholder="Buscar por nombre, NIT, contacto o ciudad…" aria-label="Buscar proveedor">
      <span class="io-spacer"></span>
      <button type="button" class="btn btn-primary btn-sm" *ngIf="canOperate" (click)="edit()">+ Proveedor</button>
    </div>

    <div class="io-empty" *ngIf="loading">Cargando proveedores…</div>
    <div class="io-empty" *ngIf="!loading && !suppliers.length">
      <span class="io-empty-icon" aria-hidden="true">🚚</span>
      <strong>Aún no tienes proveedores</strong>
      <small>Créalos aquí o al registrar una compra.</small>
    </div>
    <div class="io-empty" *ngIf="!loading && suppliers.length && !filtered.length">
      <strong>Ningún proveedor coincide con «{{ query }}»</strong>
    </div>

    <div class="io-table-wrap" *ngIf="!loading && filtered.length">
      <table class="io-table sa-table">
        <thead>
          <tr><th>Código</th><th>Proveedor</th><th>Documento</th><th>Contacto</th><th>Ciudad</th><th class="num">Plazo</th><th class="num">Le debes</th><th></th></tr>
        </thead>
        <tbody>
          <tr *ngFor="let s of filtered">
            <td><span class="io-code">{{ s.code || '—' }}</span></td>
            <td><strong>{{ s.name }}</strong> <span class="io-tag warn" *ngIf="withholdingsOn && s.requiresSupportDoc" title="No factura: sus compras llevan documento soporte">Doc. soporte</span></td>
            <td>{{ s.documentNumber ? (s.documentType || '') + ' ' + s.documentNumber : '—' }}</td>
            <td>{{ s.contactName || '—' }}<span class="io-sub" *ngIf="s.contactPhone">{{ s.contactPhone }}</span></td>
            <td>{{ s.city || '—' }}</td>
            <td class="num"><span class="io-tag" [class.info]="s.paymentTermDays">{{ s.paymentTermDays ? s.paymentTermDays + ' días' : 'Contado' }}</span></td>
            <td class="num">
              <a href="javascript:void(0)" class="sa-owes" *ngIf="balance(s.id) > 0; else zero" (click)="openPayables.emit(s.id)" [class.late]="overdue(s.id) > 0" title="Ver sus facturas por pagar">{{ money(balance(s.id)) }}</a>
              <ng-template #zero><span class="sa-zero">—</span></ng-template>
            </td>
            <td>
              <div class="io-actions">
                <button type="button" class="btn btn-outline-primary btn-sm" *ngIf="canOperate" (click)="edit(s)">Editar</button>
                <button type="button" class="btn btn-outline-danger btn-sm" *ngIf="isAdmin" (click)="remove(s)">Retirar</button>
              </div>
            </td>
          </tr>
        </tbody>
      </table>
    </div>
  </div>
  `,
  styles: [`
    .sa-table { min-width: 860px; }
    .sa-owes { font-weight: 700; color: #1647b8; text-decoration: none; }
    .sa-owes:hover { text-decoration: underline; }
    .sa-owes.late { color: #dc2626; }
    .sa-zero { color: #9aa3b5; }
  `],
})
export class SuppliersAdminComponent implements OnInit {
  /** Pide abrir «Por pagar» filtrado por este proveedor. */
  @Output() openPayables = new EventEmitter<string>();

  suppliers: Supplier[] = [];
  query = '';
  loading = false;
  isAdmin = false;
  canOperate = false;
  private balances = new Map<string, { balance: number; overdue: number }>();

  /** Retenciones de compras que se le pueden dejar por defecto (función activa). */
  concepts: WithholdingConcept[] = [];

  constructor(
    private supplierService: SupplierService,
    private payables: PayablesService,
    private bm: BusinessModulesService,
    private withholdings: WithholdingsService,
  ) {}

  get withholdingsOn(): boolean { return this.bm.isOn('withholdings'); }

  ngOnInit(): void {
    const token = sessionStorage.getItem('token') || sessionStorage.getItem('authToken');
    const role = (token ? decodeJwtPayload(token)?.rol : '') || sessionStorage.getItem('user_rol') || '';
    this.isAdmin = ['adminInout', 'admin'].includes(role);
    this.canOperate = this.isAdmin || ['operatorInout', 'operator'].includes(role);
    this.load();
    this.bm.on$('withholdings').subscribe((on) => {
      if (!on || this.concepts.length) return;
      this.withholdings.list().subscribe({
        next: (r) => { this.concepts = r.concepts.filter((c) => c.active && c.appliesTo !== 'VENTAS'); },
        error: () => undefined,
      });
    });
  }

  get filtered(): Supplier[] {
    const q = this.query.trim().toLowerCase();
    if (!q) return this.suppliers;
    return this.suppliers.filter((s) => [s.name, s.documentNumber, s.contactName, s.city, s.code].some((v) => (v || '').toLowerCase().includes(q)));
  }

  load(): void {
    this.loading = true;
    this.supplierService.getSuppliers().subscribe((list) => { this.suppliers = list; this.loading = false; });
    this.payables.summary().subscribe({
      next: (s) => { this.balances = new Map(s.bySupplier.map((b) => [b.supplierId, { balance: b.balance, overdue: b.overdue }])); },
      error: () => undefined,
    });
  }

  balance(id: string): number { return this.balances.get(id)?.balance || 0; }
  overdue(id: string): number { return this.balances.get(id)?.overdue || 0; }

  async edit(s?: Supplier): Promise<void> {
    const v = (x: unknown) => esc(x ?? '');
    const field = (id: string, label: string, value: unknown, attrs = '') =>
      `<label for="${id}">${label}<input id="${id}" class="swal2-input" value="${v(value)}" ${attrs}></label>`;
    const res = await Swal.fire({
      customClass: { popup: 'io-swal' },
      title: s ? `Editar ${esc(s.name)}` : 'Nuevo proveedor',
      width: 620,
      html: `
        <div class="pf-form pf-grid">
          <div class="full">${field('su-name', 'Nombre o razón social *', s?.name, 'maxlength="150"')}</div>
          <div>
            <label for="su-dt">Tipo de documento
              <select id="su-dt" class="swal2-select">
                <option value="">—</option>${DOC_TYPES.map((d) => `<option ${s?.documentType === d ? 'selected' : ''}>${d}</option>`).join('')}
              </select>
            </label>
          </div>
          <div>${field('su-dn', 'Número', s?.documentNumber, 'maxlength="30"')}</div>
          <div>${field('su-cn', 'Contacto *', s?.contactName, 'maxlength="120"')}</div>
          <div>${field('su-ph', 'Teléfono', s?.contactPhone, 'maxlength="30" inputmode="tel"')}</div>
          <div>${field('su-em', 'Correo', s?.contactEmail, 'maxlength="120" type="email"')}</div>
          <div>${field('su-ci', 'Ciudad', s?.city, 'maxlength="100"')}</div>
          <div class="full">${field('su-ad', 'Dirección', s?.address, 'maxlength="200"')}</div>
          <div>${field('su-tm', 'Plazo para pagarle (días)', s?.paymentTermDays ?? 0, 'type="number" min="0" max="365" step="1"')}
            <p class="pf-note">0 = de contado. Se propone al registrar sus facturas.</p></div>
          <div>${field('su-no', 'Notas', s?.notes, 'maxlength="500"')}</div>
          ${this.withholdingsOn ? this.withholdingFields(s) : ''}
        </div>`,
      showCancelButton: true,
      confirmButtonText: s ? 'Guardar' : 'Crear proveedor',
      cancelButtonText: 'Cancelar',
      focusConfirm: false,
      showLoaderOnConfirm: true,
      allowOutsideClick: () => !Swal.isLoading(),
      preConfirm: async () => {
        const val = (id: string) => (document.getElementById(id) as HTMLInputElement).value.trim();
        const body: SupplierInput = {
          name: val('su-name'), contactName: val('su-cn'), documentType: val('su-dt'), documentNumber: val('su-dn'),
          contactPhone: val('su-ph'), contactEmail: val('su-em'), city: val('su-ci'), address: val('su-ad'),
          paymentTermDays: Number(val('su-tm') || 0), notes: val('su-no'),
        };
        if (this.withholdingsOn) {
          body.requiresSupportDoc = !!(document.getElementById('su-ds') as HTMLInputElement)?.checked;
          body.withholdingConceptIds = this.concepts.filter((c) => (document.getElementById(`su-wh-${c.id}`) as HTMLInputElement)?.checked).map((c) => c.id);
          const types = body.withholdingConceptIds.map((id) => this.concepts.find((c) => c.id === id)!.type);
          const dup = types.find((t, i) => types.indexOf(t) !== i);
          if (dup) return Swal.showValidationMessage(`Elige una sola ${WITHHOLDING_TYPE_LABEL[dup]} por proveedor.`);
        }
        if (!body.name) return Swal.showValidationMessage('Escribe el nombre del proveedor.');
        if (!body.contactName) return Swal.showValidationMessage('Escribe el nombre del contacto.');
        const t = body.paymentTermDays!;
        if (!Number.isInteger(t) || t < 0 || t > 365) return Swal.showValidationMessage('El plazo va de 0 a 365 días.');
        try {
          return await firstValueFrom(s ? this.supplierService.updateSupplier(s.id, body) : this.supplierService.createSupplier(body));
        } catch (err: any) {
          const msg = err?.error?.message;
          return Swal.showValidationMessage(Array.isArray(msg) ? msg.join(' ') : msg || 'No se pudo guardar el proveedor.');
        }
      },
    });
    if (!res.isConfirmed) return;
    Swal.fire({ customClass: { popup: 'io-swal' }, icon: 'success', title: s ? 'Proveedor actualizado' : 'Proveedor creado', timer: 1600, showConfirmButton: false });
    this.load();
  }

  /** Documento soporte y retenciones por defecto (en el diálogo del proveedor). */
  private withholdingFields(s?: Supplier): string {
    const chosen = new Set(s?.withholdingConceptIds || []);
    const list = this.concepts.length
      ? this.concepts.map((c) => `<label class="pf-check"><input type="checkbox" id="su-wh-${c.id}" ${chosen.has(c.id) ? 'checked' : ''}>
          <span>${esc(c.name)} <small>${esc(WITHHOLDING_TYPE_LABEL[c.type])} · ${c.effectiveRate !== null ? c.effectiveRate.toLocaleString('es-CO', { maximumFractionDigits: 4 }) + ' %' : 'falta en el período'}</small></span></label>`).join('')
      : '<p class="pf-note">Aún no tienes retenciones de compras: créalas en Configuración › Retenciones.</p>';
    return `
      <div class="full pf-form-head"><strong>Retenciones y documento soporte</strong></div>
      <label class="full pf-check"><input type="checkbox" id="su-ds" ${s?.requiresSupportDoc ? 'checked' : ''}>
        <span>No está obligado a facturar <small>(sus compras llevan documento soporte DS-00001)</small></span></label>
      <div class="full"><p class="pf-note">Retenciones que le practicas por defecto (se pueden cambiar en cada compra):</p>${list}</div>`;
  }

  async remove(s: Supplier): Promise<void> {
    const owes = this.balance(s.id);
    const res = await Swal.fire({
      customClass: { popup: 'io-swal io-swal-danger' },
      icon: 'warning',
      title: `Retirar ${esc(s.name)}`,
      html: owes > 0
        ? `Todavía le debes <strong>${this.money(owes)}</strong>. Sus facturas siguen en «Por pagar», pero ya no podrás registrarle compras.`
        : 'Ya no aparecerá para registrar compras. Su historial se conserva.',
      showCancelButton: true,
      confirmButtonText: 'Retirar',
      cancelButtonText: 'Cancelar',
    });
    if (!res.isConfirmed) return;
    this.supplierService.removeSupplier(s.id).subscribe({
      next: () => this.load(),
      error: (err) => Swal.fire('Error', err?.error?.message || 'No se pudo retirar el proveedor.', 'error'),
    });
  }

  money(n: number): string {
    return new Intl.NumberFormat('es-CO', { style: 'currency', currency: 'COP', minimumFractionDigits: 0 }).format(n || 0);
  }
}
