import { Component, Input, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import Swal from 'sweetalert2';
import { LoyaltyService, LoyaltySettings } from '../../shared/services/loyalty.service';

/**
 * Programa de puntos de fidelización (Configuración): cómo se ganan, cuánto
 * vale cada punto al redimirlo, desde cuántos se redimen y cuándo vencen.
 * Los puntos se redimen en la venta como un medio de pago más.
 */
@Component({
  selector: 'app-loyalty-settings',
  standalone: true,
  imports: [CommonModule, FormsModule],
  template: `
    <div class="ly">
      <p class="ly-help">
        Tus clientes registrados ganan puntos con cada compra y los usan para pagar sus próximas compras en <strong>Ventas</strong>.
        Los puntos redimidos se registran como un medio de pago («Puntos»): no cambian el precio ni el IVA de la venta, y no entran a la caja como efectivo.
      </p>
      <p class="ly-muted" *ngIf="loading">Cargando…</p>
      <form *ngIf="!loading && draft" (ngSubmit)="save()">
        <label class="ly-switch">
          <input type="checkbox" class="form-check-input" name="enabled" [(ngModel)]="draft.enabled" [disabled]="!isAdmin">
          <span><strong>Programa de puntos {{ draft.enabled ? 'activo' : 'inactivo' }}</strong>
            <small>{{ draft.enabled ? 'Las ventas a clientes registrados suman puntos.' : 'Actívalo para que las ventas empiecen a sumar puntos.' }}</small></span>
        </label>
        <div class="ly-grid">
          <label>Por cada<div class="ly-in"><span>$</span><input type="number" class="form-control form-control-sm" name="ppp" [(ngModel)]="draft.pesosPerPoint" min="1" step="100" [disabled]="!isAdmin" required></div><small>de compra, el cliente gana 1 punto</small></label>
          <label>Cada punto vale<div class="ly-in"><span>$</span><input type="number" class="form-control form-control-sm" name="pv" [(ngModel)]="draft.pointValue" min="0.01" step="1" [disabled]="!isAdmin" required></div><small>al usarlo para pagar</small></label>
          <label>Puntos extra por compra<input type="number" class="form-control form-control-sm" name="extra" [(ngModel)]="draft.pointsPerPurchase" min="0" step="1" [disabled]="!isAdmin"><small>0 = ninguno</small></label>
          <label>Se redimen desde<input type="number" class="form-control form-control-sm" name="min" [(ngModel)]="draft.minRedeem" min="1" step="1" [disabled]="!isAdmin" required><small>puntos</small></label>
          <label>Vencen si no compra en<input type="number" class="form-control form-control-sm" name="exp" [(ngModel)]="draft.expiryMonths" min="0" max="120" step="1" [disabled]="!isAdmin"><small>meses (0 = no vencen)</small></label>
        </div>
        <p class="ly-example" *ngIf="cashback !== null">
          Así queda: en una compra de <strong>{{ money(100000) }}</strong> el cliente gana <strong>{{ example }} puntos</strong>, que valen
          <strong>{{ money(example * (draft.pointValue || 0)) }}</strong>: le devuelves el <strong>{{ cashback }} %</strong> de lo que compra.
        </p>
        <div class="ly-actions" *ngIf="isAdmin">
          <button type="submit" class="btn btn-sm btn-primary" [disabled]="saving || !dirty">{{ saving ? 'Guardando…' : 'Guardar' }}</button>
        </div>
        <p class="ly-muted" *ngIf="!isAdmin">Solo un administrador puede cambiar el programa de puntos.</p>
      </form>
    </div>
  `,
  styles: [`
    .ly-help { font-size: 13px; color: #475569; margin: 0 0 12px; }
    .ly-muted { font-size: 12px; color: #64748b; margin: 6px 0 0; }
    .ly-switch { display: flex; gap: 10px; align-items: flex-start; padding: 10px 12px; border-radius: 10px; background: #fff8e6; border: 1px solid #fde3a7; margin-bottom: 12px; cursor: pointer; }
    .ly-switch input { margin-top: 3px; }
    .ly-switch span { display: flex; flex-direction: column; font-size: 13px; color: #78350f; }
    .ly-switch small { color: #92400e; }
    .ly-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(170px, 1fr)); gap: 12px; }
    .ly-grid label { display: flex; flex-direction: column; gap: 4px; font-size: 12.5px; font-weight: 600; color: #334155; margin: 0; }
    .ly-grid small { font-weight: 400; color: #64748b; font-size: 11.5px; }
    .ly-in { display: flex; align-items: center; gap: 4px; }
    .ly-in span { color: #64748b; font-weight: 400; }
    .ly-example { margin: 12px 0 0; padding: 8px 12px; border-radius: 8px; background: #f8fafc; font-size: 12.5px; color: #334155; }
    .ly-actions { display: flex; justify-content: flex-end; margin-top: 12px; }
  `],
})
export class LoyaltySettingsComponent implements OnInit {
  @Input() isAdmin = false;
  draft: LoyaltySettings | null = null;
  private orig = '';
  loading = true;
  saving = false;

  constructor(private loyalty: LoyaltyService) {}

  ngOnInit(): void {
    this.loyalty.settings(true).subscribe((s) => {
      this.loading = false;
      this.set(s || { enabled: false, pesosPerPoint: 1000, pointsPerPurchase: 0, pointValue: 10, minRedeem: 100, expiryMonths: 12, cashbackPercent: 1 });
    });
  }

  private set(s: LoyaltySettings): void {
    this.draft = { ...s };
    this.orig = this.key(s);
  }

  private key(s: LoyaltySettings): string {
    return JSON.stringify([!!s.enabled, +s.pesosPerPoint, +s.pointValue, +s.pointsPerPurchase, +s.minRedeem, +s.expiryMonths]);
  }

  get dirty(): boolean {
    return !!this.draft && this.key(this.draft) !== this.orig;
  }

  get example(): number {
    const d = this.draft;
    if (!d || !(d.pesosPerPoint > 0)) return 0;
    return Math.floor(100000 / d.pesosPerPoint) + (Number(d.pointsPerPurchase) || 0);
  }

  get cashback(): number | null {
    const d = this.draft;
    if (!d || !(d.pesosPerPoint > 0) || !(d.pointValue > 0)) return null;
    return Math.round((d.pointValue / d.pesosPerPoint) * 10000) / 100;
  }

  save(): void {
    if (!this.draft || this.saving) return;
    const d = this.draft;
    this.saving = true;
    this.loyalty.saveSettings({
      enabled: !!d.enabled, pesosPerPoint: Number(d.pesosPerPoint), pointValue: Number(d.pointValue),
      pointsPerPurchase: Math.floor(Number(d.pointsPerPurchase) || 0), minRedeem: Math.floor(Number(d.minRedeem) || 1), expiryMonths: Math.floor(Number(d.expiryMonths) || 0),
    }).subscribe({
      next: (s) => {
        this.saving = false;
        this.set(s);
        this.loyalty.settings(true).subscribe();
        Swal.fire({ toast: true, position: 'top-end', icon: 'success', timer: 2200, showConfirmButton: false, title: 'Programa de puntos guardado' });
      },
      error: (err) => { this.saving = false; Swal.fire({ customClass: { popup: 'io-swal' }, icon: 'error', title: 'No se pudo guardar', text: err?.error?.message || 'Intenta de nuevo.' }); },
    });
  }

  money(n: number): string {
    return new Intl.NumberFormat('es-CO', { style: 'currency', currency: 'COP', minimumFractionDigits: 0 }).format(Number(n) || 0);
  }
}
