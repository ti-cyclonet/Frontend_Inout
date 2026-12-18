import { BusinessModulesService } from '../../../shared/services/business-modules.service';
import { Component, EventEmitter, Input, OnChanges, OnInit, Output, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import Swal from 'sweetalert2';
import { forkJoin } from 'rxjs';
import { BUSINESS_GOAL, NO_SELLER, SellerReport, SellerRow, SellersService } from '../../../shared/services/sellers.service';
import { downloadSellersXlsx } from '../../../shared/utils/sellers-xlsx';
import { todayLocal } from '../../../shared/utils/local-date';

type Preset = 'month' | 'last' | 'today' | 'custom';

interface EditRow { sellerId: string; name: string; role?: string | null; pct: number | null; goal: number | null; orig: string }

/**
 * Ventas por vendedor en un período: cuánto vendió cada uno, su parte del
 * total, su comisión y el avance de su meta. El administrador configura las
 * comisiones y metas y descarga el Excel; los demás solo ven las suyas.
 */
@Component({
  selector: 'app-sellers-report',
  standalone: true,
  imports: [CommonModule, FormsModule],
  template: `
  <div class="io-form io-view sr">
    <div class="io-toolbar">
      <div class="io-seg" role="tablist" aria-label="Período">
        <button type="button" role="tab" *ngFor="let p of presets" [class.active]="preset === p.key" [attr.aria-selected]="preset === p.key" (click)="setPreset(p.key)">{{ p.label }}</button>
      </div>
      <label class="sr-date">Desde <input type="date" class="form-control" [(ngModel)]="from" (change)="preset = 'custom'; load()"></label>
      <label class="sr-date">Hasta <input type="date" class="form-control" [(ngModel)]="to" (change)="preset = 'custom'; load()"></label>
      <span class="io-spacer"></span>
      <button type="button" class="btn btn-sm btn-outline-primary" *ngIf="admin && (commissionsOn$ | async)" (click)="openEditor()" [disabled]="editing">Comisiones y metas</button>
      <button type="button" class="btn btn-sm btn-outline-success" *ngIf="admin && report?.rows?.length" (click)="excel()" title="Ventas y comisiones del período, para la nómina">Excel</button>
    </div>

    <!-- Editor de comisiones y metas (administrador) -->
    <section class="io-card accent" *ngIf="editing">
      <header class="io-card-head"><div><h3>Comisiones y metas</h3><p>La comisión se calcula sobre lo vendido sin IVA/INC, sin las anuladas. La meta es de ventas del mes (como «Vendido»).</p></div></header>
      <div class="io-empty" *ngIf="editLoading">Cargando…</div>
      <div class="io-table-wrap" *ngIf="!editLoading"><table class="io-table sr-edit">
        <thead><tr><th>Vendedor</th><th class="num">% comisión</th><th class="num">Meta del mes</th></tr></thead>
        <tbody>
          <tr *ngFor="let e of editRows" [class.biz]="e.sellerId === BUSINESS_GOAL">
            <td>{{ e.name }} <span class="io-sub" *ngIf="e.role">{{ e.role }}</span></td>
            <td class="num"><input *ngIf="e.sellerId !== BUSINESS_GOAL" type="number" min="0" max="50" step="0.5" class="form-control" [(ngModel)]="e.pct" [attr.aria-label]="'% de comisión de ' + e.name"></td>
            <td class="num"><input type="number" min="0" step="10000" class="form-control" [(ngModel)]="e.goal" placeholder="Sin meta" [attr.aria-label]="'Meta del mes de ' + e.name"></td>
          </tr>
        </tbody>
      </table></div>
      <div class="io-card-foot">
        <button type="button" class="btn btn-outline-secondary" (click)="editing = false" [disabled]="saving">Cancelar</button>
        <button type="button" class="btn btn-primary" (click)="saveEditor()" [disabled]="saving || editLoading">{{ saving ? 'Guardando…' : 'Guardar' }}</button>
      </div>
    </section>

    <div class="io-empty" *ngIf="loading">Cargando…</div>
    <div class="io-note danger" *ngIf="error">{{ error }}</div>

    <ng-container *ngIf="!loading && report">
      <div class="sr-kpis">
        <div><span>Vendido</span><strong>{{ money(report.totals.total) }}</strong></div>
        <div><span>Ventas</span><strong>{{ report.totals.count }}</strong><small>Ticket promedio {{ money(report.totals.avgTicket) }}</small></div>
        <div *ngIf="report.totals.commission !== null"><span>Comisiones</span><strong>{{ money(report.totals.commission) }}</strong><small>del período</small></div>
        <div *ngIf="report.totals.goal; else sellersKpi" class="goal-kpi">
          <span>Meta del negocio</span><strong>{{ report.totals.goalProgress }}%</strong>
          <div class="bar" [class.done]="(report.totals.goalProgress || 0) >= 100"><div [style.width.%]="min100(report.totals.goalProgress)"></div></div>
          <small>{{ money(report.totals.total) }} de {{ money(report.totals.goal) }}<ng-container *ngIf="report.totals.total < report.totals.goal"> · faltan {{ money(report.totals.goal - report.totals.total) }}</ng-container></small>
        </div>
        <ng-template #sellersKpi><div><span>Vendedores</span><strong>{{ report.totals.sellers }}</strong></div></ng-template>
      </div>

      <div class="io-empty" *ngIf="!report.rows.length"><span class="io-empty-icon" aria-hidden="true">👤</span><strong>No hay ventas en este período</strong><small>Cambia las fechas o elige otro período.</small></div>

      <div class="io-table-wrap" *ngIf="report.rows.length">
        <table class="io-table sr-table">
          <thead>
            <tr>
              <th>Vendedor</th><th class="num">Ventas</th><th class="num">Vendido</th><th class="sr-bar-col">Participación</th>
              <th class="sr-goal-col" *ngIf="showGoals">Meta</th>
              <th class="num" *ngIf="showCommission">Comisión</th>
              <th class="num">Ticket prom.</th><th class="num">Unidades</th><th class="num">A crédito</th><th class="num" *ngIf="admin">Utilidad</th><th class="num">Anuladas</th>
            </tr>
          </thead>
          <tbody>
            <tr *ngFor="let r of report.rows; let i = index" [class.none]="r.sellerId === NO_SELLER" (click)="pick.emit(r)" [class.clickable]="pick.observed" [title]="pick.observed ? 'Ver sus ventas' : ''">
              <td><span class="rank" *ngIf="r.sellerId !== NO_SELLER && r.count">{{ i + 1 }}</span>{{ r.sellerName }}</td>
              <td class="num">{{ r.count }}</td>
              <td class="num"><b>{{ money(r.total) }}</b></td>
              <td class="sr-bar-col"><div class="bar"><div [style.width.%]="r.share"></div></div><small>{{ r.share }}%</small></td>
              <td class="sr-goal-col" *ngIf="showGoals">
                <ng-container *ngIf="r.goal; else noGoal">
                  <div class="bar" [class.done]="(r.goalProgress || 0) >= 100" [title]="money(r.total) + ' de ' + money(r.goal)"><div [style.width.%]="min100(r.goalProgress)"></div></div>
                  <small [class.goal-done]="(r.goalProgress || 0) >= 100">{{ r.goalProgress }}%{{ (r.goalProgress || 0) >= 100 ? ' ✓' : '' }}</small>
                </ng-container>
                <ng-template #noGoal><small class="text-muted">—</small></ng-template>
              </td>
              <td class="num" *ngIf="showCommission">
                <ng-container *ngIf="r.commission !== null; else dash">{{ money(r.commission) }} <small class="text-muted">{{ r.commissionPercent }}%</small></ng-container>
              </td>
              <td class="num">{{ money(r.avgTicket) }}</td>
              <td class="num">{{ r.units | number:'1.0-2' }}</td>
              <td class="num">{{ r.creditTotal ? money(r.creditTotal) : '—' }}</td>
              <td class="num" *ngIf="admin">{{ r.profit === null ? '—' : money(r.profit) }}</td>
              <td class="num" [class.text-danger]="r.voidedCount">{{ r.voidedCount ? r.voidedCount + ' · ' + money(r.voidedTotal) : '—' }}</td>
            </tr>
          </tbody>
        </table>
        <ng-template #dash><span class="text-muted">—</span></ng-template>
      </div>
      <p class="sr-note">Cuenta las ventas directas vigentes de contado y a crédito por la fecha de la venta. Las anuladas no suman. «Sin vendedor» son las ventas registradas antes de elegir vendedor.
        <ng-container *ngIf="showCommission"> La comisión es el % sobre lo vendido sin IVA/INC.</ng-container>
        <ng-container *ngIf="!report.goalMonths && hasGoals"> Las metas se comparan con meses completos o el mes en curso.</ng-container></p>
    </ng-container>
  </div>
  `,
  styles: [`
    .sr-date { display: flex; align-items: center; gap: 0.4rem; font-size: 0.86rem; font-weight: 600; color: #4b5878; margin: 0; }
    .sr-date input { width: 165px; }
    .sr-kpis { display: grid; grid-template-columns: repeat(auto-fit, minmax(190px, 1fr)); gap: 0.9rem; margin-bottom: 0.9rem; }
    .sr-kpis > div { background: #fff; border: 1px solid #e6eaf2; border-radius: 16px; padding: 0.9rem 1.1rem; display: flex; flex-direction: column; gap: 0.15rem; box-shadow: 0 1px 2px rgba(15,23,42,.04), 0 8px 24px rgba(15,23,42,.05); }
    .sr-kpis span { font-size: 0.78rem; font-weight: 600; color: #64748b; }
    .sr-kpis strong { font-family: Sora, Inter, "Segoe UI", sans-serif; font-size: 1.4rem; font-weight: 800; color: #0b2545; letter-spacing: -0.01em; }
    .sr-kpis small { font-size: 0.76rem; color: #64748b; }
    .goal-kpi .bar { width: 100%; margin: 0.25rem 0; }
    .sr-table { min-width: 880px; }
    .sr-edit { min-width: 520px; }
    .sr-edit input { width: 140px; }
    .sr-edit tr.biz td { background: #f7f9fc; font-weight: 700; }
    .sr-table tr.none td { color: #64748b; font-style: italic; }
    .sr-table tr.clickable { cursor: pointer; }
    .rank { display: inline-grid; place-items: center; width: 22px; height: 22px; margin-right: 0.5rem; border-radius: 50%; background: #eef4ff; color: #1647b8; font-size: 0.72rem; font-weight: 700; }
    .sr-bar-col, .sr-goal-col { min-width: 160px; white-space: nowrap; }
    .bar { display: inline-block; vertical-align: middle; width: 100px; height: 8px; border-radius: 999px; background: #eef2f7; overflow: hidden; margin-right: 0.45rem; }
    .bar div { height: 100%; background: linear-gradient(90deg, #1647b8, #2f7bff); border-radius: 999px; }
    .bar.done div { background: linear-gradient(90deg, #15803d, #22c55e); }
    .sr-bar-col small, .sr-goal-col small { color: #64748b; }
    .goal-done { color: #15803d !important; font-weight: 700; }
    .sr-note { margin: 0.75rem 0 0; font-size: 0.8rem; color: #64748b; }
  `],
})
export class SellersReportComponent implements OnInit, OnChanges {
  /** Administrador: ve utilidad y comisiones de todos, configura y descarga. */
  @Input() admin = false;
  /** Comisiones y metas, si el negocio las usa. */
  readonly commissionsOn$ = inject(BusinessModulesService).on$('commissions');
  /** Se recarga cuando cambia (después de una venta). */
  @Input() refreshTrigger = 0;
  @Output() pick = new EventEmitter<SellerRow>();

  readonly NO_SELLER = NO_SELLER;
  readonly BUSINESS_GOAL = BUSINESS_GOAL;
  readonly presets: { key: Preset; label: string }[] = [
    { key: 'today', label: 'Hoy' }, { key: 'month', label: 'Este mes' }, { key: 'last', label: 'Mes pasado' },
  ];
  preset: Preset = 'month';
  from = '';
  to = '';
  report: SellerReport | null = null;
  loading = false;
  error = '';
  editing = false;
  editLoading = false;
  saving = false;
  editRows: EditRow[] = [];
  private ready = false;

  constructor(private sellers: SellersService) {}

  get showCommission(): boolean {
    return !!this.report?.rows.some((r) => r.commission !== null && (this.admin || (r.commissionPercent || 0) > 0));
  }

  get hasGoals(): boolean {
    return !!this.report?.rows.some((r) => r.goal) || !!this.report?.totals.goal;
  }

  get showGoals(): boolean {
    return !!this.report?.goalMonths && !!this.report.rows.some((r) => r.goal);
  }

  ngOnInit(): void {
    this.ready = true;
    this.setPreset('month');
  }

  ngOnChanges(): void {
    if (this.ready) this.load();
  }

  setPreset(p: Preset): void {
    this.preset = p;
    const today = todayLocal();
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

  /** Equipo + meta del negocio, con lo ya configurado. */
  openEditor(): void {
    this.editing = true;
    this.editLoading = true;
    forkJoin([this.sellers.list(), this.sellers.settings()]).subscribe({
      next: ([team, settings]) => {
        const cfg = new Map(settings.map((s) => [s.sellerId, s]));
        const row = (sellerId: string, name: string, role?: string | null): EditRow => {
          const c = cfg.get(sellerId);
          const pct = c ? Number(c.commissionPercent) || 0 : 0;
          const goal = c?.monthlyGoal ?? null;
          return { sellerId, name, role, pct, goal, orig: JSON.stringify([pct, goal]) };
        };
        const rows = [row(BUSINESS_GOAL, 'Meta de todo el negocio')];
        for (const s of team) rows.push(row(s.id, s.name, s.role));
        // Vendedores configurados que ya no están en el equipo
        for (const s of settings) if (s.sellerId !== BUSINESS_GOAL && !team.some((t) => t.id === s.sellerId)) rows.push(row(s.sellerId, s.sellerName || 'Vendedor'));
        this.editRows = rows;
        this.editLoading = false;
      },
      error: () => { this.editLoading = false; this.editing = false; Swal.fire({ customClass: { popup: 'io-swal' }, icon: 'error', title: 'No se pudo cargar la configuración' }); },
    });
  }

  saveEditor(): void {
    const changed = this.editRows.filter((e) => JSON.stringify([Number(e.pct) || 0, e.goal === null || (e.goal as any) === '' ? null : Number(e.goal)]) !== e.orig);
    const bad = changed.find((e) => (Number(e.pct) || 0) < 0 || (Number(e.pct) || 0) > 50 || (e.goal !== null && (e.goal as any) !== '' && Number(e.goal) < 0));
    if (bad) { Swal.fire({ customClass: { popup: 'io-swal' }, icon: 'warning', title: 'Revisa los valores', text: `${bad.name}: la comisión va de 0 a 50 % y la meta no puede ser negativa.` }); return; }
    if (!changed.length) { this.editing = false; return; }
    this.saving = true;
    forkJoin(changed.map((e) => this.sellers.saveSetting(e.sellerId, {
      sellerName: e.sellerId === BUSINESS_GOAL ? undefined : e.name,
      commissionPercent: e.sellerId === BUSINESS_GOAL ? undefined : Number(e.pct) || 0,
      monthlyGoal: e.goal === null || (e.goal as any) === '' || Number(e.goal) === 0 ? null : Number(e.goal),
    }))).subscribe({
      next: () => {
        this.saving = false;
        this.editing = false;
        Swal.fire({ customClass: { popup: 'io-swal' }, icon: 'success', title: 'Comisiones y metas guardadas', timer: 1600, showConfirmButton: false });
        this.load();
      },
      error: (err) => { this.saving = false; Swal.fire({ customClass: { popup: 'io-swal' }, icon: 'error', title: 'No se pudo guardar', text: err?.error?.message || 'Intenta de nuevo.' }); },
    });
  }

  excel(): void {
    if (this.report) downloadSellersXlsx(this.report);
  }

  min100(n: number | null | undefined): number {
    return Math.min(100, Math.max(0, Number(n) || 0));
  }

  money(n: number | null | undefined): string {
    return new Intl.NumberFormat('es-CO', { style: 'currency', currency: 'COP', minimumFractionDigits: 0 }).format(Number(n) || 0);
  }
}
