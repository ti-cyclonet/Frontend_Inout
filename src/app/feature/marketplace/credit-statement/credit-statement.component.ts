import { Component, EventEmitter, Input, OnInit, Output } from '@angular/core';
import { CommonModule } from '@angular/common';
import { RouterLink } from '@angular/router';
import { formatCop } from '../../../shared/utils/currency.util';

interface StatementReceivable {
  id: string;
  documentCode: string;
  status: string;
  issueDate: string;
  dueDate: string;
  amount: number;
  paidAmount: number;
  balance: number;
  interestPending: number;
  totalDue: number;
  daysToDue: number | null;
  daysOverdue: number;
  isOverdue: boolean;
  payToken: string;
}

interface ClientStatement {
  eligibility: { approvedLimit: number; available: number; termDays: number; eligible: boolean; reason: string | null };
  totals: { totalDue: number; balance: number; interestPending: number; overdueDue: number; overdueCount: number; openCount: number };
  receivables: StatementReceivable[];
  payments: { paymentDate: string; amount: number; method: string; documentCode: string | null }[];
}

const METHOD_LABELS: Record<string, string> = {
  EFECTIVO: 'Efectivo', TRANSFERENCIA: 'Transferencia', NEQUI: 'Nequi', DAVIPLATA: 'Daviplata',
  TARJETA: 'Tarjeta', OTRO: 'Otro',
};

/**
 * Estado de cuenta del cliente con sesión en la tienda: cuánto debe a crédito,
 * qué cuentas tiene abiertas y el enlace para pagar cada una (el mismo enlace
 * de pago que llega en los recordatorios).
 */
@Component({
  selector: 'app-credit-statement',
  standalone: true,
  imports: [CommonModule, RouterLink],
  template: `
    <div class="cs-overlay" (click)="close.emit()">
      <div class="cs-modal" role="dialog" aria-modal="true" aria-labelledby="cs-title" (click)="$event.stopPropagation()">
        <button class="cs-close" type="button" (click)="close.emit()" aria-label="Cerrar">&times;</button>
        <h3 id="cs-title" class="cs-title">Mi estado de cuenta</h3>
        <p class="cs-sub" *ngIf="storeName">Crédito en {{ storeName }}</p>

        <p class="cs-state" *ngIf="loading">Cargando…</p>
        <p class="cs-error" *ngIf="error">{{ error }} <button type="button" class="cs-retry" (click)="load()">Reintentar</button></p>

        <ng-container *ngIf="data as s">
          <div class="cs-summary" [class.cs-summary--overdue]="s.totals.overdueCount > 0">
            <span>Total por pagar</span>
            <strong>{{ fmt(s.totals.totalDue) }}</strong>
            <small *ngIf="s.totals.interestPending > 0">Incluye {{ fmt(s.totals.interestPending) }} de intereses de mora</small>
            <small *ngIf="s.totals.overdueCount > 0" class="cs-overdue-note">
              {{ s.totals.overdueCount === 1 ? '1 cuenta vencida' : s.totals.overdueCount + ' cuentas vencidas' }} por {{ fmt(s.totals.overdueDue) }}
            </small>
            <small *ngIf="s.totals.openCount === 0">Estás al día. ¡Gracias!</small>
          </div>

          <div class="cs-limits" *ngIf="s.eligibility.approvedLimit > 0">
            <div><span>Cupo</span><strong>{{ fmt(s.eligibility.approvedLimit) }}</strong></div>
            <div><span>Disponible</span><strong>{{ fmt(s.eligibility.available) }}</strong></div>
            <div *ngIf="s.eligibility.termDays"><span>Plazo</span><strong>{{ s.eligibility.termDays }} días</strong></div>
          </div>

          <ng-container *ngIf="s.receivables.length">
            <h4 class="cs-h">Cuentas por pagar</h4>
            <ul class="cs-list">
              <li *ngFor="let r of s.receivables; trackBy: trackById" class="cs-item" [class.cs-item--overdue]="r.isOverdue">
                <div class="cs-item__info">
                  <strong>{{ r.documentCode }}</strong>
                  <small>Compra del {{ date(r.issueDate) }} · {{ fmt(r.amount) }}</small>
                  <small [class.cs-due-overdue]="r.isOverdue">{{ dueText(r) }}</small>
                </div>
                <div class="cs-item__pay">
                  <strong>{{ fmt(r.totalDue) }}</strong>
                  <a class="cs-pay" [routerLink]="['/pago', r.payToken]" (click)="close.emit()">Pagar</a>
                </div>
              </li>
            </ul>
            <p class="cs-hint">En «Pagar» ves los datos de pago de la tienda y subes el comprobante; el abono se aplica cuando la tienda lo verifica.</p>
          </ng-container>

          <ng-container *ngIf="s.payments.length">
            <h4 class="cs-h">Últimos abonos</h4>
            <ul class="cs-payments">
              <li *ngFor="let p of s.payments">
                <span>{{ date(p.paymentDate) }} · {{ method(p.method) }}<ng-container *ngIf="p.documentCode"> · {{ p.documentCode }}</ng-container></span>
                <strong>{{ fmt(p.amount) }}</strong>
              </li>
            </ul>
          </ng-container>
        </ng-container>
      </div>
    </div>
  `,
  styles: [`
    .cs-overlay { position: fixed; inset: 0; z-index: 1100; background: rgba(5, 11, 26, 0.6); backdrop-filter: blur(6px); display: flex; align-items: center; justify-content: center; padding: 1.25rem; }
    .cs-modal { position: relative; width: 100%; max-width: 520px; max-height: 92vh; overflow-y: auto; padding: 1.4rem; border-radius: 24px; background: var(--mk-surface, #fff); color: var(--mk-text, #0b1530); box-shadow: 0 30px 80px -30px rgba(0,0,0,.6); }
    .cs-close { position: absolute; top: 12px; right: 12px; width: 32px; height: 32px; border-radius: 50%; border: none; background: #f1f3f6; color: inherit; font-size: 1.2rem; line-height: 1; cursor: pointer; }
    .cs-title { margin: 0; font-size: 1.25rem; font-weight: 800; }
    .cs-sub { margin: .2rem 0 1rem; font-size: .85rem; color: var(--mk-muted, #4b5878); }
    .cs-state, .cs-error { font-size: .9rem; color: var(--mk-muted, #4b5878); }
    .cs-error { color: #b42318; }
    .cs-retry { margin-left: .4rem; border: none; background: none; color: inherit; text-decoration: underline; cursor: pointer; font: inherit; }
    .cs-summary { display: grid; gap: 2px; padding: 1rem 1.1rem; border-radius: 18px; background: var(--mk-sector-soft, #fff1e6); color: var(--mk-sector-ink, #b54700); }
    .cs-summary span { font-size: .8rem; font-weight: 700; text-transform: uppercase; letter-spacing: .06em; }
    .cs-summary strong { font-size: 1.9rem; font-weight: 800; color: var(--mk-text, #0b1530); }
    .cs-summary small { font-size: .82rem; }
    .cs-summary--overdue { background: #fdecea; color: #b42318; }
    .cs-overdue-note { font-weight: 700; }
    .cs-limits { display: grid; grid-template-columns: repeat(auto-fit, minmax(110px, 1fr)); gap: .5rem; margin-top: .75rem; }
    .cs-limits div { display: grid; padding: .55rem .7rem; border: 1.5px solid var(--mk-border, #e3e8f2); border-radius: 12px; }
    .cs-limits span { font-size: .75rem; color: var(--mk-muted, #4b5878); }
    .cs-limits strong { font-size: .95rem; }
    .cs-h { margin: 1.1rem 0 .5rem; font-size: .95rem; font-weight: 800; }
    .cs-list, .cs-payments { list-style: none; margin: 0; padding: 0; display: grid; gap: .5rem; }
    .cs-item { display: flex; justify-content: space-between; align-items: center; gap: .75rem; padding: .75rem .85rem; border: 1.5px solid var(--mk-border, #e3e8f2); border-radius: 14px; }
    .cs-item--overdue { border-color: #f5b5ae; }
    .cs-item__info { display: grid; gap: 1px; min-width: 0; }
    .cs-item__info small { font-size: .78rem; color: var(--mk-muted, #4b5878); }
    .cs-item__info small.cs-due-overdue { color: #b42318; font-weight: 700; }
    .cs-item__pay { display: grid; justify-items: end; gap: .35rem; flex-shrink: 0; }
    .cs-pay { display: inline-block; padding: .4rem 1rem; border-radius: 999px; background: var(--mk-sector, #e85f00); color: #fff; font-weight: 700; font-size: .85rem; text-decoration: none; }
    .cs-pay:hover { filter: brightness(.95); }
    .cs-pay:focus-visible { outline: 2px solid var(--mk-text, #0b1530); outline-offset: 2px; }
    .cs-hint { margin: .6rem 0 0; font-size: .78rem; color: var(--mk-muted, #4b5878); }
    .cs-payments li { display: flex; justify-content: space-between; gap: .75rem; font-size: .85rem; padding: .45rem 0; border-bottom: 1px solid var(--mk-border, #e3e8f2); }
    .cs-payments li:last-child { border-bottom: none; }
  `],
})
export class CreditStatementComponent implements OnInit {
  @Input({ required: true }) baseUrl!: string;
  @Input({ required: true }) token!: string;
  @Input() storeName = '';
  @Output() close = new EventEmitter<void>();

  data: ClientStatement | null = null;
  loading = false;
  error = '';

  ngOnInit(): void { this.load(); }

  async load(): Promise<void> {
    this.loading = true;
    this.error = '';
    try {
      const res = await fetch(`${this.baseUrl}/credit/marketplace/statement`, { headers: { Authorization: `Bearer ${this.token}` } });
      if (!res.ok) throw new Error();
      this.data = await res.json();
    } catch {
      this.error = 'No pudimos cargar tu estado de cuenta.';
    } finally {
      this.loading = false;
    }
  }

  fmt(v: number): string { return formatCop(v); }

  method(m: string): string { return METHOD_LABELS[m] || m; }

  date(d: string): string {
    if (!d) return '';
    const [y, m, day] = String(d).slice(0, 10).split('-').map(Number);
    return new Date(y, m - 1, day).toLocaleDateString('es-CO', { day: 'numeric', month: 'short', year: 'numeric' });
  }

  dueText(r: StatementReceivable): string {
    if (r.isOverdue) return `Vencida hace ${r.daysOverdue} ${r.daysOverdue === 1 ? 'día' : 'días'}`;
    if (r.daysToDue === 0) return 'Vence hoy';
    if (r.daysToDue === 1) return 'Vence mañana';
    return `Vence el ${this.date(r.dueDate)}`;
  }

  trackById(_: number, r: StatementReceivable): string { return r.id; }
}
