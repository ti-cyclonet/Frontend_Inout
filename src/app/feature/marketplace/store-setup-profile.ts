/**
 * "Configura tu tienda" (modo administrador de la tienda en línea): qué
 * secciones ve cada tipo de negocio y en qué orden. Un restaurante arma su
 * carta; una tienda de moda, sus colecciones y las condiciones de cada prenda;
 * los demás, lo general. Lo que el negocio ya usa se sigue mostrando aunque no
 * sea de su sector (ver storeSetupSections), para que nunca pierda acceso.
 */
export type SetupSection = 'url' | 'display' | 'menuExtras' | 'collections' | 'orderCustom' | 'sales' | 'reviews';

export interface StoreSetupProfile {
  /** Título del panel, ej. "Configura tu restaurante". */
  title: string;
  /** Una línea: por dónde empezar. */
  intro: string;
  /** Secciones propias del sector, en orden. */
  sections: SetupSection[];
  /** Ofrecer los diseños de menú (carta) en "Modo de visualización". */
  menuDisplay: boolean;
}

const GENERAL: StoreSetupProfile = {
  title: 'Configura tu tienda',
  intro: 'Publica tu enlace, elige cómo se ven tus productos y define cómo te pagan y cómo entregas.',
  sections: ['url', 'display', 'sales', 'reviews'],
  menuDisplay: false,
};

const SEASONAL = (title: string, intro: string): StoreSetupProfile => ({
  title, intro, sections: ['url', 'display', 'collections', 'sales', 'reviews'], menuDisplay: false,
});

const PROFILES: Record<string, StoreSetupProfile> = {
  restaurant: {
    title: 'Configura tu restaurante',
    intro: 'Arma tu carta en línea: elige su diseño, agrega proteínas, salsas y adiciones, y define domicilios, horarios y formas de pago.',
    sections: ['url', 'display', 'menuExtras', 'sales', 'reviews'],
    menuDisplay: true,
  },
  fashion: {
    title: 'Configura tu tienda de moda',
    intro: 'Organiza tus prendas por colección de temporada, pide talla, medidas y tela en cada pedido, y define cómo te pagan y cómo entregas.',
    sections: ['url', 'display', 'collections', 'orderCustom', 'sales', 'reviews'],
    menuDisplay: false,
  },
  beauty: SEASONAL('Configura tu tienda de belleza', 'Lanza tus productos por temporada o colección, elige cómo se ven y define cómo te pagan y cómo entregas.'),
  sports: SEASONAL('Configura tu tienda de deportes', 'Agrupa tus productos por temporada, elige cómo se ven y define cómo te pagan y cómo entregas.'),
  retail: SEASONAL('Configura tu tienda', 'Publica tu enlace, agrupa por temporada lo que vendes por época y define cómo te pagan y cómo entregas.'),
  manufacturing: { ...GENERAL, title: 'Configura tu tienda de fabricación', intro: 'Muestra lo que fabricas bajo pedido, define anticipos y formas de pago, y cómo entregas.' },
  services: { ...GENERAL, title: 'Configura tu negocio de servicios', intro: 'Publica tus servicios, tu horario de atención y cómo te pagan.' },
  hardware: { ...GENERAL, title: 'Configura tu ferretería' },
  electronics: { ...GENERAL, title: 'Configura tu tienda de electrónica' },
  automotive: { ...GENERAL, title: 'Configura tu tienda automotriz' },
  health: { ...GENERAL, title: 'Configura tu tienda de salud' },
  home: { ...GENERAL, title: 'Configura tu tienda para el hogar' },
};

export function storeSetupProfile(sector: string | null | undefined): StoreSetupProfile {
  return PROFILES[(sector || '').trim().toLowerCase()] || GENERAL;
}

/**
 * Lo que el negocio ya usa aunque no sea de su sector (no se le esconde).
 * La carta (menuExtras) solo cuenta si la tienda está en modo menú: tener
 * bloques guardados de antes no basta (una tienda de moda en tarjetas no
 * debe ver "Información de la carta").
 */
export interface SetupInUse {
  menuMode?: boolean;
  orderCustom?: boolean;
}

/**
 * Secciones a mostrar: las del sector y, a continuación de "Modo de
 * visualización", las que el negocio ya usa aunque no sean de su sector.
 */
export function storeSetupSections(sector: string | null | undefined, inUse: SetupInUse = {}): SetupSection[] {
  const own = storeSetupProfile(sector).sections;
  const extra: SetupSection[] = [];
  if (inUse.menuMode && !own.includes('menuExtras')) extra.push('menuExtras');
  if (inUse.orderCustom && !own.includes('orderCustom')) extra.push('orderCustom');
  if (!extra.length) return own;
  const at = own.indexOf('display') + 1;
  return [...own.slice(0, at), ...extra, ...own.slice(at)];
}
