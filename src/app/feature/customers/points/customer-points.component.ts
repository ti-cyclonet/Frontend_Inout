import { PointsPipe } from '../../../shared/pipes/points.pipe';
import { Component, EventEmitter, Input, OnInit, Output } from '@angular/core';
import { CommonModule } from '@angular/common';
import Swal from 'sweetalert2';
import { CustomerPoints, LoyaltyService, MOVEMENT_LABELS } from '../../../shared/services/loyalty.service';

/** Puntos de un cliente: saldo, vencimiento, historial y ajuste manual (administrador). */
@Component({
  selector: 'app-customer-points',
  standalone: true,
  imports: [PointsPipe, CommonModule],
  template: `
  <div class="cp-backdrop" (click)="close.emit()"></div>
  <section class="cp" role="dialog" aria-modal="true" [attr.aria-label]="'Puntos de ' + name">
    <header class="cp-head">
      <div><h3>{{ name }}</h3><small>Puntos de fidelización</small></div>
      <button type="button" class="cp-x" (click)="close.emit()" aria-label="Cerrar">×</button>
    </header>
    <div class="cp-state" *ngIf="loading">Cargando…</div>
    <div class="cp-state text-danger" *ngIf="error">{{ error }}</div>
    <ng-container *ngIf="!loading && data as d">
      <p class="cp-off" *ngIf="!d.enabled">El programa de puntos está inactivo. Actívalo en Configuración › Puntos de fidelización.</p>
      <div class="cp-kpis">
        <div class="cp-bal"><span>Saldo</span><strong>{{ d.balance | pts }} pts</strong><small>{{ money(d.value) }}</small></div>
        <div><span>Ganados</span><strong>{{ d.earnedTotal | pts }}</strong></div>
        <div><span>Redimidos</span><strong>{{ d.redeemedTotal | pts }}</strong></div>
        <div><span>Vencen</span><strong>{{ d.expiresAt ? (d.expiresAt | date:'dd/MM/yyyy') : '—' }}</strong><small *ngIf="d.expiresAt">si no vuelve a comprar</small></div>
      </div>
      <div class="cp-actions" *ngIf="isAdmin">
        <button type="button" class="btn btn-sm btn-outline-primary" (click)="adjust()">Ajustar saldo</button>
      </div>
      <h4>Historial</h4>
      <div class="cp-state" *ngIf="!d.movements.length">Aún no tiene movimientos de puntos.</div>
      <table class="cp-table" *ngIf="d.movements.length">
        <thead><tr><th>Fecha</th><th>Movimiento</th><th>Detalle</th><th class="num">Puntos</th><th class="num">Saldo</th></tr></thead>
        <tbody>
          <tr *ngFor="let m of d.movements">
            <td>{{ m.createdAt | date:'dd/MM/yy HH:mm' }}</td>
            <td>{{ label(m.type) }}</td>
            <td class="cp-det">{{ m.notes || m.documentCode || '' }}<small *ngIf="m.type === 'ADJUST' && m.createdBy"> · {{ m.createdBy }}</small><small *ngIf="m.value"> · {{ money(m.value) }}</small></td>
            <td class="num" [class.pos]="m.points > 0" [class.neg]="m.points < 0">{{ m.points > 0 ? '+' : '' }}{{ m.points | pts }}</td>
            <td class="num">{{ m.balanceAfter | pts }}</td>
          </tr>
        </tbody>
      </table>
    </ng-container>
  </section>
  `,
  styles: [`
    .cp-backdrop { position: fixed; inset: 0; background: rgba(15,23,42,.45); z-index: 1050; }
    .cp { position: fixed; z-index: 1051; top: 50%; left: 50%; transform: translate(-50%, -50%); width: min(760px, 94vw); max-height: 88vh; overflow: auto; background: #fff; border-radius: 14px; box-shadow: 0 20px 50px rgba(0,0,0,.25); padding: 1rem 1.2rem 1.2rem; }
    .cp-head { display: flex; justify-content: space-between; align-items: flex-start; margin-bottom: .75rem; }
    .cp-head h3 { margin: 0; font-size: 1.1rem; font-weight: 700; }
    .cp-head small { color: #6b7280; }
    .cp-x { border: 0; background: none; font-size: 1.6rem; line-height: 1; color: #6b7280; }
    .cp-off { font-size: .82rem; background: #fffbeb; color: #92400e; padding: .5rem .7rem; border-radius: 8px; }
    .cp-kpis { display: grid; grid-template-columns: repeat(4, 1fr); gap: .5rem; }
    .cp-kpis > div { border: 1px solid #e5e7eb; border-radius: 10px; padding: .5rem .7rem; display: flex; flex-direction: column; }
    .cp-kpis span { font-size: .72rem; color: #6b7280; }
    .cp-kpis strong { font-size: 1.05rem; color: #111827; }
    .cp-kpis small { font-size: .72rem; color: #6b7280; }
    .cp-bal { background: #fff8e6; border-color: #fde3a7 !important; }
    .cp-bal strong { color: #b45309; }
    .cp-actions { display: flex; justify-content: flex-end; margin: .6rem 0 0; }
    h4 { font-size: .9rem; font-weight: 700; margin: .9rem 0 .4rem; }
    .cp-state { padding: 1rem; text-align: center; color: #6b7280; font-size: .85rem; }
    .cp-table { width: 100%; border-collapse: collapse; font-size: .8rem; }
    .cp-table th { text-align: left; color: #6b7280; font-weight: 600; padding: .4rem; border-bottom: 1px solid #e5e7eb; }
    .cp-table td { padding: .4rem; border-bottom: 1px solid #f1f5f9; }
    .cp-table .num { text-align: right; white-space: nowrap; }
    .cp-det small { color: #6b7280; }
    .pos { color: #059669; font-weight: 700; }
    .neg { color: #b91c1c; font-weight: 700; }
    @media (max-width: 600px) { .cp-kpis { grid-template-columns: 1fr 1fr; } }
  `],
})
export class CustomerPointsComponent implements OnInit {
  @Input() customerId = '';
  @Input() name = '';
  @Input() isAdmin = false;
  @Output() close = new EventEmitter<void>();
  @Output() changed = new EventEmitter<number>();

  data: CustomerPoints | null = null;
  loading = true;
  error = '';

  constructor(private loyalty: LoyaltyService) {}

  ngOnInit(): void { this.load(); }

  load(): void {
    this.loading = true;
    this.error = '';
    this.loyalty.customer(this.customerId).subscribe({
      next: (d) => { this.data = d; this.loading = false; },
      error: (e) => { this.loading = false; this.error = e?.error?.message || 'No se pudieron cargar los puntos.'; },
    });
  }

  async adjust(): Promise<void> {
    const r = await Swal.fire({
      title: 'Ajustar puntos',
      html: `<p style="font-size:14px;margin:0 0 8px">Saldo actual: <b>${this.data?.balance ?? 0} puntos</b>. Escribe un número positivo para sumar o negativo para quitar.</p>
        <input id="cp-pts" type="number" step="1" class="swal2-input" placeholder="Ej. 50 o -20" style="margin:6px auto">
        <input id="cp-why" type="text" maxlength="250" class="swal2-input" placeholder="Motivo (obligatorio)" style="margin:6px auto">`,
      showCancelButton: true, confirmButtonText: 'Guardar', cancelButtonText: 'Cancelar', focusConfirm: false,
      preConfirm: () => {
        const pts = Number((document.getElementById('cp-pts') as HTMLInputElement).value);
        const why = (document.getElementById('cp-why') as HTMLInputElement).value.trim();
        if (!Number.isInteger(pts) || pts === 0) { Swal.showValidationMessage('Escribe un número entero distinto de cero.'); return false; }
        if (!why) { Swal.showValidationMessage('Escribe el motivo del ajuste.'); return false; }
        return { pts, why };
      },
    });
    if (!r.isConfirmed || !r.value) return;
    this.loyalty.adjust(this.customerId, r.value.pts, r.value.why, this.name).subscribe({
      next: (res) => {
        Swal.fire({ toast: true, position: 'top-end', icon: 'success', timer: 2200, showConfirmButton: false, title: `Saldo: ${res.balance} puntos` });
        this.changed.emit(res.balance);
        this.load();
      },
      error: (e) => Swal.fire({ icon: 'error', title: 'No se pudo ajustar', text: e?.error?.message || 'Intenta de nuevo.' }),
    });
  }

  label(t: string): string { return (MOVEMENT_LABELS as any)[t] || t; }

  money(n: number): string {
    return new Intl.NumberFormat('es-CO', { style: 'currency', currency: 'COP', minimumFractionDigits: 0 }).format(Number(n) || 0);
  }
}
