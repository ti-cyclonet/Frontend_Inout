import { Component, Input, OnInit, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import Swal from 'sweetalert2';
import {
  WITHHOLDING_SIDE_LABEL, WITHHOLDING_TYPE_LABEL, WithholdingConcept, WithholdingConceptInput, WithholdingPeriod, WithholdingPreset,
  WithholdingSide, WithholdingType, WithholdingsService,
} from '../../shared/services/withholdings.service';

/**
 * Maestro de retenciones (Configuración). Las tarifas generales y el valor de
 * la UVT vienen de los parámetros del período: cada concepto guarda su base
 * mínima en UVT y, si se marca, usa la tarifa del período. Así, al abrir el
 * período del año nuevo, todo se actualiza sin tocar este maestro.
 */
@Component({
  selector: 'app-withholdings-settings',
  standalone: true,
  imports: [CommonModule],
  template: `
  <div class="io-form wh">
    <p class="wh-help">
      Las retenciones que practicas en tus <strong>compras</strong> (le descuentas al proveedor y lo declaras) y las que te practican tus clientes en las
      <strong>ventas de contado</strong>. La base mínima va en <strong>UVT</strong> y la tarifa general sale del <strong>período</strong>.
    </p>

    <div class="io-empty" *ngIf="loading">Cargando retenciones…</div>
    <div class="io-note danger" *ngIf="error">{{ error }}</div>

    <ng-container *ngIf="!loading && !error">
      <section class="wh-period" aria-label="Parámetros del período">
        <div class="wh-kpi" [class.missing]="!period?.uvt">
          <span>{{ period?.params?.uvt || 'Valor de la UVT' }}</span>
          <strong>{{ period?.uvt ? money(period!.uvt) : 'Sin configurar' }}</strong>
        </div>
        <div class="wh-kpi" [class.missing]="!period?.fuente">
          <span>{{ period?.params?.fuente || 'Retención en la Fuente (%)' }}</span>
          <strong>{{ period?.fuente ? pct(period!.fuente) : 'Sin configurar' }}</strong>
        </div>
        <div class="wh-kpi" [class.missing]="!period?.ica">
          <span>{{ period?.params?.ica || 'Retención ICA (%)' }}</span>
          <strong>{{ period?.ica ? pct(period!.ica) : 'Sin configurar' }}</strong>
        </div>
        <p class="wh-period-note">Se cambian en <strong>Parámetros del período</strong>. Las compras y ventas ya registradas guardan los valores de su día.</p>
      </section>

      <div class="io-empty" *ngIf="!concepts.length">
        <span class="io-empty-icon" aria-hidden="true">%</span>
        <strong>Aún no tienes retenciones</strong>
        <small>Empieza con las más comunes y ajústalas a tu caso (tu contador te dice cuáles aplican).</small>
        <button type="button" class="btn btn-primary btn-sm" *ngIf="isAdmin" (click)="addPresets()">Agregar las más comunes</button>
      </div>

      <div class="io-table-wrap" *ngIf="concepts.length">
        <table class="io-table wh-table">
          <thead>
            <tr><th>Retención</th><th class="num">Tarifa</th><th class="num">Base mínima</th><th>Aplica a</th><th>Código</th><th></th></tr>
          </thead>
          <tbody>
            <tr *ngFor="let c of concepts" [class.muted]="!c.active">
              <td>
                <b>{{ c.name }}</b>
                <span class="io-sub"><span class="io-tag info">{{ typeLabel(c.type) }}</span><span class="io-tag warn" *ngIf="!c.active">Inactiva</span></span>
                <span class="wh-problem" *ngIf="c.problem && c.active" role="note">{{ c.problem }}</span>
              </td>
              <td class="num">
                <ng-container *ngIf="c.usePeriodRate; else own">
                  {{ c.effectiveRate !== null ? pct(c.effectiveRate) : '—' }}
                  <span class="io-sub">del período</span>
                </ng-container>
                <ng-template #own>{{ pct(c.rate || 0) }}<span class="io-sub" *ngIf="c.type === 'IVA'">del IVA</span></ng-template>
              </td>
              <td class="num">
                <ng-container *ngIf="c.minBaseUvt > 0; else zero">
                  {{ uvt(c.minBaseUvt) }} UVT
                  <span class="io-sub">{{ c.minBase !== null ? '= ' + money(c.minBase) : 'falta la UVT' }}</span>
                </ng-container>
                <ng-template #zero>Desde el primer peso</ng-template>
              </td>
              <td>{{ sideLabel(c.appliesTo) }}</td>
              <td><span class="io-code" *ngIf="c.dianCode">{{ c.dianCode }}</span></td>
              <td>
                <div class="io-actions" *ngIf="isAdmin">
                  <button type="button" class="btn btn-outline-primary btn-sm" (click)="edit(c)" [disabled]="busy">Editar</button>
                  <button type="button" class="btn btn-sm" [class.btn-outline-danger]="c.active" [class.btn-outline-secondary]="!c.active" (click)="toggle(c)" [disabled]="busy">{{ c.active ? 'Desactivar' : 'Activar' }}</button>
                </div>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <div class="wh-foot" *ngIf="isAdmin && concepts.length">
        <button type="button" class="btn btn-primary btn-sm" (click)="edit(null)" [disabled]="busy">+ Retención</button>
      </div>
    </ng-container>
  </div>
  `,
  styles: [`
    .wh-help { margin: 0 0 1rem; color: #4b5878; font-size: 0.92rem; }
    .wh-period { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 0.75rem; margin-bottom: 1rem; }
    .wh-kpi { padding: 0.8rem 1rem; border: 1px solid #e6eaf2; border-radius: 16px; background: #fff; box-shadow: 0 1px 2px rgba(15,23,42,.04); }
    .wh-kpi span { display: block; font-size: 0.78rem; color: #4b5878; }
    .wh-kpi strong { font-family: Sora, Inter, "Segoe UI", sans-serif; font-size: 1.15rem; color: #0b1530; }
    .wh-kpi.missing { border-color: #f5c27a; background: #fff8ec; }
    .wh-kpi.missing strong { color: #a15c00; font-size: 0.98rem; }
    .wh-period-note { grid-column: 1 / -1; margin: 0; font-size: 0.82rem; color: #4b5878; }
    .wh-table { min-width: 760px; }
    .wh-problem { display: block; margin-top: 0.3rem; font-size: 0.8rem; color: #a15c00; }
    .wh-foot { display: flex; justify-content: flex-end; margin-top: 0.75rem; }
    @media (max-width: 720px) { .wh-period { grid-template-columns: 1fr; } }
  `],
})
export class WithholdingsSettingsComponent implements OnInit {
  @Input() isAdmin = false;
  private readonly api = inject(WithholdingsService);

  loading = false;
  busy = false;
  error = '';
  concepts: WithholdingConcept[] = [];
  presets: WithholdingPreset[] = [];
  period: WithholdingPeriod | null = null;

  ngOnInit(): void { this.load(); }

  load(): void {
    this.loading = true;
    this.error = '';
    this.api.list().subscribe({
      next: (r) => { this.concepts = r.concepts; this.presets = r.presets; this.period = r.period; this.loading = false; },
      error: (e) => { this.loading = false; this.error = this.msg(e, 'No se pudieron cargar las retenciones.'); },
    });
  }

  /** Crea las retenciones más comunes (el negocio las ajusta luego). */
  async addPresets(): Promise<void> {
    const rows = this.presets.map((p, i) => `<label class="pf-check"><input type="checkbox" id="whp-${i}" checked> <span>${this.esc(p.name)}
      <small>${p.usePeriodRate ? 'tarifa del período' : this.pct(p.rate || 0) + (p.type === 'IVA' ? ' del IVA' : '')} · ${p.uvt ? p.uvt + ' UVT' : 'sin base mínima'}</small></span></label>`).join('');
    const { isConfirmed } = await Swal.fire({
      customClass: { popup: 'io-swal' },
      title: 'Retenciones más comunes',
      html: `<div class="pf-form"><p class="pf-note">Tarifas del Estatuto Tributario. Revisa con tu contador cuáles aplican a tu negocio; luego puedes editarlas.</p>${rows}</div>`,
      showCancelButton: true, confirmButtonText: 'Agregar', cancelButtonText: 'Cancelar', focusConfirm: false,
      preConfirm: () => this.presets.some((_, i) => (document.getElementById(`whp-${i}`) as HTMLInputElement)?.checked) || (Swal.showValidationMessage('Elige al menos una.'), false),
    });
    if (!isConfirmed) return;
    const chosen = this.presets.filter((_, i) => (document.getElementById(`whp-${i}`) as HTMLInputElement)?.checked);
    this.busy = true;
    let failed = '';
    for (const p of chosen) {
      try {
        await new Promise<void>((resolve, reject) => this.api.create({
          type: p.type, name: p.name, appliesTo: p.appliesTo, minBaseUvt: p.uvt,
          ...(p.usePeriodRate ? { usePeriodRate: true } : { rate: p.rate || 0 }),
        }).subscribe({ next: () => resolve(), error: reject }));
      } catch (e) { failed = this.msg(e, 'No se pudo agregar una retención.'); }
    }
    this.busy = false;
    if (failed) this.fail('Algunas no se agregaron', failed);
    this.load();
  }

  async edit(c: WithholdingConcept | null): Promise<void> {
    const types: WithholdingType[] = ['FUENTE', 'IVA', 'ICA'];
    const sides: WithholdingSide[] = ['AMBAS', 'COMPRAS', 'VENTAS'];
    const opt = (v: string, label: string, sel: boolean) => `<option value="${v}"${sel ? ' selected' : ''}>${label}</option>`;
    const period = this.period;
    const { value } = await Swal.fire({
      customClass: { popup: 'io-swal' },
      title: c ? 'Editar retención' : 'Nueva retención',
      html: `<div class="pf-form pf-grid">
        <label for="wh-type">Tipo<select id="wh-type" class="swal2-select" ${c ? 'disabled' : ''}>${types.map((t) => opt(t, WITHHOLDING_TYPE_LABEL[t], (c?.type || 'FUENTE') === t)).join('')}</select></label>
        <label for="wh-side">Aplica a<select id="wh-side" class="swal2-select">${sides.map((s) => opt(s, WITHHOLDING_SIDE_LABEL[s], (c?.appliesTo || 'AMBAS') === s)).join('')}</select></label>
        <label class="full" for="wh-name">Nombre<input id="wh-name" class="swal2-input" maxlength="80" placeholder="Ej. Compras generales" value="${this.esc(c?.name || '')}"></label>
        <label class="full pf-check" for="wh-period"><input type="checkbox" id="wh-period" ${c?.usePeriodRate ? 'checked' : ''}> Usar la tarifa del período
          <small id="wh-period-hint"></small></label>
        <label for="wh-rate">Tarifa (%)<input id="wh-rate" class="swal2-input" type="number" min="0" max="100" step="0.001" value="${c?.rate ?? ''}"></label>
        <label for="wh-uvt">Base mínima (UVT)<input id="wh-uvt" class="swal2-input" type="number" min="0" step="1" value="${c?.minBaseUvt ?? 0}"></label>
        <label class="full" for="wh-code">Código DIAN o municipal (opcional)<input id="wh-code" class="swal2-input" maxlength="20" value="${this.esc(c?.dianCode || '')}"></label>
        <p class="pf-note full" id="wh-note"></p></div>`,
      showCancelButton: true, confirmButtonText: c ? 'Guardar' : 'Crear', cancelButtonText: 'Cancelar', focusConfirm: false,
      didOpen: () => {
        const $ = (id: string) => document.getElementById(id) as HTMLInputElement;
        const sync = () => {
          const type = $('wh-type').value as WithholdingType;
          const usePeriod = $('wh-period');
          const periodRate = type === 'FUENTE' ? period?.fuente : type === 'ICA' ? period?.ica : 0;
          usePeriod.disabled = type === 'IVA';
          if (type === 'IVA') usePeriod.checked = false;
          $('wh-rate').disabled = usePeriod.checked;
          $('wh-rate').placeholder = usePeriod.checked ? (periodRate ? `${periodRate} (del período)` : 'del período') : '';
          $('wh-period-hint').textContent = type === 'IVA' ? ' · ReteIVA no tiene tarifa en el período'
            : periodRate ? ` · hoy ${this.pct(periodRate)}` : ' · el período aún no la tiene configurada';
          const uvtN = Number($('wh-uvt').value) || 0;
          $('wh-note').textContent = (uvtN > 0
            ? (period?.uvt ? `Base mínima hoy: ${this.money(Math.round(uvtN * period.uvt))} (${uvtN} UVT × ${this.money(period.uvt)}).` : 'Configura el valor de la UVT en los parámetros del período.')
            : 'Sin base mínima: se retiene desde el primer peso.')
            + (type === 'ICA' ? ' El ICA se escribe en %: 9,66 por mil = 0,966 %.' : type === 'IVA' ? ' La tarifa es un % del IVA (por lo general 15 %).' : '');
        };
        ['wh-type', 'wh-period', 'wh-uvt'].forEach((id) => { $(id).addEventListener('change', sync); $(id).addEventListener('input', sync); });
        sync();
      },
      preConfirm: () => {
        const $ = (id: string) => document.getElementById(id) as HTMLInputElement;
        const name = $('wh-name').value.trim();
        const usePeriodRate = $('wh-period').checked;
        const rate = Number($('wh-rate').value);
        const uvtN = Number($('wh-uvt').value || 0);
        if (name.length < 3) { Swal.showValidationMessage('El nombre va de 3 a 80 caracteres.'); return false; }
        if (!usePeriodRate && !(rate > 0)) { Swal.showValidationMessage('Escribe la tarifa o usa la del período.'); return false; }
        if (!(uvtN >= 0)) { Swal.showValidationMessage('La base mínima no puede ser negativa.'); return false; }
        const body: WithholdingConceptInput = {
          name, appliesTo: $('wh-side').value as WithholdingSide, usePeriodRate, minBaseUvt: uvtN, dianCode: $('wh-code').value.trim(),
          ...(usePeriodRate ? {} : { rate }),
          ...(c ? {} : { type: $('wh-type').value as WithholdingType }),
        };
        return body;
      },
    });
    if (!value) return;
    this.busy = true;
    const req = c ? this.api.update(c.id, value) : this.api.create(value);
    req.subscribe({
      next: () => { this.busy = false; this.toast(c ? 'Retención guardada' : 'Retención creada'); this.load(); },
      error: (e) => { this.busy = false; this.fail('No se pudo guardar', this.msg(e, 'Intenta de nuevo.')); },
    });
  }

  async toggle(c: WithholdingConcept): Promise<void> {
    if (c.active) {
      const r = await Swal.fire({
        customClass: { popup: 'io-swal io-swal-danger' }, icon: 'warning', title: `Desactivar «${c.name}»`,
        text: 'No se ofrecerá en compras ni ventas nuevas. Lo ya registrado no cambia.',
        showCancelButton: true, confirmButtonText: 'Desactivar', cancelButtonText: 'Cancelar',
      });
      if (!r.isConfirmed) return;
    }
    this.busy = true;
    this.api.update(c.id, { active: !c.active }).subscribe({
      next: () => { this.busy = false; this.load(); },
      error: (e) => { this.busy = false; this.fail('No se pudo cambiar', this.msg(e, 'Intenta de nuevo.')); },
    });
  }

  typeLabel(t: WithholdingType): string { return WITHHOLDING_TYPE_LABEL[t]; }
  sideLabel(s: WithholdingSide): string { return WITHHOLDING_SIDE_LABEL[s]; }
  money(n: number): string { return `$ ${Math.round(Number(n) || 0).toLocaleString('es-CO')}`; }
  pct(n: number): string { return `${Number(n).toLocaleString('es-CO', { maximumFractionDigits: 4 })} %`; }
  uvt(n: number): string { return Number(n).toLocaleString('es-CO', { maximumFractionDigits: 2 }); }
  private esc(s: string): string { return String(s).replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]!)); }
  private msg(e: any, fallback: string): string { const m = e?.error?.message; return Array.isArray(m) ? m.join(' ') : m || fallback; }
  private fail(title: string, text: string): void { Swal.fire({ customClass: { popup: 'io-swal' }, icon: 'error', title, text }); }
  private toast(title: string): void { Swal.fire({ toast: true, position: 'top-end', icon: 'success', timer: 1800, showConfirmButton: false, title }); }
}
