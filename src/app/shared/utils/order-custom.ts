/**
 * Condiciones de compra por prenda (talla, medidas, tela, color e
 * indicaciones). Mismo criterio que el backend (orders/order-custom.ts): la
 * tienda decide si las pide y con qué listas; cada línea del pedido guarda lo
 * indicado en `custom`.
 */
export const ORDER_CUSTOM_LIMITS = { listItems: 20, option: 40, notes: 300, measureMin: 10, measureMax: 250 } as const;

export interface OrderCustomSettings {
  enabled: boolean;
  sizes: string[];
  sizeRequired: boolean;
  measurements: string[];
  fabrics: string[];
  colors: string[];
  allowOther: boolean;
  allowNotes: boolean;
}

export interface LineCustom {
  size?: string;
  measurements?: { label: string; cm: number }[];
  fabric?: string;
  color?: string;
  notes?: string;
}

export const DEFAULT_ORDER_CUSTOM: OrderCustomSettings = {
  enabled: false,
  sizes: ['XS', 'S', 'M', 'L', 'XL', 'XXL'],
  sizeRequired: true,
  measurements: ['Busto', 'Cintura', 'Cadera', 'Largo'],
  fabrics: ['Algodón', 'Lino', 'Lycra', 'Chifón', 'Seda'],
  colors: ['Negro', 'Blanco', 'Azul noche', 'Beige', 'Vino'],
  allowOther: true,
  allowNotes: true,
};

/** Lo que llega del servidor → completo (con valores por defecto). */
export function orderCustomFrom(raw: any): OrderCustomSettings {
  const d = DEFAULT_ORDER_CUSTOM;
  const list = (v: any, f: string[]) => (Array.isArray(v) ? v.map((x) => String(x)).filter(Boolean) : [...f]);
  return {
    enabled: raw?.enabled === true,
    sizes: list(raw?.sizes, d.sizes),
    sizeRequired: raw?.sizeRequired !== false,
    measurements: list(raw?.measurements, d.measurements),
    fabrics: list(raw?.fabrics, d.fabrics),
    colors: list(raw?.colors, d.colors),
    allowOther: raw?.allowOther !== false,
    allowNotes: raw?.allowNotes !== false,
  };
}

const fmtCm = (cm: number) => `${String(cm).replace('.', ',')} cm`;

/** ["Talla: M", "Medidas: Busto 92 cm, Cintura 74 cm", "Tela: Lino", "Color: Beige", "Indicaciones: …"] */
export function customText(custom: any): string[] {
  if (!custom || typeof custom !== 'object') return [];
  const out: string[] = [];
  if (custom.size) out.push(`Talla: ${custom.size}`);
  if (Array.isArray(custom.measurements) && custom.measurements.length) {
    out.push(`Medidas: ${custom.measurements.map((m: any) => `${m.label} ${fmtCm(Number(m.cm))}`).join(', ')}`);
  }
  if (custom.fabric) out.push(`Tela: ${custom.fabric}`);
  if (custom.color) out.push(`Color: ${custom.color}`);
  if (custom.notes) out.push(`Indicaciones: ${custom.notes}`);
  return out;
}

/** Clave para distinguir líneas del carrito (misma prenda con otra talla = otra línea). */
export function customKey(custom: LineCustom | null | undefined): string {
  return custom ? JSON.stringify(custom) : '';
}
