import { Component, EventEmitter, HostListener, Input, OnInit, Output } from '@angular/core';
import { CommonModule } from '@angular/common';
import { RouterLink } from '@angular/router';
import { formatCop } from '../../../shared/utils/currency.util';
import { ORDER_STATUS_LABELS, formatScheduleRange } from '../order-tracking/order-labels';

export interface CustomerOrder {
  token: string;
  orderCode: string;
  status: string;
  createdAt: string;
  scheduledStart: string | null;
  fulfillment: string | null;
  total: number;
  balanceDue: number;
  itemsText: string;
}

const FINAL = ['DELIVERED', 'INVOICED', 'CANCELLED'];

/** «Mis pedidos» del cliente con sesión en la tienda. Cada uno abre su seguimiento. */
@Component({
  selector: 'app-my-orders',
  standalone: true,
  imports: [CommonModule, RouterLink],
  template: `
    <div class="mo-overlay" (click)="close.emit()">
      <div class="mo-modal" role="dialog" aria-modal="true" aria-labelledby="mo-title" (click)="$event.stopPropagation()">
        <button class="mo-close" type="button" (click)="close.emit()" aria-label="Cerrar">&times;</button>
        <h3 id="mo-title" class="mo-title">Mis pedidos</h3>
        <p class="mo-sub" *ngIf="storeName">En {{ storeName }}</p>

        <p class="mo-state" *ngIf="loading">Cargando…</p>
        <p class="mo-error" role="alert" *ngIf="error">{{ error }} <button type="button" class="mo-link" (click)="load()">Reintentar</button></p>
        <p class="mo-state" *ngIf="!loading && !error && !orders.length">Todavía no tienes pedidos en esta tienda.</p>

        <ul class="mo-list" *ngIf="orders.length">
          <li *ngFor="let o of orders; trackBy: trackByToken">
            <a class="mo-item" [routerLink]="['/marketplace', storeId, 'pedido', o.token]" (click)="close.emit()">
              <span class="mo-info">
                <strong>{{ o.itemsText || o.orderCode }}</strong>
                <small>{{ o.orderCode }} · {{ date(o.createdAt) }}</small>
                <small *ngIf="o.scheduledStart && !isFinal(o)">Programado: {{ schedule(o.scheduledStart) }}</small>
                <small class="mo-due" *ngIf="o.balanceDue > 0 && !isFinal(o)">Por pagar: {{ fmt(o.balanceDue) }}</small>
              </span>
              <span class="mo-side">
                <span class="mo-status" [class.mo-status--done]="isFinal(o)" [class.mo-status--off]="o.status === 'CANCELLED'">{{ status(o) }}</span>
                <strong>{{ fmt(o.total) }}</strong>
                <span class="mo-go">Ver pedido →</span>
              </span>
            </a>
          </li>
        </ul>
      </div>
    </div>
  `,
  styles: [`
    .mo-overlay { position: fixed; inset: 0; z-index: 1100; background: rgba(5, 11, 26, 0.6); backdrop-filter: blur(6px); display: flex; align-items: center; justify-content: center; padding: 1.25rem; }
    .mo-modal { position: relative; width: 100%; max-width: 520px; max-height: 92vh; overflow-y: auto; padding: 1.4rem; border-radius: 24px; background: var(--mk-surface, #fff); color: var(--mk-text, #0b1530); box-shadow: 0 30px 80px -30px rgba(0,0,0,.6); }
    .mo-close { position: absolute; top: 12px; right: 12px; width: 36px; height: 36px; border-radius: 50%; border: none; background: #f1f3f6; color: #0b1530; font-size: 1.2rem; line-height: 1; cursor: pointer; }
    .mo-title { margin: 0; font-size: 1.25rem; font-weight: 800; }
    .mo-sub { margin: .2rem 0 0; font-size: .85rem; color: var(--mk-muted, #4b5878); }
    .mo-state, .mo-error { margin: 1rem 0 0; font-size: .9rem; color: var(--mk-muted, #4b5878); }
    .mo-error { color: #b42318; }
    .mo-link { border: none; background: none; padding: 0; color: inherit; text-decoration: underline; cursor: pointer; font: inherit; font-weight: 700; }
    .mo-list { list-style: none; margin: 1rem 0 0; padding: 0; display: grid; gap: .55rem; }
    .mo-item { display: flex; justify-content: space-between; gap: .75rem; padding: .8rem .9rem; border: 1.5px solid var(--mk-border, #e3e8f2); border-radius: 14px; color: inherit; text-decoration: none; transition: border-color .15s; }
    .mo-item:hover { border-color: var(--mk-sector, #e85f00); }
    .mo-item:focus-visible, .mo-link:focus-visible, .mo-close:focus-visible { outline: 2px solid var(--mk-text, #0b1530); outline-offset: 2px; }
    .mo-info { display: grid; gap: 2px; min-width: 0; align-content: start; }
    .mo-info strong { font-size: .92rem; overflow-wrap: anywhere; }
    .mo-info small { font-size: .78rem; color: var(--mk-muted, #4b5878); }
    .mo-info small.mo-due { color: #b45309; font-weight: 700; }
    .mo-side { display: grid; justify-items: end; gap: .3rem; flex-shrink: 0; align-content: start; font-size: .9rem; }
    .mo-status { padding: .15rem .6rem; border-radius: 999px; font-size: .74rem; font-weight: 700; background: var(--mk-sector-soft, #fff1e6); color: var(--mk-sector-ink, #b54700); }
    .mo-status--done { background: #e7f6ec; color: #1e7b34; }
    .mo-status--off { background: #f1f3f6; color: #4b5563; }
    .mo-go { font-size: .78rem; font-weight: 700; color: var(--mk-sector-ink, #b54700); }
  `],
})
export class MyOrdersComponent implements OnInit {
  @Input({ required: true }) baseUrl!: string;
  /** Sesión del cliente en la tienda. */
  @Input({ required: true }) token!: string;
  /** Slug o id de la tienda para el enlace de seguimiento. */
  @Input({ required: true }) storeId!: string;
  @Input() storeName = '';
  @Output() close = new EventEmitter<void>();

  orders: CustomerOrder[] = [];
  loading = false;
  error = '';

  fmt = formatCop;

  @HostListener('document:keydown.escape') onEscape(): void { this.close.emit(); }

  ngOnInit(): void { this.load(); }

  /** fetch() y no HttpClient: el interceptor pondría el token del personal si hay un administrador en el mismo navegador. */
  async load(): Promise<void> {
    this.loading = true;
    this.error = '';
    try {
      const res = await fetch(`${this.baseUrl}/orders/marketplace/me/orders`, { headers: { Authorization: `Bearer ${this.token}` } });
      if (res.status === 401) {
        this.error = 'Tu sesión venció. Ciérrala y vuelve a ingresar para ver tus pedidos.';
        return;
      }
      if (!res.ok) throw new Error();
      this.orders = await res.json();
    } catch {
      this.error = 'No pudimos cargar tus pedidos.';
    } finally {
      this.loading = false;
    }
  }

  isFinal(o: CustomerOrder): boolean { return FINAL.includes(o.status); }

  status(o: CustomerOrder): string {
    if (o.status === 'READY' && o.fulfillment === 'PICKUP') return 'Listo para recoger';
    return ORDER_STATUS_LABELS[o.status] || o.status;
  }

  date(d: string): string {
    return new Date(d).toLocaleDateString('es-CO', { day: 'numeric', month: 'short', year: 'numeric' });
  }

  schedule(d: string): string { return formatScheduleRange(d); }

  trackByToken(_: number, o: CustomerOrder): string { return o.token; }
}
