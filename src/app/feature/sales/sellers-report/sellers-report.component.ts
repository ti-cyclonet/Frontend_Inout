import { Component, EventEmitter, Input, OnChanges, OnInit, Output } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { NO_SELLER, SellerReport, SellerRow, SellersService } from '../../../shared/services/sellers.service';

type Preset = 'month' | 'last' | 'today' | 'custom';

/** Ventas por vendedor en un período: cuánto vendió cada uno y su parte del total. */
@Component({
  selector: 'app-sellers-report',
  standalone: true,
  imports: [CommonModule, FormsModule],
  template: `
  <div class="sr">
    <div class="sr-bar">
      <div class="sr-presets" role="tablist" aria-label="Período">
        <button type="button" role="tab" *ngFor="let p of presets" [class.active]="preset === p.key" [attr.aria-selected]="preset === p.key" (click)="setPreset(p.key)">{{ p.label }}</button>
      </div>
      <label class="sr-date">Desde <input type="date" class="form-control form-control-sm" [(ngModel)]="from" (change)="preset = 'custom'; load()"></label>
      <label class="sr-date">Hasta <input type="date" class="form-control form-control-sm" [(ngModel)]="to" (change)="preset = 'custom'; load()"></label>
    </div>

    <div class="sr-state" *ngIf="loading">Cargando…</div>
    <div class="sr-state text-danger" *ngIf="error">{{ error }}</div>

    <ng-container *ngIf="!loading && report">
      <div class="sr-kpis">
        <div><span>Vendido</span><strong>{{ money(report.totals.total) }}</strong></div>
        <div><span>Ventas</span><strong>{{ report.totals.count }}</strong></div>
        <div><span>Ticket promedio</span><strong>{{ money(report.totals.avgTicket) }}</strong></div>
        <div><span>Vendedores</span><strong>{{ report.totals.sellers }}</strong></div>
      </div>

      <div class="sr-state" *ngIf="!report.rows.length">No hay ventas en este período.</div>

      <div class="sr-table-wrap" *ngIf="report.rows.length">
        <table class="sr-table">
          <thead>
            <tr>
              <th>Vendedor</th><th class="num">Ventas</th><th class="num">Vendido</th><th class="sr-bar-col">Participación</th>
              <th class="num">Ticket prom.</th><th class="num">Unidades</th><th class="num">A crédito</th><th class="num" *ngIf="showProfit">Utilidad</th><th class="num">Anuladas</th>
            </tr>
          </thead>
          <tbody>
            <tr *ngFor="let r of report.rows; let i = index" [class.none]="r.sellerId === NO_SELLER" (click)="pick.emit(r)" [class.clickable]="pick.observed" [title]="pick.observed ? 'Ver sus ventas' : ''">
              <td><span class="rank" *ngIf="r.sellerId !== NO_SELLER">{{ i + 1 }}</span>{{ r.sellerName }}</td>
              <td class="num">{{ r.count }}</td>
              <td class="num fw-bold">{{ money(r.total) }}</td>
              <td class="sr-bar-col"><div class="bar"><div [style.width.%]="r.share"></div></div><small>{{ r.share }}%</small></td>
              <td class="num">{{ money(r.avgTicket) }}</td>
              <td class="num">{{ r.units | number:'1.0-2' }}</td>
              <td class="num">{{ r.creditTotal ? money(r.creditTotal) : '—' }}</td>
              <td class="num" *ngIf="showProfit">{{ money(r.profit) }}</td>
              <td class="num" [class.text-danger]="r.voidedCount">{{ r.voidedCount ? r.voidedCount + ' · ' + money(r.voidedTotal) : '—' }}</td>
            </tr>
          </tbody>
        </table>
      </div>
      <p class="sr-note">Cuenta las ventas directas vigentes de contado y a crédito por la fecha de la venta. Las anuladas no suman. «Sin vendedor» son las ventas registradas antes de elegir vendedor.</p>
    </ng-container>
  </div>
  `,
  styles: [`
    .sr { padding: 0.75rem 1rem 1rem; }
    .sr-bar { display: flex; flex-wrap: wrap; gap: 0.6rem; align-items: center; margin-bottom: 0.75rem; }
    .sr-presets { display: flex; gap: 0.25rem; background: #f3f4f6; border-radius: 8px; padding: 3px; }
    .sr-presets button { border: 0; background: transparent; padding: 0.3rem 0.8rem; border-radius: 6px; font-size: 0.82rem; color: #4b5563; }
    .sr-presets button.active { background: #fff; color: #0057B8; font-weight: 600; box-shadow: 0 1px 2px rgba(0,0,0,.08); }
    .sr-date { display: flex; align-items: center; gap: 0.35rem; font-size: 0.8rem; color: #6b7280; margin: 0; }
    .sr-date input { width: 150px; }
    .sr-kpis { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 0.6rem; margin-bottom: 0.75rem; }
    .sr-kpis div { background: #fff; border: 1px solid #e5e7eb; border-radius: 10px; padding: 0.6rem 0.8rem; display: flex; flex-direction: column; }
    .sr-kpis span { font-size: 0.75rem; color: #6b7280; }
    .sr-kpis strong { font-size: 1.15rem; color: #111827; }
    .sr-state { padding: 1.5rem 1rem; text-align: center; color: #6b7280; }
    .sr-table-wrap { overflow-x: auto; background: #fff; border: 1px solid #e5e7eb; border-radius: 10px; }
    .sr-table { width: 100%; border-collapse: collapse; font-size: 0.82rem; min-width: 820px; }
    .sr-table th { background: #f9fafb; color: #6b7280; font-weight: 600; text-align: left; padding: 0.55rem 0.6rem; border-bottom: 1px solid #e5e7eb; white-space: nowrap; }
    .sr-table td { padding: 0.5rem 0.6rem; border-bottom: 1px solid #f1f5f9; vertical-align: middle; }
    .sr-table .num { text-align: right; white-space: nowrap; }
    .sr-table tr.none td { color: #6b7280; font-style: italic; }
    .sr-table tr.clickable { cursor: pointer; }
    .sr-table tr.clickable:hover td { background: #f8fafc; }
    .rank { display: inline-grid; place-items: center; width: 20px; height: 20px; margin-right: 0.45rem; border-radius: 50%; background: #e0ecff; color: #0057B8; font-size: 0.7rem; font-weight: 700; }
    .sr-bar-col { min-width: 150px; }
    .sr-bar-col .bar { display: inline-block; vertical-align: middle; width: 100px; height: 8px; border-radius: 999px; background: #eef2f7; overflow: hidden; margin-right: 0.4rem; }
    .sr-bar-col .bar div { height: 100%; background: linear-gradient(90deg, #0057B8, #3b82f6); border-radius: 999px; }
    .sr-bar-col small { color: #6b7280; }
    .sr-note { margin: 0.6rem 0 0; font-size: 0.75rem; color: #6b7280; }
    @media (max-width: 650px) {
      .sr-kpis { grid-template-columns: repeat(2, minmax(0, 1fr)); }
      .sr-date input { width: 130px; }
    }
  `],
})
export class SellersReportComponent implements OnInit, OnChanges {
  /** La utilidad solo la ve el administrador. */
  @Input() showProfit = false;
  /** Se recarga cuando cambia (después de una venta). */
  @Input() refreshTrigger = 0;
  @Output() pick = new EventEmitter<SellerRow>();

  readonly NO_SELLER = NO_SELLER;
  readonly presets: { key: Preset; label: string }[] = [
    { key: 'today', label: 'Hoy' }, { key: 'month', label: 'Este mes' }, { key: 'last', label: 'Mes pasado' },
  ];
  preset: Preset = 'month';
  from = '';
  to = '';
  report: SellerReport | null = null;
  loading = false;
  error = '';
  private ready = false;

  constructor(private sellers: SellersService) {}

  ngOnInit(): void {
    this.ready = true;
    this.setPreset('month');
  }

  ngOnChanges(): void {
    if (this.ready) this.load();
  }

  setPreset(p: Preset): void {
    this.preset = p;
    const today = new Date(Date.now() - 5 * 3600 * 1000).toISOString().slice(0, 10);
    if (p === 'today') { this.from = today; this.to = today; }
    if (p === 'month') { this.from = `${today.slice(0, 8)}01`; this.to = today; }
    if (p === 'last') {
      const d = new Date(`${today.slice(0, 8)}01T00:00:00Z`);
      d.setUTCDate(0);
      const end = d.toISOString().slice(0, 10);
      this.from = `${end.slice(0, 8)}01`;
      this.to = end;
    }
    this.load();
  }

  load(): void {
    this.loading = true;
    this.error = '';
    this.sellers.report(this.from || undefined, this.to || undefined).subscribe({
      next: (r) => { this.report = r; this.from = r.from; this.to = r.to; this.loading = false; },
      error: (err) => { this.loading = false; this.error = err?.error?.message || 'No se pudo cargar el reporte.'; },
    });
  }

  money(n: number): string {
    return new Intl.NumberFormat('es-CO', { style: 'currency', currency: 'COP', minimumFractionDigits: 0 }).format(n || 0);
  }
}
