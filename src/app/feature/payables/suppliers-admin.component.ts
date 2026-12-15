import { Component, EventEmitter, OnInit, Output } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import Swal from 'sweetalert2';
import { firstValueFrom } from 'rxjs';
import { Supplier } from '../../shared/models/supplier.model';
import { SupplierInput, SupplierService } from '../../shared/services/supplier.service';
import { PayablesService } from '../../shared/services/payables.service';
import { decodeJwtPayload } from '../../shared/utils/jwt.util';

const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
const DOC_TYPES = ['NIT', 'CC', 'CE', 'PASAPORTE', 'OTRO'];

/** Proveedores: datos de contacto, plazo de pago y lo que se les debe. */
@Component({
  selector: 'app-suppliers-admin',
  standalone: true,
  imports: [CommonModule, FormsModule],
  template: `
  <div class="sa">
    <div class="sa-bar">
      <input type="search" class="form-control form-control-sm sa-search" [(ngModel)]="query" placeholder="Buscar por nombre, NIT, contacto o ciudad…" aria-label="Buscar proveedor">
      <button type="button" class="btn btn-primary btn-sm" *ngIf="canOperate" (click)="edit()">+ Proveedor</button>
    </div>

    <div class="sa-state" *ngIf="loading">Cargando proveedores…</div>
    <div class="sa-state" *ngIf="!loading && !suppliers.length">Aún no tienes proveedores. Créalos aquí o al registrar una compra.</div>

    <div class="sa-table-wrap" *ngIf="!loading && suppliers.length">
      <table class="sa-table">
        <thead>
          <tr><th>Código</th><th>Proveedor</th><th>Documento</th><th>Contacto</th><th>Ciudad</th><th class="num">Plazo</th><th class="num">Le debes</th><th></th></tr>
        </thead>
        <tbody>
          <tr *ngFor="let s of filtered">
            <td class="code">{{ s.code || '—' }}</td>
            <td><strong>{{ s.name }}</strong></td>
            <td>{{ s.documentNumber ? (s.documentType || '') + ' ' + s.documentNumber : '—' }}</td>
            <td>{{ s.contactName }}<small *ngIf="s.contactPhone"> · {{ s.contactPhone }}</small></td>
            <td>{{ s.city || '—' }}</td>
            <td class="num">{{ s.paymentTermDays ? s.paymentTermDays + ' días' : 'Contado' }}</td>
            <td class="num">
              <a href="javascript:void(0)" *ngIf="balance(s.id) > 0; else zero" (click)="openPayables.emit(s.id)" [class.text-danger]="overdue(s.id) > 0" title="Ver sus facturas por pagar">{{ money(balance(s.id)) }}</a>
              <ng-template #zero><span class="muted">—</span></ng-template>
            </td>
            <td class="actions">
              <button type="button" class="btn btn-outline-primary btn-sm" *ngIf="canOperate" (click)="edit(s)">Editar</button>
              <button type="button" class="btn btn-outline-danger btn-sm" *ngIf="isAdmin" (click)="remove(s)">Retirar</button>
            </td>
          </tr>
        </tbody>
      </table>
    </div>
  </div>
  `,
  styles: [`
    .sa { padding: 1rem 1.25rem 2rem; }
    .sa-bar { display: flex; gap: 0.6rem; align-items: center; margin-bottom: 0.75rem; }
    .sa-search { max-width: 380px; }
    .sa-bar .btn { margin-left: auto; }
    .sa-state { padding: 2rem 1rem; text-align: center; color: #6b7280; }
    .sa-table-wrap { overflow-x: auto; background: #fff; border: 1px solid #e5e7eb; border-radius: 10px; }
    .sa-table { width: 100%; border-collapse: collapse; font-size: 0.82rem; min-width: 820px; }
    .sa-table th { background: #f9fafb; color: #6b7280; font-weight: 600; text-align: left; padding: 0.55rem 0.6rem; border-bottom: 1px solid #e5e7eb; white-space: nowrap; }
    .sa-table td { padding: 0.5rem 0.6rem; border-bottom: 1px solid #f1f5f9; vertical-align: middle; }
    .sa-table small { color: #6b7280; }
    .num { text-align: right; white-space: nowrap; }
    .code { font-family: ui-monospace, monospace; color: #0057B8; white-space: nowrap; }
    .muted { color: #9ca3af; }
    .actions { display: flex; gap: 0.3rem; justify-content: flex-end; white-space: nowrap; }
    @media (max-width: 650px) { .sa { padding: 0.75rem 0.5rem 2rem; } }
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

  constructor(private supplierService: SupplierService, private payables: PayablesService) {}

  ngOnInit(): void {
    const token = sessionStorage.getItem('token') || sessionStorage.getItem('authToken');
    const role = (token ? decodeJwtPayload(token)?.rol : '') || sessionStorage.getItem('user_rol') || '';
    this.isAdmin = ['adminInout', 'admin'].includes(role);
    this.canOperate = this.isAdmin || ['operatorInout', 'operator'].includes(role);
    this.load();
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
      `<label for="${id}" style="font-weight:600;font-size:12px;display:block;margin-top:8px">${label}</label>`
      + `<input id="${id}" class="swal2-input" style="margin:3px 0 0;width:100%;height:2.3em;font-size:14px" value="${v(value)}" ${attrs}>`;
    const res = await Swal.fire({
      title: s ? `Editar ${esc(s.name)}` : 'Nuevo proveedor',
      width: 620,
      html: `
        <div style="text-align:left;display:grid;grid-template-columns:1fr 1fr;gap:0 12px">
          <div style="grid-column:1/-1">${field('su-name', 'Nombre o razón social *', s?.name, 'maxlength="150"')}</div>
          <div>
            <label for="su-dt" style="font-weight:600;font-size:12px;display:block;margin-top:8px">Tipo de documento</label>
            <select id="su-dt" class="swal2-select" style="margin:3px 0 0;width:100%;font-size:14px">
              <option value="">—</option>${DOC_TYPES.map((d) => `<option ${s?.documentType === d ? 'selected' : ''}>${d}</option>`).join('')}
            </select>
          </div>
          <div>${field('su-dn', 'Número', s?.documentNumber, 'maxlength="30"')}</div>
          <div>${field('su-cn', 'Contacto *', s?.contactName, 'maxlength="120"')}</div>
          <div>${field('su-ph', 'Teléfono', s?.contactPhone, 'maxlength="30" inputmode="tel"')}</div>
          <div>${field('su-em', 'Correo', s?.contactEmail, 'maxlength="120" type="email"')}</div>
          <div>${field('su-ci', 'Ciudad', s?.city, 'maxlength="100"')}</div>
          <div style="grid-column:1/-1">${field('su-ad', 'Dirección', s?.address, 'maxlength="200"')}</div>
          <div>${field('su-tm', 'Plazo para pagarle (días)', s?.paymentTermDays ?? 0, 'type="number" min="0" max="365" step="1"')}
            <small style="color:#6b7280;font-size:11px">0 = de contado. Se propone al registrar sus facturas.</small></div>
          <div>${field('su-no', 'Notas', s?.notes, 'maxlength="500"')}</div>
        </div>`,
      showCancelButton: true,
      confirmButtonText: s ? 'Guardar' : 'Crear proveedor',
      cancelButtonText: 'Cancelar',
      confirmButtonColor: '#0066CC',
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
    Swal.fire({ icon: 'success', title: s ? 'Proveedor actualizado' : 'Proveedor creado', timer: 1600, showConfirmButton: false });
    this.load();
  }

  async remove(s: Supplier): Promise<void> {
    const owes = this.balance(s.id);
    const res = await Swal.fire({
      icon: 'warning',
      title: `Retirar ${esc(s.name)}`,
      html: owes > 0
        ? `Todavía le debes <strong>${this.money(owes)}</strong>. Sus facturas siguen en «Por pagar», pero ya no podrás registrarle compras.`
        : 'Ya no aparecerá para registrar compras. Su historial se conserva.',
      showCancelButton: true,
      confirmButtonText: 'Retirar',
      cancelButtonText: 'Cancelar',
      confirmButtonColor: '#dc2626',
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
