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
  <section class="cp io-form" role="dialog" aria-modal="true" [attr.aria-label]="'Puntos de ' + name">
    <header class="cp-head">
      <div><h3>{{ name }}</h3><small>Puntos de fidelización</small></div>
      <button type="button" class="cp-x" (click)="close.emit()" aria-label="Cerrar">×</button>
    </header>
    <div class="io-empty" *ngIf="loading">Cargando…</div>
    <div class="io-note danger" *ngIf="error">{{ error }}</div>
    <ng-container *ngIf="!loading && data as d">
      <p class="io-note warn" *ngIf="!d.enabled">El programa de puntos está inactivo. Actívalo en Configuración › Puntos de fidelización.</p>
      <div class="cp-kpis">
        <div class="cp-bal"><span>Saldo</span><strong>{{ d.balance | pts }} pts</strong><small>{{ money(d.value) }}</small></div>
        <div><span>Ganados</span><strong>{{ d.earnedTotal | pts }}</strong></div>
        <div><span>Redimidos</span><strong>{{ d.redeemedTotal | pts }}</strong></div>
        <div><span>Vencen</span><strong>{{ d.expiresAt ? (d.expiresAt | date:'dd/MM/yyyy') : '—' }}</strong><small *ngIf="d.expiresAt">si no vuelve a comprar</small></div>
      </div>
      <div class="cp-hist-head">
        <h4>Historial</h4>
        <button type="button" class="btn btn-sm btn-outline-primary" *ngIf="isAdmin" (click)="adjust()">Ajustar saldo</button>
      </div>
      <div class="io-empty" *ngIf="!d.movements.length"><span class="io-empty-icon" aria-hidden="true">★</span><strong>Aún no tiene movimientos de puntos</strong><small>Los puntos se suman con cada venta a este cliente.</small></div>
      <div class="io-table-wrap" *ngIf="d.movements.length"><table class="io-table">
        <thead><tr><th>Fecha</th><th>Movimiento</th><th>Detalle</th><th class="num">Puntos</th><th class="num">Saldo</th></tr></thead>
        <tbody>
          <tr *ngFor="let m of d.movements">
            <td>{{ m.createdAt | date:'dd/MM/yy HH:mm' }}</td>
            <td><span class="io-tag" [class.ok]="m.points > 0" [class.danger]="m.points < 0">{{ label(m.type) }}</span></td>
            <td>{{ m.notes || m.documentCode || '' }}<span class="io-sub" *ngIf="(m.type === 'ADJUST' && m.createdBy) || m.value">{{ m.type === 'ADJUST' && m.createdBy ? m.createdBy : '' }}{{ m.type === 'ADJUST' && m.createdBy && m.value ? ' · ' : '' }}{{ m.value ? money(m.value) : '' }}</span></td>
            <td class="num" [class.pos]="m.points > 0" [class.neg]="m.points < 0">{{ m.points > 0 ? '+' : '' }}{{ m.points | pts }}</td>
            <td class="num">{{ m.balanceAfter | pts }}</td>
          </tr>
        </tbody>
      </table></div>
    </ng-container>
  </section>
  `,
  styles: [`
    .cp-backdrop { position: fixed; inset: 0; background: rgba(11,21,48,.5); z-index: 1050; }
    .cp { position: fixed; z-index: 1051; top: 50%; left: 50%; transform: translate(-50%, -50%); width: min(780px, 94vw); max-height: 88vh; overflow: auto; background: #fff; border-radius: 24px; box-shadow: 0 30px 80px -20px rgba(11,21,48,.45); padding: 1.4rem 1.5rem 1.5rem; }
    .cp-head { display: flex; justify-content: space-between; align-items: flex-start; margin-bottom: 1rem; }
    .cp-head h3 { margin: 0; font-size: 1.3rem; }
    .cp-head small { color: #4b5878; font-size: 0.86rem; }
    .cp-x { border: 0; background: #f4f7fc; width: 36px; height: 36px; border-radius: 50%; font-size: 1.4rem; line-height: 1; color: #4b5878; }
    .cp-x:hover { background: #eef1f6; color: #0b1530; }
    .cp-kpis { display: grid; grid-template-columns: repeat(4, 1fr); gap: 0.75rem; }
    .cp-kpis > div { border: 1px solid #e6eaf2; border-radius: 16px; padding: 0.8rem 1rem; display: flex; flex-direction: column; gap: 0.1rem; }
    .cp-kpis span { font-size: 0.78rem; font-weight: 600; color: #64748b; }
    .cp-kpis strong { font-family: Sora, Inter, "Segoe UI", sans-serif; font-size: 1.2rem; font-weight: 800; color: #0b2545; }
    .cp-kpis small { font-size: 0.76rem; color: #64748b; }
    .cp-bal { background: #fff1e6; border-color: #fed7aa !important; }
    .cp-bal strong { color: #c2410c; }
    .cp-hist-head { display: flex; justify-content: space-between; align-items: center; gap: 0.5rem; margin: 1.25rem 0 0.6rem; }
    .cp-hist-head h4 { font-size: 1rem; margin: 0; }
    .pos { color: #15803d; font-weight: 700; }
    .neg { color: #dc2626; font-weight: 700; }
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
      customClass: { popup: 'io-swal' },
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
      error: (e) => Swal.fire({ customClass: { popup: 'io-swal' }, icon: 'error', title: 'No se pudo ajustar', text: e?.error?.message || 'Intenta de nuevo.' }),
    });
  }

  label(t: string): string { return (MOVEMENT_LABELS as any)[t] || t; }

  money(n: number): string {
    return new Intl.NumberFormat('es-CO', { style: 'currency', currency: 'COP', minimumFractionDigits: 0 }).format(Number(n) || 0);
  }
}
