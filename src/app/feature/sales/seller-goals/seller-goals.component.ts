import { Component, Input, OnChanges, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { NO_SELLER, SellerReport, SellerRow, SellersService } from '../../../shared/services/sellers.service';

/**
 * «Metas del mes» en el panel comercial: el avance del negocio y de cada
 * vendedor con meta. Quien no es administrador solo ve la meta del negocio y
 * la suya (el backend no le envía las demás). Si no hay metas, no se muestra.
 */
@Component({
  selector: 'app-seller-goals',
  standalone: true,
  imports: [CommonModule],
  template: `
  <article class="pk-panel sg" *ngIf="report && (report.totals.goal || goalRows.length)">
    <header class="pk-panel-head"><h3>Metas del mes</h3><small>{{ daysLeft }} día(s) para cerrar el mes</small></header>
    <div class="sg-row sg-biz" *ngIf="report.totals.goal as goal">
      <div class="sg-name">Negocio</div>
      <div class="sg-bar" [class.done]="(report.totals.goalProgress || 0) >= 100"><div [style.width.%]="min100(report.totals.goalProgress)"></div></div>
      <div class="sg-pct">{{ report.totals.goalProgress }}%</div>
      <div class="sg-detail">{{ money(report.totals.total) }} de {{ money(goal) }}<span *ngIf="report.totals.total < goal"> · faltan {{ money(goal - report.totals.total) }}</span></div>
    </div>
    <div class="sg-row" *ngFor="let r of goalRows">
      <div class="sg-name" [title]="r.sellerName">{{ r.sellerName }}</div>
      <div class="sg-bar" [class.done]="(r.goalProgress || 0) >= 100"><div [style.width.%]="min100(r.goalProgress)"></div></div>
      <div class="sg-pct" [class.ok]="(r.goalProgress || 0) >= 100">{{ r.goalProgress }}%{{ (r.goalProgress || 0) >= 100 ? ' ✓' : '' }}</div>
      <div class="sg-detail">{{ money(r.total) }} de {{ money(r.goal) }}<span *ngIf="r.commission !== null && r.commission > 0"> · comisión {{ money(r.commission) }}</span></div>
    </div>
  </article>
  `,
  styles: [`
    .sg { margin-bottom: 1rem; }
    .sg-row { display: grid; grid-template-columns: 150px 1fr 64px; grid-template-areas: 'name bar pct' '. detail detail'; align-items: center; column-gap: 0.75rem; padding: 0.4rem 0; border-bottom: 1px solid #f1f5f9; }
    .sg-row:last-child { border-bottom: 0; }
    .sg-name { grid-area: name; font-weight: 600; font-size: 0.85rem; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .sg-biz .sg-name { color: #0057B8; }
    .sg-bar { grid-area: bar; height: 10px; border-radius: 999px; background: #eef2f7; overflow: hidden; }
    .sg-bar div { height: 100%; border-radius: 999px; background: linear-gradient(90deg, #0057B8, #3b82f6); transition: width .6s; }
    .sg-bar.done div { background: linear-gradient(90deg, #059669, #10b981); }
    .sg-pct { grid-area: pct; text-align: right; font-weight: 700; font-size: 0.85rem; }
    .sg-pct.ok { color: #059669; }
    .sg-detail { grid-area: detail; font-size: 0.75rem; color: #6b7280; }
    @media (max-width: 650px) { .sg-row { grid-template-columns: 100px 1fr 56px; } }
  `],
})
export class SellerGoalsComponent implements OnInit, OnChanges {
  /** Se recarga cuando cambia (con el resto del panel). */
  @Input() refreshKey: unknown;
  report: SellerReport | null = null;
  goalRows: SellerRow[] = [];
  private ready = false;

  constructor(private sellers: SellersService) {}

  get daysLeft(): number {
    const today = new Date(Date.now() - 5 * 3600 * 1000);
    const last = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() + 1, 0)).getUTCDate();
    return last - today.getUTCDate();
  }

  ngOnInit(): void { this.ready = true; this.load(); }
  ngOnChanges(): void { if (this.ready) this.load(); }

  load(): void {
    // Sin parámetros: el mes en curso
    this.sellers.report().subscribe({
      next: (r) => {
        this.report = r;
        this.goalRows = r.rows.filter((x) => x.sellerId !== NO_SELLER && x.goal).sort((a, b) => (b.goalProgress || 0) - (a.goalProgress || 0));
      },
      error: () => { this.report = null; this.goalRows = []; },
    });
  }

  min100(n: number | null | undefined): number { return Math.min(100, Math.max(0, Number(n) || 0)); }

  money(n: number | null | undefined): string {
    return new Intl.NumberFormat('es-CO', { style: 'currency', currency: 'COP', minimumFractionDigits: 0 }).format(Number(n) || 0);
  }
}
