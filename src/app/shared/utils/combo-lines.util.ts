import { formatCop } from './currency.util';
import { customText } from './order-custom';

/**
 * Las ventas y pedidos guardan un combo como las líneas de sus componentes
 * (cada una con `combo.groupId`), para que el stock y el Kardex funcionen por
 * producto. Para MOSTRARLAS se agrupan en una sola línea "Combo X" con lo que
 * incluye. Mismo criterio que el backend (combos/combo-lines.ts).
 */
export interface DisplayLine {
  name: string;
  quantity: number;
  unitPrice: number;
  subtotal: number;
  /** Precio normal por unidad, si hubo promoción. */
  listPrice?: number;
  /** Nombre de la promoción aplicada. */
  promotionName?: string;
  /** Combo: lo que incluye ("1 x Hamburguesa"). */
  components?: string[];
  /** Unidades por fabricar (pedidos bajo pedido). */
  toManufacture?: number;
  /** Producto "para armar": lo escogido ("Proteínas: Pollo, Cerdo"). */
  options?: string[];
  /** Material de reventa: de qué lote(s) salió ("Lote L-123 · vence 31/08/2027"). */
  lots?: string;
}

/** Lo escogido en una línea: ["Proteínas: Pollo, Cerdo", "Adiciones: Queso (+$3.000)"]. Mismo criterio que el backend (products/product-choices.ts). */
export function choicesText(choices: any): string[] {
  if (!Array.isArray(choices)) return [];
  return choices
    .filter((c: any) => c && typeof c.group === 'string' && Array.isArray(c.options) && c.options.length)
    .map((c: any) => `${c.group}: ${c.options
      .map((o: string, i: number) => (Number(c.prices?.[i]) > 0 ? `${o} (+${formatCop(c.prices[i])})` : o))
      .join(', ')}`);
}

/** Lo escogido ("Proteínas: Pollo") y las condiciones de la prenda ("Talla: M", "Tela: Lino"). */
function lineOptions(it: any): string[] {
  return [...choicesText(it?.choices), ...customText(it?.custom)];
}

const num = (v: any) => Number(v) || 0;
const lineSubtotal = (it: any) => num(it?.subtotal) || num(it?.total) || num(it?.quantity) * num(it?.unitPrice);

/** Texto de los lotes con los que salió un material (FEFO, guardados en la venta). */
export function lineLots(it: any): string {
  const lots: any[] = Array.isArray(it?.lots) ? it.lots.filter((l: any) => l?.lotId) : [];
  if (!lots.length) return '';
  const dmy = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}`;
  const name = (l: any) => l.code || (l.expiration ? `vence ${dmy(l.expiration)}` : 'sin N°');
  if (lots.length === 1) {
    const l = lots[0];
    return `Lote ${name(l)}${l.code && l.expiration ? ` · vence ${dmy(l.expiration)}` : ''}`;
  }
  return `Lotes ${lots.map((l) => `${name(l)} (${num(l.quantity)})`).join(', ')}`;
}

export function groupComboLines(items: any[] | null | undefined): DisplayLine[] {
  const out: DisplayLine[] = [];
  const groups = new Map<string, DisplayLine>();
  for (const it of Array.isArray(items) ? items : []) {
    const info = it?.combo;
    if (!info?.groupId) {
      const promo = it?.promotion;
      out.push({
        name: String(it?.productName || it?.product || it?.name || 'Producto'),
        quantity: num(it?.quantity),
        unitPrice: num(it?.unitPrice),
        subtotal: lineSubtotal(it),
        ...(promo ? { promotionName: promo.name, listPrice: num(it?.listPrice) } : {}),
        ...(num(it?.toManufacture) > 0 ? { toManufacture: num(it.toManufacture) } : {}),
        ...(lineOptions(it).length ? { options: lineOptions(it) } : {}),
        ...(lineLots(it) ? { lots: lineLots(it) } : {}),
      });
      continue;
    }
    let g = groups.get(info.groupId);
    if (!g) {
      g = {
        name: info.comboName,
        quantity: num(info.comboQuantity),
        unitPrice: num(info.comboUnitPrice),
        subtotal: 0,
        components: [],
        ...(info.promotion ? { promotionName: info.promotion.name, listPrice: num(info.comboListPrice) } : {}),
      };
      groups.set(info.groupId, g);
      out.push(g);
    }
    g.subtotal = Math.round((g.subtotal + lineSubtotal(it)) * 100) / 100;
    const perCombo = num(info.comboQuantity) > 0 ? num(it.quantity) / num(info.comboQuantity) : num(it.quantity);
    g.components!.push(`${Math.round(perCombo * 1000) / 1000} x ${it.productName || 'Producto'}`);
    if (num(it?.toManufacture) > 0) g.toManufacture = (g.toManufacture || 0) + num(it.toManufacture);
  }
  return out;
}

/**
 * Líneas para documentos PDF: el combo va en una sola línea con lo que
 * incluye en el nombre ("Combo Clásico (1 x Hamburguesa, 1 x Papas)").
 */
export function documentLines(items: any[] | null | undefined): { productName: string; quantity: number; unitPrice: number; subtotal: number }[] {
  return groupComboLines(items).map((l) => ({
    productName: l.components?.length
      ? `${l.name} (${l.components.join(', ')})`
      : l.options?.length ? `${l.name} (${l.options.join(' · ')})` : l.name,
    quantity: l.quantity,
    unitPrice: l.unitPrice,
    subtotal: l.subtotal,
  }));
}
