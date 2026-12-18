import { Component, OnInit, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import Swal from 'sweetalert2';
import { WithholdingsReport, WithholdingsService } from '../../shared/services/withholdings.service';
import { DocumentsService } from '../../shared/services/documents.service';
import { PANEL_KIT } from '../../shared/components/panel-kit/panel-kit.components';
import { todayLocal } from '../../shared/utils/local-date';

type Side = 'purchases' | 'sales';

/**
 * Retenciones del período: las que practicas (compras, para declarar) y las
 * que te practicaron tus clientes (ventas, se descuentan en tu renta). Por
 * proveedor saca el certificado de retenciones en PDF.
 */
@Component({
  selector: 'app-withholdings-report',
  standalone: true,
  imports: [CommonModule, FormsModule, ...PANEL_KIT],
  template: `
  <div class="io-form io-view">
    <div class="io-toolbar">
      <div class="io-seg" role="tablist" aria-label="Retenciones">
        <button type="button" role="tab" [class.active]="side === 'purchases'" [attr.aria-selected]="side === 'purchases'" (click)="side = 'purchases'">Practicadas</button>
        <button type="button" role="tab" [class.active]="side === 'sales'" [attr.aria-selected]="side === 'sales'" (click)="side = 'sales'">Que me practicaron</button>
      </div>
      <div class="io-seg" role="group" aria-label="Período">
        <button type="button" *ngFor="let p of presets" [class.active]="preset === p.key" (click)="usePreset(p.key)">{{ p.label }}</button>
      </div>
      <label class="wr-date">Desde <input type="date" class="form-control form-control-sm" [(ngModel)]="from" (change)="preset = ''; load()"></label>
      <label class="wr-date">Hasta <input type="date" class="form-control form-control-sm" [(ngModel)]="to" (change)="preset = ''; load()"></label>
    </div>

    <div class="io-empty" *ngIf="loading">Cargando…</div>
    <div class="io-note danger" *ngIf="error" role="alert">{{ error }}</div>

    <ng-container *ngIf="report && !loading">
      <div class="pk">
        <div class="pk-grid">
          <app-pk-kpi icon="percent" tone="blue" [label]="side === 'purchases' ? 'Retenido a proveedores' : 'Te retuvieron'" [value]="money(data.total)">
            <span>{{ side === 'purchases' ? 'Lo declaras y lo pagas a la DIAN' : 'Se descuenta de tus impuestos' }}</span>
          </app-pk-kpi>
          <app-pk-kpi *ngFor="let t of data.byType" icon="receipt" [tone]="t.type === 'FUENTE' ? 'violet' : t.type === 'IVA' ? 'orange' : 'rose'" [label]="t.label" [value]="money(t.amount)">
            <span>{{ share(t.amount) }} del total</span>
          </app-pk-kpi>
        </div>
      </div>

      <div class="io-empty" *ngIf="!data.byConcept.length">
        <span class="io-empty-icon" aria-hidden="true">%</span>
        <strong>Sin retenciones en este período</strong>
        <small>{{ side === 'purchases' ? 'Se registran al guardar una compra con retenciones.' : 'Se registran en las ventas de contado cuando el cliente te retiene.' }}</small>
      </div>

      <div class="wr-grid" *ngIf="data.byConcept.length">
        <section class="io-card">
          <div class="io-card-head"><h3>Por concepto</h3></div>
          <div class="io-table-wrap">
            <table class="io-table">
              <thead><tr><th>Concepto</th><th class="num">Tarifa</th><th class="num">Base</th><th class="num">Retenido</th></tr></thead>
              <tbody>
                <tr *ngFor="let c of data.byConcept">
                  <td><b>{{ c.name }}</b><span class="io-sub">{{ c.typeLabel }}<ng-container *ngIf="c.dianCode"> · {{ c.dianCode }}</ng-container> · {{ c.count }} doc.</span></td>
                  <td class="num">{{ rate(c.rate) }} %</td>
                  <td class="num">{{ money(c.base) }}</td>
                  <td class="num"><b>{{ money(c.amount) }}</b></td>
                </tr>
              </tbody>
            </table>
          </div>
        </section>

        <section class="io-card">
          <div class="io-card-head"><h3>{{ side === 'purchases' ? 'Por proveedor' : 'Por cliente' }}</h3></div>
          <div class="io-table-wrap">
            <table class="io-table">
              <thead><tr><th>{{ side === 'purchases' ? 'Proveedor' : 'Cliente' }}</th><th class="num">Retenido</th><th *ngIf="side === 'purchases'"></th></tr></thead>
              <tbody>
                <tr *ngFor="let p of data.byParty">
                  <td><b>{{ p.name }}</b><span class="io-sub">{{ p.documentNumber || 'Sin documento' }} · {{ p.count }} doc.</span></td>
                  <td class="num"><b>{{ money(p.amount) }}</b></td>
                  <td *ngIf="side === 'purchases'">
                    <button type="button" class="btn btn-outline-primary btn-sm" *ngIf="p.id" (click)="certificate(p.id)" [disabled]="busy === p.id">
                      {{ busy === p.id ? 'Generando…' : 'Certificado' }}
                    </button>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </ng-container>
  </div>
  `,
  styles: [`
    .wr-date { display: inline-flex; align-items: center; gap: 0.4rem; font-size: 0.82rem; color: #4b5878; }
    .wr-date input { width: 150px; }
    .wr-grid { display: grid; grid-template-columns: minmax(0, 3fr) minmax(0, 2fr); gap: 1rem; }
    @media (max-width: 980px) { .wr-grid { grid-template-columns: 1fr; } }
  `],
})
export class WithholdingsReportComponent implements OnInit {
  private readonly api = inject(WithholdingsService);
  private readonly documents = inject(DocumentsService);

  readonly presets = [
    { key: 'month', label: 'Este mes' },
    { key: 'prev', label: 'Mes pasado' },
    { key: 'bimester', label: 'Bimestre' },
    { key: 'year', label: 'Año' },
  ];
  preset = 'month';
  side: Side = 'purchases';
  from = '';
  to = '';
  loading = false;
  busy = '';
  error = '';
  report: WithholdingsReport | null = null;

  get data() { return this.report![this.side]; }

  ngOnInit(): void { this.usePreset('month'); }

  /** Rangos de declaración: mes (retención en la fuente), bimestre (ICA en muchos municipios), año. */
  usePreset(key: string): void {
    this.preset = key;
    const today = todayLocal();
    const [y, m] = today.split('-').map(Number);
    const iso = (yy: number, mm: number, dd: number) => `${yy}-${String(mm).padStart(2, '0')}-${String(dd).padStart(2, '0')}`;
    const last = (yy: number, mm: number) => new Date(yy, mm, 0).getDate();
    if (key === 'prev') {
      const py = m === 1 ? y - 1 : y; const pm = m === 1 ? 12 : m - 1;
      this.from = iso(py, pm, 1); this.to = iso(py, pm, last(py, pm));
    } else if (key === 'bimester') {
      const start = m % 2 === 1 ? m : m - 1;
      this.from = iso(y, start, 1); this.to = iso(y, start + 1, last(y, start + 1));
    } else if (key === 'year') {
      this.from = iso(y, 1, 1); this.to = today;
    } else {
      this.from = iso(y, m, 1); this.to = today;
    }
    this.load();
  }

  load(): void {
    if (!this.from || !this.to) return;
    this.loading = true;
    this.error = '';
    this.api.report(this.from, this.to).subscribe({
      next: (r) => { this.report = r; this.loading = false; },
      error: (e) => {
        this.loading = false;
        this.report = null;
        this.error = e?.status === 403 ? 'Solo el administrador o un consultor ven el informe de retenciones.' : this.msg(e, 'No se pudo cargar el informe.');
      },
    });
  }

  certificate(supplierId: string): void {
    this.busy = supplierId;
    this.api.certificate(supplierId, this.from, this.to).subscribe({
      next: async (c) => {
        try { await this.documents.generateWithholdingCertificate(c); } finally { this.busy = ''; }
      },
      error: (e) => {
        this.busy = '';
        Swal.fire({ customClass: { popup: 'io-swal' }, icon: 'error', title: 'No se pudo generar', text: this.msg(e, 'Intenta de nuevo.') });
      },
    });
  }

  share(n: number): string {
    const t = this.data.total;
    return t ? `${Math.round((n / t) * 100)} %` : '0 %';
  }

  rate(n: number): string { return Number(n).toLocaleString('es-CO', { maximumFractionDigits: 4 }); }
  money(n: number): string { return `$ ${Math.round(Number(n) || 0).toLocaleString('es-CO')}`; }
  private msg(e: any, fallback: string): string { const m = e?.error?.message; return Array.isArray(m) ? m.join(' ') : m || fallback; }
}
