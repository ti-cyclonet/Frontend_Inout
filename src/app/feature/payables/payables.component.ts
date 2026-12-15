import { Component, Input, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import Swal from 'sweetalert2';
import { firstValueFrom } from 'rxjs';
import {
  INVOICE_STATUS_LABELS, InvoiceFilter, PayablesService, PayablesSummary, PurchaseInvoice,
} from '../../shared/services/payables.service';
import { CashService } from '../../shared/services/cash.service';
import { decodeJwtPayload } from '../../shared/utils/jwt.util';
import { paySupplierInvoice } from '../../shared/utils/supplier-payment-dialog';
import { PANEL_KIT } from '../../shared/components/panel-kit/panel-kit.components';

/** 2026-12-15 → 15/12/2026, como en la tabla. */
const dmy = (d: string | null | undefined) => (d || '').slice(0, 10).split('-').reverse().join('/');
const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));

/**
 * Cuentas por pagar: lo que se le debe a cada proveedor por las facturas de
 * compra, lo vencido y lo que vence pronto; abonos y anulación de la compra.
 */
@Component({
  selector: 'app-payables',
  standalone: true,
  imports: [CommonModule, FormsModule, ...PANEL_KIT],
  template: `
  <div class="pp">
    <div class="pk" *ngIf="summary">
      <div class="pk-grid">
        <app-pk-kpi icon="receipt" tone="blue" label="Por pagar" [value]="money(summary.total)">
          <span>{{ summary.invoices }} factura(s) abiertas</span>
        </app-pk-kpi>
        <app-pk-kpi icon="exclamation-octagon" tone="rose" label="Vencido" [value]="money(summary.overdue)" [alert]="summary.overdue > 0">
          <span>{{ overdueCount }} factura(s)</span>
        </app-pk-kpi>
        <app-pk-kpi icon="hourglass-split" tone="orange" label="Vence en 7 días" [value]="money(summary.dueSoon)">
          <span>Para planear los pagos</span>
        </app-pk-kpi>
        <app-pk-kpi icon="truck" tone="violet" label="Proveedores con saldo" [value]="summary.bySupplier.length">
          <span *ngIf="summary.bySupplier[0] as top">Mayor: {{ top.name }}</span>
        </app-pk-kpi>
      </div>
    </div>

    <div class="pp-bar">
      <div class="pp-views" role="tablist" aria-label="Facturas de compra">
        <button type="button" role="tab" *ngFor="let f of filters" [class.active]="filter === f.key" [attr.aria-selected]="filter === f.key" (click)="setFilter(f.key)">{{ f.label }}</button>
      </div>
      <select class="form-select form-select-sm pp-supplier" (change)="setSupplier($any($event.target).value)" aria-label="Proveedor">
        <option value="" [selected]="!supplierId">Todos los proveedores</option>
        <option *ngFor="let s of supplierOptions" [value]="s.id" [selected]="s.id === supplierId">{{ s.name }}</option>
      </select>
      <button type="button" class="btn btn-outline-secondary btn-sm" (click)="refresh()">Actualizar</button>
    </div>

    <div class="pp-state" *ngIf="loading">Cargando facturas…</div>
    <div class="pp-state text-danger" *ngIf="error">{{ error }}</div>
    <div class="pp-state" *ngIf="!loading && !error && !invoices.length">
      {{ filter === 'open' ? 'No le debes nada a tus proveedores. 🎉' : 'No hay facturas en esta vista.' }}
      <small *ngIf="filter === 'open'">Las compras se registran en «Registro de Compras» con la factura del proveedor.</small>
    </div>

    <div class="pp-table-wrap" *ngIf="!loading && invoices.length">
      <table class="pp-table">
        <thead>
          <tr>
            <th>Compra</th><th>Proveedor</th><th>Factura</th><th>Fecha</th><th>Vence</th>
            <th class="num">Total</th><th class="num">Pagado</th><th class="num">Saldo</th><th></th>
          </tr>
        </thead>
        <tbody>
          <tr *ngFor="let i of invoices" [class.voided]="i.status === 'ANULADA'">
            <td class="code">{{ i.code }}</td>
            <td>{{ i.supplierName || '—' }}</td>
            <td>{{ i.supplierInvoiceNumber }}</td>
            <td>{{ i.date | date:'dd/MM/yyyy' }}</td>
            <td>
              <span>{{ i.dueDate | date:'dd/MM/yyyy' }}</span>
              <span class="chip" [ngClass]="chipClass(i)">{{ chipText(i) }}</span>
            </td>
            <td class="num">{{ money(i.total) }}</td>
            <td class="num">{{ money(i.paid) }}</td>
            <td class="num fw-bold">{{ i.status === 'ANULADA' ? '—' : money(i.balance) }}</td>
            <td class="actions">
              <button type="button" class="btn btn-success btn-sm" *ngIf="canOperate && i.balance > 0" (click)="pay(i)">Abonar</button>
              <button type="button" class="btn btn-outline-primary btn-sm" (click)="view(i)">Ver</button>
              <button type="button" class="btn btn-outline-danger btn-sm" *ngIf="isAdmin && i.status !== 'ANULADA' && i.paid === 0" (click)="voidInvoice(i)" title="Anula la compra y devuelve el inventario">Anular</button>
            </td>
          </tr>
        </tbody>
      </table>
    </div>
  </div>
  `,
  styles: [`
    .pp { padding: 1rem 1.25rem 2rem; }
    .pp-bar { display: flex; flex-wrap: wrap; gap: 0.6rem; align-items: center; margin: 0.25rem 0 0.75rem; }
    .pp-views { display: flex; gap: 0.25rem; background: #f3f4f6; border-radius: 8px; padding: 3px; }
    .pp-views button { border: 0; background: transparent; padding: 0.3rem 0.8rem; border-radius: 6px; font-size: 0.82rem; color: #4b5563; }
    .pp-views button.active { background: #fff; color: #0057B8; font-weight: 600; box-shadow: 0 1px 2px rgba(0,0,0,.08); }
    .pp-supplier { width: auto; min-width: 200px; }
    .pp-bar .btn { margin-left: auto; }
    .pp-state { padding: 2rem 1rem; text-align: center; color: #6b7280; display: flex; flex-direction: column; gap: 0.25rem; }
    .pp-table-wrap { overflow-x: auto; background: #fff; border: 1px solid #e5e7eb; border-radius: 10px; }
    .pp-table { width: 100%; border-collapse: collapse; font-size: 0.82rem; min-width: 860px; }
    .pp-table th { background: #f9fafb; color: #6b7280; font-weight: 600; text-align: left; padding: 0.55rem 0.6rem; border-bottom: 1px solid #e5e7eb; white-space: nowrap; }
    .pp-table td { padding: 0.5rem 0.6rem; border-bottom: 1px solid #f1f5f9; vertical-align: middle; }
    .pp-table .num { text-align: right; white-space: nowrap; }
    .pp-table .code { font-family: ui-monospace, monospace; color: #0057B8; white-space: nowrap; }
    .pp-table tr.voided td { color: #9ca3af; text-decoration: line-through; }
    .pp-table tr.voided td.actions, .pp-table tr.voided td .chip { text-decoration: none; }
    .actions { display: flex; gap: 0.3rem; justify-content: flex-end; white-space: nowrap; }
    .chip { display: inline-block; margin-left: 0.35rem; padding: 1px 7px; border-radius: 999px; font-size: 0.68rem; font-weight: 600; white-space: nowrap; }
    .chip.over { background: #fee2e2; color: #b91c1c; }
    .chip.soon { background: #ffedd5; color: #c2410c; }
    .chip.ok { background: #dcfce7; color: #15803d; }
    .chip.paid { background: #dbeafe; color: #1d4ed8; }
    .chip.void { background: #f3f4f6; color: #6b7280; }
    @media (max-width: 650px) {
      .pp { padding: 0.75rem 0.5rem 2rem; }
      .pp-supplier { flex: 1; min-width: 0; }
    }
  `],
})
export class PayablesComponent implements OnInit {
  /** Abre filtrado por un proveedor (desde la pestaña Proveedores). */
  @Input() set supplier(id: string | null | undefined) { this.supplierId = id || ''; if (this.ready) this.load(); }

  readonly filters: { key: InvoiceFilter; label: string }[] = [
    { key: 'open', label: 'Por pagar' }, { key: 'paid', label: 'Pagadas' }, { key: 'void', label: 'Anuladas' }, { key: 'all', label: 'Todas' },
  ];
  filter: InvoiceFilter = 'open';
  supplierId = '';
  invoices: PurchaseInvoice[] = [];
  summary: PayablesSummary | null = null;
  supplierOptions: { id: string; name: string }[] = [];
  loading = false;
  error = '';
  isAdmin = false;
  canOperate = false;
  private ready = false;

  constructor(private payables: PayablesService, private cash: CashService) {}

  ngOnInit(): void {
    const token = sessionStorage.getItem('token') || sessionStorage.getItem('authToken');
    const role = (token ? decodeJwtPayload(token)?.rol : '') || sessionStorage.getItem('user_rol') || '';
    this.isAdmin = ['adminInout', 'admin'].includes(role);
    this.canOperate = this.isAdmin || ['operatorInout', 'operator'].includes(role);
    this.ready = true;
    this.refresh();
  }

  /** Facturas vencidas de todos los proveedores (para el indicador). */
  overdueCount = 0;

  refresh(): void {
    this.payables.summary().subscribe({
      next: (s) => {
        this.summary = s;
        // Para el filtro: los proveedores con saldo y los que ya estaban en la lista
        const known = new Map(this.supplierOptions.map((o) => [o.id, o.name]));
        s.bySupplier.forEach((b) => known.set(b.supplierId, b.name));
        this.supplierOptions = [...known].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name));
      },
      error: () => { this.summary = null; },
    });
    this.payables.list('open').subscribe({ next: (l) => { this.overdueCount = l.filter((i) => i.aging === 'VENCIDA').length; }, error: () => undefined });
    this.load();
  }

  setSupplier(id: string): void {
    this.supplierId = id || '';
    this.load();
  }

  setFilter(f: InvoiceFilter): void {
    this.filter = f;
    this.load();
  }

  load(): void {
    this.loading = true;
    this.error = '';
    this.payables.list(this.filter, this.supplierId || undefined).subscribe({
      next: (list) => {
        this.invoices = list;
        this.loading = false;
        const known = new Map(this.supplierOptions.map((o) => [o.id, o.name]));
        list.forEach((i) => i.supplierName && known.set(i.supplierId, i.supplierName));
        this.supplierOptions = [...known].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name));
      },
      error: (err) => { this.loading = false; this.error = err?.error?.message || 'No se pudieron cargar las facturas.'; },
    });
  }

  async pay(i: PurchaseInvoice): Promise<void> {
    const done = await paySupplierInvoice(i, this.payables, this.cash);
    if (done) this.refresh();
  }

  async view(i: PurchaseInvoice): Promise<void> {
    let d;
    try {
      d = await firstValueFrom(this.payables.detail(i.id));
    } catch (err: any) {
      Swal.fire('Error', err?.error?.message || 'No se pudo abrir la factura.', 'error');
      return;
    }
    const lines = d.lines.map((l) => `<tr><td>${esc(l.materialName)}</td><td class="n">${l.quantity} ${esc(l.unit || '')}</td><td class="n">${this.money(l.unitPrice)}</td><td class="n">${this.money(l.subtotal)}</td></tr>`).join('');
    const pays = d.payments.length
      ? d.payments.map((p) => `<tr><td>${esc(p.code)}</td><td>${esc(dmy(p.date))}</td><td>${esc(p.methodName || p.method)}${p.reference ? ` · ${esc(p.reference)}` : ''}${p.fromCash ? ' · <em>de la caja</em>' : ''}</td><td class="n">${this.money(p.amount)}</td></tr>`).join('')
      : '<tr><td colspan="4" style="color:#9ca3af">Sin abonos</td></tr>';
    const row = (label: string, v: number, strong = false) => v || strong ? `<tr><td>${label}</td><td class="n">${strong ? `<strong>${this.money(v)}</strong>` : this.money(v)}</td></tr>` : '';
    Swal.fire({
      title: `${esc(d.code)} · ${esc(d.supplierName)}`,
      width: 720,
      html: `
        <style>.pv{font-size:13px;text-align:left}.pv table{width:100%;border-collapse:collapse;margin:4px 0 12px}.pv td,.pv th{padding:4px 6px;border-bottom:1px solid #f1f5f9}.pv th{color:#6b7280;font-weight:600;text-align:left}.pv .n{text-align:right;white-space:nowrap}.pv h4{font-size:13px;margin:10px 0 2px;color:#374151}</style>
        <div class="pv">
          <p style="margin:0 0 6px;color:#6b7280">Factura <strong style="color:#111827">${esc(d.supplierInvoiceNumber)}</strong> del ${esc(dmy(d.date))} · plazo ${d.paymentTermDays} día(s) · vence ${esc(dmy(d.dueDate))} · <strong>${INVOICE_STATUS_LABELS[d.status]}</strong></p>
          ${d.status === 'ANULADA' ? `<p style="color:#b91c1c;margin:0 0 6px">Anulada por ${esc(d.voidedByEmail)}: ${esc(d.voidReason)}</p>` : ''}
          <h4>Materiales</h4>
          <table><thead><tr><th>Material</th><th class="n">Cantidad</th><th class="n">V. unitario</th><th class="n">Subtotal</th></tr></thead><tbody>${lines}</tbody></table>
          <table style="width:auto;margin-left:auto">${row('Subtotal', d.subtotal, true)}${row('Descuento', -d.discount)}${row('IVA', d.tax)}${row('Otros cargos', d.charges)}${row('Total', d.total, true)}${row('Pagado', d.paid, true)}</table>
          <h4>Abonos</h4>
          <table><tbody>${pays}</tbody></table>
          ${d.notes ? `<p style="color:#6b7280">Nota: ${esc(d.notes)}</p>` : ''}
        </div>`,
      confirmButtonText: 'Cerrar',
      confirmButtonColor: '#0066CC',
    });
  }

  async voidInvoice(i: PurchaseInvoice): Promise<void> {
    const res = await Swal.fire({
      icon: 'warning',
      title: `Anular ${esc(i.code)}`,
      html: `Se anula la compra de <strong>${esc(i.supplierName)}</strong> (factura ${esc(i.supplierInvoiceNumber)}): sale del inventario lo que entró y el costo promedio vuelve a como estaba. Queda la salida en el Kardex.`,
      input: 'text',
      inputLabel: 'Motivo',
      inputPlaceholder: 'Ej.: se registró dos veces',
      inputAttributes: { maxlength: '300' },
      showCancelButton: true,
      confirmButtonText: 'Anular compra',
      cancelButtonText: 'Cancelar',
      confirmButtonColor: '#dc2626',
      showLoaderOnConfirm: true,
      allowOutsideClick: () => !Swal.isLoading(),
      preConfirm: async (reason: string) => {
        if (!reason?.trim()) return Swal.showValidationMessage('Escribe el motivo.');
        try {
          return await firstValueFrom(this.payables.void(i.id, reason.trim()));
        } catch (err: any) {
          const msg = err?.error?.message;
          return Swal.showValidationMessage(Array.isArray(msg) ? msg.join(' ') : msg || 'No se pudo anular.');
        }
      },
    });
    if (!res.isConfirmed) return;
    Swal.fire({ icon: 'success', title: 'Compra anulada', text: 'El inventario y el costo volvieron a como estaban.', timer: 2400, showConfirmButton: false });
    this.refresh();
  }

  chipClass(i: PurchaseInvoice): string {
    if (i.status === 'ANULADA') return 'void';
    if (i.status === 'PAGADA') return 'paid';
    return i.aging === 'VENCIDA' ? 'over' : i.aging === 'VENCE_PRONTO' ? 'soon' : 'ok';
  }

  chipText(i: PurchaseInvoice): string {
    if (i.status === 'ANULADA') return 'Anulada';
    if (i.status === 'PAGADA') return 'Pagada';
    const d = i.daysToDue ?? 0;
    if (d < 0) return `Vencida hace ${-d} d`;
    if (d === 0) return 'Vence hoy';
    return d === 1 ? 'Vence mañana' : `En ${d} días`;
  }

  money(n: number): string {
    return new Intl.NumberFormat('es-CO', { style: 'currency', currency: 'COP', minimumFractionDigits: 0 }).format(n || 0);
  }
}
