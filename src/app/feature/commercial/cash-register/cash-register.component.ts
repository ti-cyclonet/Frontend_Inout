import { Component, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import Swal from 'sweetalert2';
import {
  CashCurrent, CashCut, CashMovement, CashService, CashSession, CashSessionDetail, CashSummary, MOVEMENT_LABELS,
} from '../../../shared/services/cash.service';
import { PermissionsService } from '../../../shared/services/permissions.service';

const money = (n: number | null | undefined) => `$ ${Math.round(Number(n) || 0).toLocaleString('es-CO')}`;
const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
const when = (d: string | null | undefined) => (d ? new Date(d).toLocaleString('es-CO', { dateStyle: 'short', timeStyle: 'short' }) : '—');

/**
 * Caja: abrir con una base, registrar retiros, gastos e ingresos de efectivo,
 * corte parcial (X) y cierre (Z) con el efectivo contado y la diferencia.
 * Las ventas, abonos y pagos de pedidos que registra quien abrió la caja
 * quedan en ella (backend: cash).
 */
@Component({
  selector: 'app-cash-register',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './cash-register.component.html',
  styleUrls: ['./cash-register.component.css'],
})
export class CashRegisterComponent implements OnInit {
  readonly money = money;
  readonly when = when;
  readonly movementLabels = MOVEMENT_LABELS;

  loading = true;
  current: CashCurrent | null = null;
  history: CashSession[] = [];
  busy = false;

  // Apertura
  registerName = 'Caja principal';
  openingCash: number | null = null;

  // Detalle de una caja del historial
  viewing: CashSessionDetail | null = null;

  constructor(private cash: CashService, public permissions: PermissionsService) {}

  get canOperate(): boolean {
    return this.permissions.isAdmin || this.permissions.isOperator;
  }

  get session(): CashSessionDetail | null {
    return this.current?.session || null;
  }

  get s(): CashSummary | null {
    return this.session?.summary || null;
  }

  /** Otras cajas abiertas del negocio (no la mía). */
  get othersOpen(): CashSession[] {
    return (this.current?.open || []).filter((x) => x.id !== this.session?.id);
  }

  ngOnInit(): void {
    this.refresh();
  }

  refresh(): void {
    this.loading = true;
    this.cash.current().subscribe({
      next: (c) => { this.current = c; this.loading = false; },
      error: (e) => { this.loading = false; this.fail(e, 'No se pudo cargar la caja'); },
    });
    this.cash.list().subscribe({ next: (h) => (this.history = h), error: () => (this.history = []) });
  }

  openCash(): void {
    const base = Number(this.openingCash);
    if (!(base >= 0) || this.openingCash === null) {
      Swal.fire({ customClass: { popup: 'io-swal' }, icon: 'warning', title: 'Escribe la base', text: 'Es el efectivo con el que empiezas (el sencillo). Puede ser 0.' });
      return;
    }
    this.busy = true;
    this.cash.open(this.registerName.trim() || 'Caja principal', base).subscribe({
      next: () => { this.busy = false; this.openingCash = null; this.refresh(); },
      error: (e) => { this.busy = false; this.fail(e, 'No se pudo abrir la caja'); },
    });
  }

  async movement(type: 'RETIRO' | 'GASTO' | 'INGRESO'): Promise<void> {
    if (!this.session) return;
    const titles = { RETIRO: 'Retiro de efectivo', GASTO: 'Gasto pagado de la caja', INGRESO: 'Ingreso de efectivo' };
    const hints = {
      RETIRO: 'Dinero que sacas de la caja (ej. exceso de efectivo, consignación).',
      GASTO: 'Algo que pagas con el efectivo de la caja (ej. domicilio, aseo, un proveedor).',
      INGRESO: 'Efectivo que entra sin ser una venta (ej. más sencillo).',
    };
    const who = type === 'INGRESO' ? 'Quién lo trae (opcional)' : 'Quién lo recibe (opcional)';
    const { value } = await Swal.fire({
      customClass: { popup: 'io-swal' },
      title: titles[type],
      html: `
        <p class="cr-swal-hint">${hints[type]}${type !== 'INGRESO' ? `<br>En la caja debería haber <strong>${money(this.s?.expectedCash)}</strong>.` : ''}</p>
        <label class="cr-swal-label" for="cr-amount">Valor</label>
        <input id="cr-amount" type="number" min="1" step="1" class="swal2-input cr-swal-input" placeholder="0">
        <label class="cr-swal-label" for="cr-reason">Motivo</label>
        <input id="cr-reason" maxlength="200" class="swal2-input cr-swal-input" placeholder="${type === 'GASTO' ? 'Ej. pago del domicilio' : 'Ej. exceso de efectivo'}">
        <label class="cr-swal-label" for="cr-person">${who}</label>
        <input id="cr-person" maxlength="120" class="swal2-input cr-swal-input">`,
      showCancelButton: true,
      confirmButtonText: 'Registrar',
      cancelButtonText: 'Cancelar',
      focusConfirm: false,
      preConfirm: () => {
        const amount = Number((document.getElementById('cr-amount') as HTMLInputElement).value);
        const reason = (document.getElementById('cr-reason') as HTMLInputElement).value.trim();
        const person = (document.getElementById('cr-person') as HTMLInputElement).value.trim();
        if (!(amount > 0)) { Swal.showValidationMessage('Escribe un valor mayor a cero.'); return false; }
        if (!reason) { Swal.showValidationMessage('Escribe el motivo.'); return false; }
        return { amount, reason, person };
      },
    });
    if (!value) return;
    this.busy = true;
    this.cash.addMovement(this.session.id, { type, ...value, person: value.person || undefined }).subscribe({
      next: (m) => {
        this.busy = false;
        this.refresh();
        Swal.fire({
          customClass: { popup: 'io-swal' },
          icon: 'success', title: `${MOVEMENT_LABELS[type]} ${m.code}`, text: `${money(m.amount)} · ${m.reason}`,
          showCancelButton: true, confirmButtonText: 'Imprimir recibo', cancelButtonText: 'Listo',
        }).then((r) => { if (r.isConfirmed) this.printMovement(m, this.session!); });
      },
      error: (e) => { this.busy = false; this.fail(e, 'No se pudo registrar'); },
    });
  }

  async cutX(): Promise<void> {
    if (!this.session) return;
    const { value, isConfirmed } = await Swal.fire({
      customClass: { popup: 'io-swal' },
      title: 'Corte parcial (X)',
      html: `
        <p class="cr-swal-hint">Un corte para revisar la caja sin cerrarla (ej. al cambiar de turno). Si cuentas el efectivo, InOut te dice si cuadra.</p>
        <p class="cr-swal-hint">Efectivo esperado: <strong>${money(this.s?.expectedCash)}</strong></p>
        <label class="cr-swal-label" for="cr-counted">Efectivo contado (opcional, base incluida)</label>
        <input id="cr-counted" type="number" min="0" step="1" class="swal2-input cr-swal-input" placeholder="Sin contar">`,
      showCancelButton: true,
      confirmButtonText: 'Hacer corte X',
      cancelButtonText: 'Cancelar',
      preConfirm: () => {
        const raw = (document.getElementById('cr-counted') as HTMLInputElement).value;
        if (raw === '') return { counted: null };
        const counted = Number(raw);
        if (!(counted >= 0)) { Swal.showValidationMessage('El conteo no es válido.'); return false; }
        return { counted };
      },
    });
    if (!isConfirmed || !value) return;
    this.busy = true;
    this.cash.cutX(this.session.id, value.counted).subscribe({
      next: ({ cut }) => { this.busy = false; const s = this.session!; this.refresh(); this.showCut(cut, s); },
      error: (e) => { this.busy = false; this.fail(e, 'No se pudo hacer el corte'); },
    });
  }

  async closeCash(): Promise<void> {
    if (!this.session) return;
    const expected = this.s?.expectedCash || 0;
    const { value, isConfirmed } = await Swal.fire({
      customClass: { popup: 'io-swal' },
      title: `Cerrar ${esc(this.session.registerName)} (Z)`,
      html: `
        <p class="cr-swal-hint">Cuenta <strong>todo el efectivo del cajón, base incluida</strong>. Después de cerrar ya no se pueden registrar cobros en esta caja.</p>
        <p class="cr-swal-hint">Efectivo esperado: <strong>${money(expected)}</strong></p>
        <label class="cr-swal-label" for="cr-counted">Efectivo contado</label>
        <input id="cr-counted" type="number" min="0" step="1" class="swal2-input cr-swal-input" placeholder="0">
        <p id="cr-diff" class="cr-swal-diff"></p>
        <label class="cr-swal-label" for="cr-notes">Observaciones (opcional)</label>
        <textarea id="cr-notes" maxlength="1000" class="swal2-textarea cr-swal-input" placeholder="Ej. faltante por un vuelto mal dado"></textarea>`,
      showCancelButton: true,
      confirmButtonText: 'Cerrar caja',
      cancelButtonText: 'Cancelar',
      didOpen: () => {
        const input = document.getElementById('cr-counted') as HTMLInputElement;
        const out = document.getElementById('cr-diff')!;
        input.addEventListener('input', () => {
          if (input.value === '') { out.textContent = ''; return; }
          const d = Math.round(Number(input.value) - expected);
          out.textContent = d === 0 ? 'Cuadra exacto ✓' : d > 0 ? `Sobran ${money(d)}` : `Faltan ${money(-d)}`;
          out.className = `cr-swal-diff ${d === 0 ? 'ok' : 'off'}`;
        });
      },
      preConfirm: () => {
        const raw = (document.getElementById('cr-counted') as HTMLInputElement).value;
        const counted = Number(raw);
        if (raw === '' || !(counted >= 0)) { Swal.showValidationMessage('Escribe el efectivo que contaste.'); return false; }
        return { counted, notes: (document.getElementById('cr-notes') as HTMLTextAreaElement).value.trim() };
      },
    });
    if (!isConfirmed || !value) return;
    this.busy = true;
    const s = this.session;
    this.cash.close(s.id, value.counted, value.notes || undefined).subscribe({
      next: ({ cut }) => { this.busy = false; this.refresh(); this.showCut(cut, s); },
      error: (e) => { this.busy = false; this.fail(e, 'No se pudo cerrar la caja'); },
    });
  }

  private showCut(cut: CashCut, session: CashSession): void {
    const d = cut.difference;
    const result = d === null ? 'Sin conteo' : Math.round(d) === 0 ? 'Cuadra exacto ✓' : d > 0 ? `Sobran ${money(d)}` : `Faltan ${money(-d)}`;
    Swal.fire({
      customClass: { popup: 'io-swal' },
      icon: d === null || Math.round(d) === 0 ? 'success' : 'warning',
      title: cut.kind === 'Z' ? `Caja ${session.code} cerrada` : `Corte X${cut.number} hecho`,
      html: `Efectivo esperado <strong>${money(cut.expectedCash)}</strong>${cut.countedCash !== null ? ` · contado <strong>${money(cut.countedCash)}</strong>` : ''}<br>${result}`,
      showCancelButton: true,
      confirmButtonText: `Imprimir ${cut.kind}`,
      cancelButtonText: 'Listo',
    }).then((r) => { if (r.isConfirmed) this.printCut(cut, session); });
  }

  view(h: CashSession): void {
    this.cash.detail(h.id).subscribe({
      next: (d) => (this.viewing = d),
      error: (e) => this.fail(e, 'No se pudo abrir la caja'),
    });
  }

  diffText(d: number | null | undefined): string {
    if (d === null || d === undefined) return '—';
    const r = Math.round(d);
    return r === 0 ? 'Cuadra' : r > 0 ? `+${money(r)}` : `−${money(-r)}`;
  }

  diffClass(d: number | null | undefined): string {
    if (d === null || d === undefined) return '';
    return Math.round(d) === 0 ? 'cr-ok' : 'cr-off';
  }

  // ───────────── Impresión (tiquete de 80 mm) ─────────────

  printCut(cut: CashCut, session: CashSession): void {
    const s = cut.summary;
    const title = cut.kind === 'Z' ? 'CIERRE DE CAJA (Z)' : `CORTE PARCIAL (X${cut.number})`;
    const rows = (pairs: [string, string][]) => pairs.map(([a, b]) => `<tr><td>${esc(a)}</td><td class="r">${esc(b)}</td></tr>`).join('');
    const body = `
      <h1>${title}</h1>
      <p class="c">${esc(session.registerName)} · ${esc(session.code)}</p>
      <table>${rows([
        ['Abrió', `${session.openedByEmail || '—'}`],
        ['Apertura', when(session.openedAt)],
        ['Corte', when(cut.createdAt)],
        ['Hizo el corte', cut.createdByEmail || '—'],
        ['Facturas', s.sales.firstInvoice ? `${s.sales.firstInvoice} a ${s.sales.lastInvoice}` : 'Ninguna'],
      ])}</table>
      <h2>Ventas</h2>
      <table>${rows([
        [`Ventas (${s.sales.count})`, money(s.sales.total)],
        [`  De contado`, money(s.sales.cashSalesTotal)],
        [`  A crédito (${s.sales.creditCount})`, money(s.sales.creditTotal)],
        [`Anuladas (${s.sales.voidedCount})`, money(s.sales.voidedTotal)],
        [`Abonos de cartera (${s.creditPayments.count})`, money(s.creditPayments.total)],
        [`Pagos de pedidos (${s.orderPayments.count})`, money(s.orderPayments.total)],
      ])}</table>
      <h2>Por medio de pago</h2>
      <table>${rows(s.byMethod.map((m) => [`${m.name} (${m.count})`, money(m.amount)] as [string, string]))}
        <tr class="t"><td>Total cobrado</td><td class="r">${money(s.collected)}</td></tr>
        ${s.commissionTotal ? `<tr><td>Comisión estimada</td><td class="r">${money(s.commissionTotal)}</td></tr>` : ''}
      </table>
      ${s.bySeller?.length ? `<h2>Por vendedor</h2>
      <table>${rows(s.bySeller.map((v) => [`${v.name} (${v.count})`, money(v.total)] as [string, string]))}</table>` : ''}
      <h2>Efectivo</h2>
      <table>${rows([
        ['Base', money(s.openingCash)],
        ['+ Cobrado en efectivo', money(s.cashIn)],
        ['+ Ingresos', money(s.movements.deposits)],
        ['− Retiros', money(s.movements.withdrawals)],
        ['− Gastos', money(s.movements.expenses)],
      ])}
        <tr class="t"><td>Efectivo esperado</td><td class="r">${money(cut.expectedCash)}</td></tr>
        <tr><td>Efectivo contado</td><td class="r">${cut.countedCash === null ? 'Sin contar' : money(cut.countedCash)}</td></tr>
        <tr class="t"><td>Diferencia</td><td class="r">${this.diffText(cut.difference)}</td></tr>
      </table>
      ${cut.kind === 'Z' && session.notes ? `<p>Obs.: ${esc(session.notes)}</p>` : ''}
      <p class="sign">_______________________<br>Firma del cajero</p>`;
    this.print(title, body);
  }

  printMovement(m: CashMovement, session: CashSession): void {
    const body = `
      <h1>RECIBO DE CAJA</h1>
      <p class="c">${esc(m.code)} · ${esc(MOVEMENT_LABELS[m.type])}</p>
      <table>
        <tr><td>Caja</td><td class="r">${esc(session.registerName)} (${esc(session.code)})</td></tr>
        <tr><td>Fecha</td><td class="r">${when(m.createdAt)}</td></tr>
        <tr><td>Registró</td><td class="r">${esc(m.createdByEmail || '—')}</td></tr>
        ${m.person ? `<tr><td>${m.type === 'INGRESO' ? 'Entrega' : 'Recibe'}</td><td class="r">${esc(m.person)}</td></tr>` : ''}
        <tr class="t"><td>Valor</td><td class="r">${money(m.amount)}</td></tr>
      </table>
      <p>Motivo: ${esc(m.reason)}</p>
      <p class="sign">_______________________<br>Firma de ${m.type === 'INGRESO' ? 'quien entrega' : 'quien recibe'}</p>`;
    this.print(`Recibo ${m.code}`, body);
  }

  private print(title: string, body: string): void {
    const w = window.open('', '_blank', 'width=420,height=720');
    if (!w) { Swal.fire({ customClass: { popup: 'io-swal' }, icon: 'info', title: 'Permite las ventanas emergentes', text: 'El navegador bloqueó la ventana de impresión.' }); return; }
    w.document.write(`<!DOCTYPE html><html lang="es"><head><meta charset="utf-8"><title>${esc(title)}</title><style>
      body{font-family:'Courier New',monospace;font-size:12px;width:72mm;margin:0 auto;padding:8px;color:#000}
      h1{font-size:14px;text-align:center;margin:4px 0}h2{font-size:12px;margin:10px 0 2px;border-bottom:1px dashed #000}
      table{width:100%;border-collapse:collapse}td{padding:1px 0;vertical-align:top}.r{text-align:right;white-space:nowrap}
      .c{text-align:center;margin:0 0 6px}.t td{font-weight:bold;border-top:1px dashed #000}.sign{margin-top:28px;text-align:center}
      @media print{@page{size:80mm auto;margin:0}}
    </style></head><body>${body}<script>window.onload=function(){window.print();}<\/script></body></html>`);
    w.document.close();
  }

  private fail(e: any, title: string): void {
    const msg = e?.error?.message;
    Swal.fire({ customClass: { popup: 'io-swal' }, icon: 'error', title, text: Array.isArray(msg) ? msg.join(' ') : msg || 'Intenta de nuevo.' });
  }
}
