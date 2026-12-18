import Swal from 'sweetalert2';
import { firstValueFrom } from 'rxjs';
import { CashService, methodOptions } from '../services/cash.service';
import { PayablesService, PurchaseInvoice, SupplierPayment } from '../services/payables.service';

const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
const cop = (n: number) => new Intl.NumberFormat('es-CO', { style: 'currency', currency: 'COP', minimumFractionDigits: 0 }).format(n || 0);

/**
 * Abono a una factura de compra: valor (por defecto el saldo), medio de pago
 * configurado, referencia si el medio la pide y, en efectivo, si sale de la caja
 * abierta (queda como gasto en el arqueo). Devuelve el abono o null si se canceló.
 */
export async function paySupplierInvoice(
  invoice: PurchaseInvoice,
  payables: PayablesService,
  cash: CashService,
): Promise<{ payment: SupplierPayment; invoice: PurchaseInvoice } | null> {
  const configured = cash.cachedMethods ?? await firstValueFrom(cash.listMethods()).catch(() => null);
  const options = methodOptions(configured);
  const hasCash = options.some((o) => o.kind === 'EFECTIVO');
  const pick = options.find((o) => o.kind === 'TRANSFERENCIA') || options[0];

  const res = await Swal.fire({
    customClass: { popup: 'io-swal' },
    title: `Abonar a ${esc(invoice.supplierName || 'proveedor')}`,
    html: `
      <div style="text-align:left;font-size:14px">
        <p style="margin:0 0 10px;color:#6b7280">${esc(invoice.code)} · factura ${esc(invoice.supplierInvoiceNumber)} · saldo <strong style="color:#111827">${cop(invoice.balance)}</strong></p>
        <label for="sp-amount" style="font-weight:600;font-size:13px">Valor</label>
        <input id="sp-amount" type="number" min="1" step="1" class="swal2-input" style="margin:4px 0 10px;width:100%" value="${Math.round(invoice.balance * 100) / 100}">
        <label for="sp-method" style="font-weight:600;font-size:13px">Medio de pago</label>
        <select id="sp-method" class="swal2-select" style="margin:4px 0 10px;width:100%">
          ${options.map((o) => `<option value="${esc(o.key)}" ${o === pick ? 'selected' : ''}>${esc(o.label)}</option>`).join('')}
        </select>
        <label for="sp-ref" style="font-weight:600;font-size:13px">Referencia <span id="sp-ref-req" style="color:#dc2626"></span></label>
        <input id="sp-ref" maxlength="80" class="swal2-input" style="margin:4px 0 10px;width:100%" placeholder="N° de transferencia, comprobante…">
        <label id="sp-cash-row" style="display:${hasCash ? 'flex' : 'none'};gap:8px;align-items:center;font-size:13px;margin:2px 0 10px">
          <input id="sp-cash" type="checkbox"> Sale del efectivo de mi caja abierta (queda como gasto)
        </label>
        <label for="sp-notes" style="font-weight:600;font-size:13px">Nota</label>
        <input id="sp-notes" maxlength="300" class="swal2-input" style="margin:4px 0 0;width:100%" placeholder="Opcional">
      </div>`,
    showCancelButton: true,
    confirmButtonText: 'Registrar abono',
    cancelButtonText: 'Cancelar',
    focusConfirm: false,
    showLoaderOnConfirm: true,
    allowOutsideClick: () => !Swal.isLoading(),
    didOpen: () => {
      const sel = document.getElementById('sp-method') as HTMLSelectElement;
      const sync = () => {
        const o = options.find((x) => x.key === sel.value);
        const isCash = o?.kind === 'EFECTIVO';
        (document.getElementById('sp-cash-row') as HTMLElement).style.display = isCash ? 'flex' : 'none';
        if (!isCash) (document.getElementById('sp-cash') as HTMLInputElement).checked = false;
        (document.getElementById('sp-ref-req') as HTMLElement).textContent = o?.requiresReference ? '(obligatoria)' : '';
      };
      sel.addEventListener('change', sync);
      sync();
    },
    preConfirm: async () => {
      const amount = Number((document.getElementById('sp-amount') as HTMLInputElement).value);
      const o = options.find((x) => x.key === (document.getElementById('sp-method') as HTMLSelectElement).value)!;
      const reference = (document.getElementById('sp-ref') as HTMLInputElement).value.trim();
      const fromCash = (document.getElementById('sp-cash') as HTMLInputElement).checked;
      const notes = (document.getElementById('sp-notes') as HTMLInputElement).value.trim();
      if (!(amount > 0)) return Swal.showValidationMessage('Escribe el valor del abono.');
      if (amount > invoice.balance + 0.005) return Swal.showValidationMessage(`El abono no puede pasar del saldo (${cop(invoice.balance)}).`);
      if (o.requiresReference && !reference) return Swal.showValidationMessage(`${o.label} pide la referencia del pago.`);
      try {
        return await firstValueFrom(payables.pay(invoice.id, {
          amount,
          ...(o.id ? { paymentMethodId: o.id } : { method: o.kind }),
          reference: reference || undefined,
          fromCash: fromCash || undefined,
          notes: notes || undefined,
        }));
      } catch (err: any) {
        const msg = err?.error?.message;
        return Swal.showValidationMessage(Array.isArray(msg) ? msg.join(' ') : msg || 'No se pudo registrar el abono.');
      }
    },
  });
  if (!res.isConfirmed || !res.value) return null;
  const done = res.value as { payment: SupplierPayment; invoice: PurchaseInvoice };
  await Swal.fire({
    customClass: { popup: 'io-swal' },
    icon: 'success',
    title: `Abono ${done.payment.code}`,
    html: (done.invoice.status === 'PAGADA'
      ? `La factura ${esc(done.invoice.code)} quedó <strong>pagada</strong>.`
      : `Saldo pendiente: <strong>${cop(done.invoice.balance)}</strong>.`)
      + (done.payment.fromCash ? '<br><small>Quedó como gasto en tu caja.</small>' : ''),
    timer: 2600,
    showConfirmButton: false,
  });
  return done;
}
