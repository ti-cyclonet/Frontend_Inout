import { Component, Input, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import Swal from 'sweetalert2';
import { CashService, PaymentMethodConfig } from '../../shared/services/cash.service';
import { PAYMENT_METHODS } from '../../shared/services/credit.service';

interface Row extends PaymentMethodConfig { draft: { name: string; kind: string; requiresReference: boolean; commissionPercent: number }; saving?: boolean }

/**
 * Medios de pago del negocio (Configuración). Cada medio tiene un tipo base
 * (lo que entiende la factura electrónica), si pide el número de aprobación
 * al cobrar y la comisión que cobra el banco o la plataforma, que la caja
 * descuenta como comisión estimada. No se borran: se desactivan.
 */
@Component({
  selector: 'app-payment-methods-settings',
  standalone: true,
  imports: [CommonModule, FormsModule],
  template: `
    <div class="pm">
      <p class="pm-help">
        Así cobras en <strong>Ventas</strong>, <strong>Pedidos</strong> y <strong>Cartera</strong>. Crea uno por cada datáfono, cuenta o billetera
        (ej. «Datáfono Bancolombia», «Nequi del negocio») para que el cierre de caja te diga cuánto entró por cada uno y cuánto te cobran de comisión.
      </p>
      <p class="pm-muted" *ngIf="loading">Cargando…</p>

      <div class="pm-table" *ngIf="!loading" role="table" aria-label="Medios de pago">
        <div class="pm-row pm-head" role="row">
          <span role="columnheader">Nombre</span>
          <span role="columnheader">Tipo</span>
          <span role="columnheader">Pide n.º de aprobación</span>
          <span role="columnheader">Comisión %</span>
          <span role="columnheader">Estado</span>
          <span role="columnheader"><span class="visually-hidden">Acciones</span></span>
        </div>
        <div class="pm-row" role="row" *ngFor="let r of rows" [class.pm-off]="!r.active">
          <span role="cell"><input class="form-control form-control-sm" [(ngModel)]="r.draft.name" [disabled]="!isAdmin" maxlength="60" [attr.aria-label]="'Nombre de ' + r.name"></span>
          <span role="cell">
            <select class="form-select form-select-sm" [(ngModel)]="r.draft.kind" [disabled]="!isAdmin" [attr.aria-label]="'Tipo de ' + r.name">
              <option *ngFor="let k of kinds" [value]="k.value">{{ k.label }}</option>
            </select>
          </span>
          <span role="cell" class="pm-center">
            <input type="checkbox" class="form-check-input" [(ngModel)]="r.draft.requiresReference" [disabled]="!isAdmin || r.draft.kind === 'EFECTIVO'" [attr.aria-label]="r.name + ' pide número de aprobación'">
          </span>
          <span role="cell"><input type="number" class="form-control form-control-sm" min="0" max="30" step="0.01" [(ngModel)]="r.draft.commissionPercent" [disabled]="!isAdmin || r.draft.kind === 'EFECTIVO'" [attr.aria-label]="'Comisión de ' + r.name"></span>
          <span role="cell">
            <span class="pm-badge" [class.pm-badge-on]="r.active">{{ r.active ? 'Activo' : 'Inactivo' }}</span>
          </span>
          <span role="cell" class="pm-actions" *ngIf="isAdmin">
            <button type="button" class="btn btn-sm btn-primary" *ngIf="dirty(r)" [disabled]="r.saving" (click)="save(r)">Guardar</button>
            <button type="button" class="btn btn-sm btn-link" [disabled]="r.saving" (click)="toggle(r)">{{ r.active ? 'Desactivar' : 'Activar' }}</button>
          </span>
        </div>
      </div>

      <form class="pm-new" *ngIf="!loading && isAdmin" (ngSubmit)="create()">
        <h4 class="pm-title">Agregar medio de pago</h4>
        <div class="pm-new-grid">
          <label>Nombre<input class="form-control form-control-sm" name="nName" [(ngModel)]="newName" maxlength="60" placeholder="Ej. Datáfono Bancolombia" required></label>
          <label>Tipo
            <select class="form-select form-select-sm" name="nKind" [(ngModel)]="newKind">
              <option *ngFor="let k of kinds" [value]="k.value">{{ k.label }}</option>
            </select>
          </label>
          <label>Comisión %<input type="number" class="form-control form-control-sm" name="nCom" [(ngModel)]="newCommission" min="0" max="30" step="0.01" [disabled]="newKind === 'EFECTIVO'"></label>
          <label class="pm-check"><input type="checkbox" class="form-check-input" name="nRef" [(ngModel)]="newRequiresRef" [disabled]="newKind === 'EFECTIVO'"> Pide n.º de aprobación</label>
          <button type="submit" class="btn btn-sm btn-primary" [disabled]="creating || !newName.trim()">Agregar</button>
        </div>
        <p class="pm-muted">El <strong>tipo</strong> es lo que va en la factura electrónica. La <strong>comisión</strong> es el % que te descuenta el banco o la plataforma: el cierre de caja te muestra cuánto suma.</p>
      </form>
      <p class="pm-muted" *ngIf="!isAdmin && !loading">Solo un administrador puede cambiar los medios de pago.</p>
    </div>
  `,
  styles: [`
    .pm-help { font-size: 13px; color: #475569; margin: 0 0 12px; }
    .pm-muted { font-size: 12px; color: #64748b; margin: 6px 0 0; }
    .pm-table { border: 1px solid #e2e8f0; border-radius: 10px; overflow: hidden; }
    .pm-row { display: grid; grid-template-columns: minmax(140px, 1.6fr) minmax(145px, 1.3fr) 100px 95px 80px minmax(140px, auto); gap: 8px; align-items: center; padding: 8px 10px; border-top: 1px solid #f1f5f9; }
    .pm-head { border-top: 0; background: #f8fafc; font-size: 12px; font-weight: 600; color: #475569; }
    .pm-off { background: #fafafa; }
    .pm-off input, .pm-off select { color: #94a3b8; }
    .pm-center { text-align: center; }
    .pm-actions { display: flex; gap: 4px; justify-content: flex-end; }
    .pm-badge { font-size: 11px; padding: 2px 8px; border-radius: 999px; background: #f1f5f9; color: #64748b; }
    .pm-badge-on { background: #dcfce7; color: #166534; }
    .pm-new { margin-top: 16px; padding: 12px; border: 1px dashed #cbd5e1; border-radius: 10px; }
    .pm-title { font-size: 14px; font-weight: 600; margin: 0 0 8px; }
    .pm-new-grid { display: grid; grid-template-columns: 2fr 1.3fr 110px auto auto; gap: 10px; align-items: end; }
    .pm-new-grid label { font-size: 12px; color: #475569; display: flex; flex-direction: column; gap: 4px; }
    .pm-new-grid .pm-check { flex-direction: row; align-items: center; gap: 6px; padding-bottom: 6px; }
    @media (max-width: 768px) {
      .pm-head { display: none; }
      .pm-row { grid-template-columns: 1fr 1fr; }
      .pm-new-grid { grid-template-columns: 1fr 1fr; }
    }
  `],
})
export class PaymentMethodsSettingsComponent implements OnInit {
  @Input() isAdmin = false;

  readonly kinds = PAYMENT_METHODS;
  rows: Row[] = [];
  loading = true;
  creating = false;
  newName = '';
  newKind = 'TARJETA';
  newCommission: number | null = null;
  newRequiresRef = true;

  constructor(private cash: CashService) {}

  ngOnInit(): void {
    this.load();
  }

  private load(): void {
    this.loading = true;
    this.cash.listMethods().subscribe({
      next: (list) => {
        this.rows = list.map((m) => ({ ...m, draft: { name: m.name, kind: m.kind, requiresReference: m.requiresReference, commissionPercent: Number(m.commissionPercent) || 0 } }));
        this.loading = false;
      },
      error: () => { this.loading = false; this.rows = []; },
    });
  }

  dirty(r: Row): boolean {
    return r.draft.name.trim() !== r.name || r.draft.kind !== r.kind || r.draft.requiresReference !== r.requiresReference
      || Number(r.draft.commissionPercent || 0) !== Number(r.commissionPercent || 0);
  }

  save(r: Row): void {
    if (!r.draft.name.trim()) { Swal.fire({ customClass: { popup: 'io-swal' }, icon: 'warning', title: 'Falta el nombre' }); return; }
    const cash = r.draft.kind === 'EFECTIVO';
    this.patch(r, {
      name: r.draft.name.trim(),
      kind: r.draft.kind,
      requiresReference: cash ? false : r.draft.requiresReference,
      commissionPercent: cash ? 0 : Number(r.draft.commissionPercent) || 0,
    });
  }

  toggle(r: Row): void {
    this.patch(r, { active: !r.active });
  }

  private patch(r: Row, body: Partial<PaymentMethodConfig>): void {
    r.saving = true;
    this.cash.updateMethod(r.id, body).subscribe({
      next: () => { r.saving = false; this.load(); },
      error: (e) => { r.saving = false; this.fail(e); },
    });
  }

  create(): void {
    if (!this.newName.trim()) return;
    const cash = this.newKind === 'EFECTIVO';
    this.creating = true;
    this.cash.createMethod({
      name: this.newName.trim(),
      kind: this.newKind,
      requiresReference: cash ? false : this.newRequiresRef,
      commissionPercent: cash ? 0 : Number(this.newCommission) || 0,
    }).subscribe({
      next: () => {
        this.creating = false;
        this.newName = '';
        this.newCommission = null;
        this.load();
      },
      error: (e) => { this.creating = false; this.fail(e); },
    });
  }

  private fail(e: any): void {
    const msg = e?.error?.message;
    Swal.fire({ customClass: { popup: 'io-swal' }, icon: 'error', title: 'No se pudo guardar', text: Array.isArray(msg) ? msg.join(' ') : msg || 'Intenta de nuevo.' });
  }
}
