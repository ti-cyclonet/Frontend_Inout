import { Component, OnInit, OnDestroy, AfterViewInit, ViewChild, ElementRef, HostBinding, HostListener, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { HttpClient } from '@angular/common/http';
import { FormsModule } from '@angular/forms';
import { DomSanitizer, SafeResourceUrl, Title } from '@angular/platform-browser';
import Swal from 'sweetalert2';
import { environment } from '../../../environments/environment';
import { LEGAL_VERSIONS, LegalDocKey, LegalDocument, buildLegalDocument } from './legal/marketplace-legal';
import { DineInChoice, DiningPublicInfo, DiningPublicService, slotLabel } from './dining/dining-public.service';
import { DineInPickerComponent } from './dining/dine-in-picker.component';
import { TableBookingComponent } from './dining/table-booking.component';
import { decodeJwtPayload } from '../../shared/utils/jwt.util';

import { PaymentVoucherUploadComponent } from './order-tracking/payment-voucher-upload.component';
import { PayOnlineButtonComponent } from './order-tracking/pay-online-button.component';
import { OnlinePaymentsService, StoreOnlinePayments } from '../../shared/services/online-payments.service';
import { MarketplaceSalesSettingsComponent } from './sales-settings/marketplace-sales-settings.component';
import { PAYMENT_PLAN_LABELS, formatScheduleRange, planLabel } from './order-tracking/order-labels';
import { formatCop } from '../../shared/utils/currency.util';
import { DeliveryOptions, OTHER_ZONE } from './delivery-options';
import { GiftCardBuyComponent } from './gift-cards/gift-card-buy.component';
import { MyOrdersComponent } from './my-orders/my-orders.component';
import { CreditStatementComponent } from './credit-statement/credit-statement.component';
import {
  GIFT_CARD_ITEM_TYPE, GIFT_CARD_PRODUCT_ID, GiftCardDraft, GiftCardOptions, GiftCardView,
  allocateGiftCards, formatExpiry, giftCardOptionsFrom,
} from './gift-cards/gift-cards';
import { MenuExtrasSettingsComponent } from './menu-extras-settings/menu-extras-settings.component';
import { ProductReviewsComponent } from './product-reviews/product-reviews.component';
import { ReviewsAdminComponent } from './product-reviews/reviews-admin.component';
import { OrderCustomSettingsComponent } from './order-custom-settings/order-custom-settings.component';
import { CollectionsSettingsComponent } from './collections-settings/collections-settings.component';
import { SetupSection, StoreSetupProfile, storeSetupProfile, storeSetupSections } from './store-setup-profile';
import { EMPTY_MENU_EXTRAS, MenuExtras, extraPriceLabel, extraThumb, joinZones, menuExtrasFrom } from './menu-board/menu-extras';
import { MENU_VARIANTS, MenuBoardComponent, isMenuMode } from './menu-board/menu-board.component';
import { GRID_THEMES, gridPaletteAttr, gridThemeAttr, isGridMode } from './grid-themes';
import { ThemePalette, paletteFor, paletteLabel, palettesFor } from './theme-palettes';
import { ParsedVideo, parseVideoUrl } from '../../shared/utils/product-video';
import { LineCustom, ORDER_CUSTOM_LIMITS, OrderCustomSettings, customKey, customText, orderCustomFrom } from '../../shared/utils/order-custom';
import { HomeSector, HomeStore, MarketHomeComponent } from './market-home/market-home.component';
import { TenantBrandingService } from '../../shared/services/tenant-branding.service';
import { StoreSchedule, isOpenAt, nextOpeningLabel, showsHours, todayStatus, weeklyHours } from './store-hours';
import { toLocalDateInput } from '../../shared/utils/local-date';

/** Forma de pago ofrecida en el checkout (ver Backend orders/payment-plans.ts). */
interface PlanChoice {
  plan: string;
  label: string;
  detail: string;
  disabled: boolean;
  note?: string;
}

/** Colección por temporada vigente o próxima de la tienda (GET collections/store/:tenantId). */
interface StoreCollection {
  id: string;
  name: string;
  description: string | null;
  startsAt: string | null;
  endsAt: string | null;
  status: 'UPCOMING' | 'ACTIVE';
  isNew: boolean;
  showBanner: boolean;
}

interface Product {
  strId: string;
  /** Colección por temporada del producto (la API solo manda las vigentes). */
  collection?: { id: string; name: string } | null;
  /** Video del producto o material (enlace de YouTube, Vimeo, TikTok o Instagram). */
  strVideoUrl?: string | null;
  strName: string;
  strDescription: string;
  fltPrice: number;
  strLocation: string;
  intCategoryId: number;
  strStatus: string;
  /** 'product', material de reventa ('material' | 'material_t', por presentación), kit armado o combo. */
  itemType?: 'product' | 'material' | 'material_t' | 'kit' | 'combo' | 'gift_card';
  /** Precio normal cuando hay promoción vigente (fltPrice ya trae el precio con promoción). */
  listPrice?: number;
  /** Etiqueta de la promoción ("-20%", "-$3.000") o del ahorro del combo. */
  promoLabel?: string;
  promoName?: string;
  /** Combo/kit: lo que incluye. */
  comboIncludes?: string[];
  ingQuantity?: number;
  ingReservedStock?: number;
  /** Se fabrica bajo pedido: se puede pedir sin stock. */
  blnMadeToOrder?: boolean;
  intProductionLeadHours?: number | null;
  /** Minutos de fabricación (mandan sobre las horas). */
  intProductionLeadMinutes?: number | null;
  /** Producto "para armar": listas de la carta de las que el cliente escoge. */
  jsonChoiceGroups?: { block: string; min: number; max: number }[] | null;
  /** Presentaciones de venta (8 oz, 12 oz…): familia y nombre de la presentación. */
  strVariantGroupId?: string | null;
  strVariantLabel?: string | null;
  /** Tarjeta de una familia: sus presentaciones, de la más barata a la más cara. */
  variants?: Product[];
  views?: number;
  sales?: number;
  rating?: number;
  image?: string;
  /** Todas las fotos del ítem (el detalle las muestra en carrusel). */
  images?: { strImageUrl: string }[];
}

/**
 * Nombre común de una familia de presentaciones: las palabras con que empiezan
 * todos sus nombres ("FRESAS CON CREMA 8 OZ" y "… 12 OZ" -> "FRESAS CON CREMA").
 */
function familyName(members: { strName: string; strVariantLabel?: string | null }[]): string {
  const words = members.map((m) => m.strName.trim().split(/\s+/));
  const common: string[] = [];
  for (let i = 0; i < words[0].length; i++) {
    const w = words[0][i];
    if (!words.every((ws) => (ws[i] || '').toLowerCase() === w.toLowerCase())) break;
    common.push(w);
  }
  if (common.length) return common.join(' ');
  const first = members[0];
  const label = (first.strVariantLabel || '').trim();
  return label && first.strName.toLowerCase().endsWith(label.toLowerCase())
    ? first.strName.slice(0, first.strName.length - label.length).trim()
    : first.strName;
}

/**
 * Sectores de la vitrina CycloNet Market. Cubren todos los sectores del
 * contrato en Authoriza: los que no tienen grupo propio (general, personal…)
 * van a "Otros comercios" en vez de quedar por fuera de la clasificación.
 */
const HOME_SECTORS: { value: string; label: string }[] = [
  { value: '23', label: 'Alimentos y Restaurantes' },
  { value: '24', label: 'Moda y Belleza' },
  { value: '25', label: 'Ferretería y Electrónicos' },
  { value: '26', label: 'Hogar y Salud' },
  { value: '27', label: 'Deportes y Automotriz' },
  { value: '28', label: 'Servicios' },
  { value: '29', label: 'Comercio minorista' },
  { value: '30', label: 'Manufactura' },
  { value: '31', label: 'Otros comercios' },
];
const HOME_SECTOR_OF: Record<string, string> = {
  restaurant: '23', fashion: '24', beauty: '24', hardware: '25', electronics: '25',
  health: '26', home: '26', automotive: '27', sports: '27', services: '28',
  retail: '29', manufacturing: '30',
};
/** Sector de la vitrina para el sector del contrato (sin grupo propio: Otros comercios). */
export function homeSectorOf(sector: string | null | undefined): string {
  return HOME_SECTOR_OF[(sector || '').trim().toLowerCase()] || '31';
}

/** Lo escogido de una lista de la carta (producto "para armar"). */
interface LineChoice {
  group: string;
  options: string[];
  /** Lo que suma cada opción (mismo orden); el servidor lo toma de la carta. */
  prices?: number[];
}

/** Línea del carrito: el mismo producto armado distinto va en líneas aparte. */
interface CartLine {
  product: Product;
  quantity: number;
  choices?: LineChoice[];
  /** Lo que suman las adiciones escogidas a cada unidad. */
  extra?: number;
  /** Bono de regalo: valor y para quién (una línea por bono). */
  giftCard?: GiftCardDraft;
  /** Condiciones de compra de la prenda (talla, medidas, tela, color, indicaciones). */
  custom?: LineCustom;
}

/** Lo que va escribiendo el cliente en "Personaliza tu prenda". */
interface CustomDraft {
  size: string;
  measures: Record<string, string>;
  fabric: string;
  fabricOther: string;
  color: string;
  colorOther: string;
  notes: string;
}

/** Grupo de opciones vigente (su lista existe en la carta). */
interface ActiveChoiceGroup {
  title: string;
  items: string[];
  /** Precio adicional de cada opción (mismo orden que items). */
  prices: number[];
  min: number;
  max: number;
}

interface MarketStats {
  totalProducts: number;
  totalViews: number;
  totalSales: number;
  mostViewedProduct: Product | null;
  mostSoldProduct: Product | null;
  topRatedProduct: Product | null;
}

@Component({
  selector: 'app-marketplace',
  standalone: true,
  imports: [CommonModule, RouterLink, FormsModule, PaymentVoucherUploadComponent, PayOnlineButtonComponent, MarketplaceSalesSettingsComponent, MenuBoardComponent, MenuExtrasSettingsComponent, GiftCardBuyComponent, CreditStatementComponent, MyOrdersComponent, MarketHomeComponent, DineInPickerComponent, TableBookingComponent, ProductReviewsComponent, ReviewsAdminComponent, OrderCustomSettingsComponent, CollectionsSettingsComponent],
  templateUrl: './marketplace.component.html',
  styleUrls: ['./marketplace.component.css', './marketplace-store.css', './marketplace-checkout.css', './marketplace-themes.css']
})
export class MarketplaceComponent implements OnInit, OnDestroy {
  /** Tema visual por sector: los estilos leen :host([data-sector="…"]). En
   * el host (no en un div interno) para que los modales también lo hereden. */
  @HostBinding('attr.data-sector') get sectorAttr(): string {
    return this.businessSector || 'general';
  }
  /** Tema de la vista de tarjetas (marketplace-themes.css). En la vitrina de
   *  CycloNet Market (home) es el que elige la cuenta de CycloNet; los
   *  diseños de menú conservan su propio estilo. */
  /** Vitrina CycloNet Market: colores planos y vivos, sin degradados (marketplace-themes.css). */
  @HostBinding('attr.data-home') get homeAttr(): string | null {
    return this.tenantId === 'home' ? '' : null;
  }

  @HostBinding('attr.data-theme') get themeAttr(): string | null {
    return this.tenantId && !this.showMenuBoard ? gridThemeAttr(this.displayMode) : null;
  }

  /** Paleta: la del tema Minorista (rosa, rojo o azul) o la elegida para el tema (theme-palettes.ts). */
  @HostBinding('attr.data-palette') get paletteAttr(): string | null {
    if (!this.tenantId || this.showMenuBoard) return null;
    return gridPaletteAttr(this.displayMode) || paletteFor(this.displayMode, this.palette);
  }
  tenantId: string = '';
  businessName: string = '';
  /** Nombre que muestra la tienda (pestaña, encabezado y menú): NEGOCIO_NOMBRE del
   *  período, o la razón social de Authoriza, o el slug. */
  storeName = '';
  /** Logo de la tienda (Configuración > Identidad del negocio). */
  storeLogoUrl: string | null = null;
  businessSector: string = 'general';

  // Banner promocional por tipo de negocio (título, subtítulo y emoji).
  private readonly sectorBanners: Record<string, { title: string; subtitle: string; emoji: string }> = {
    restaurant:   { title: '¡Antojos que llegan a tu mesa!',       subtitle: 'Pide tus platos favoritos y recíbelos calientes.', emoji: '🍽️' },
    fashion:      { title: 'Renueva tu estilo',                    subtitle: 'Las últimas tendencias en moda, a un clic.',      emoji: '👗' },
    hardware:     { title: 'Todo para tu proyecto',                subtitle: 'Herramientas y materiales al mejor precio.',      emoji: '🔧' },
    beauty:       { title: 'Realza tu belleza',                    subtitle: 'Productos de cuidado personal y cosmética.',      emoji: '💄' },
    electronics:  { title: 'Tecnología a tu alcance',              subtitle: 'Lo último en electrónica y gadgets.',            emoji: '📱' },
    automotive:   { title: 'Tu vehículo en las mejores manos',     subtitle: 'Repuestos y accesorios para tu auto.',           emoji: '🚗' },
    health:       { title: 'Cuida tu salud',                       subtitle: 'Productos y suministros para tu bienestar.',     emoji: '💊' },
    sports:       { title: 'Da lo mejor de ti',                    subtitle: 'Equípate para tu deporte favorito.',            emoji: '⚽' },
    home:         { title: 'Tu hogar como lo soñaste',             subtitle: 'Todo para decorar y equipar tu casa.',           emoji: '🏠' },
    services:     { title: 'Servicios a tu medida',                subtitle: 'Soluciones profesionales para lo que necesites.', emoji: '💼' },
    retail:       { title: 'Tu tienda de barrio, en línea',        subtitle: 'Lo que necesitas, cerca de ti.',                 emoji: '🛒' },
    manufacturing:{ title: 'Fabricación a la medida',              subtitle: 'Productos hechos según tu pedido.',              emoji: '🏭' },
    general:      { title: 'Compra fácil y seguro',                subtitle: 'Descubre nuestros productos y recíbelos donde estés.', emoji: '🛍️' },
  };

  /** "Configura tu tienda": título, intro y secciones según el tipo de negocio. */
  get setupProfile(): StoreSetupProfile {
    return storeSetupProfile(this.businessSector);
  }

  get setupSections(): SetupSection[] {
    // La carta y el modo menú son solo de restaurantes (store-setup-profile.ts)
    return storeSetupSections(this.businessSector, { orderCustom: !!this.orderCustom?.enabled });
  }

  // ── Colecciones por temporada ──

  /** Colecciones vigentes y próximas de la tienda. */
  storeCollections: StoreCollection[] = [];

  /** Aviso de la tienda: la colección nueva vigente o, si no hay, la próxima. */
  get collectionBanner(): { kind: 'new' | 'soon'; c: StoreCollection } | null {
    const announced = this.storeCollections.filter((c) => c.showBanner);
    const fresh = announced.find((c) => c.status === 'ACTIVE' && c.isNew && this.products.some((p) => p.collection?.id === c.id));
    if (fresh) return { kind: 'new', c: fresh };
    const soon = announced.find((c) => c.status === 'UPCOMING');
    return soon ? { kind: 'soon', c: soon } : null;
  }

  /** "llega el 15 de diciembre". */
  collectionDate(iso: string | null): string {
    return iso ? new Date(iso).toLocaleDateString('es-CO', { day: 'numeric', month: 'long', timeZone: 'America/Bogota' }) : '';
  }

  /** Filtra la tienda a una colección y baja a los productos. */
  showCollection(id: string): void {
    this.selectedCategory = 'col:' + id;
    this.onCategoryChange();
    this.scrollToProducts();
  }

  /** Datos del banner promocional según el sector del negocio. */
  get sectorBanner(): { title: string; subtitle: string; emoji: string } {
    return this.sectorBanners[this.businessSector] || this.sectorBanners['general'];
  }
  isAdminMode: boolean = false;
  products: Product[] = [];
  filteredProducts: Product[] = [];
  productGroups: any[] = [];
  featuredProducts: Product[] = [];
  infiniteFeaturedProducts: Product[] = [];
  stats: MarketStats = {
    totalProducts: 0,
    totalViews: 0,
    totalSales: 0,
    mostViewedProduct: null,
    mostSoldProduct: null,
    topRatedProduct: null
  };
  
  searchTerm: string = '';
  selectedCategory: string = 'all';
  /** Promociones en curso de la tienda (para la franja "Combos y promociones"). */
  livePromotions: any[] = [];
  sortBy: string = 'name';
  loading = true;
  imageErrors: Set<string> = new Set();
  carouselProducts: Product[] = [];
  currentSlide = 0;
  private carouselInterval: any;
  selectedProduct: Product | null = null;
  /** Carrusel de fotos del detalle del producto. */
  modalImageIndex = 0;
  private modalImageTimer: any = null;
  private modalTouchX: number | null = null;
  providerInfo: any = null;
  
  // Slug editor
  marketplaceSlug: string = '';
  /** Secciones plegables del modo administrador (cerradas por defecto). */
  adminOpen = { url: false, display: false };
  // Slug realmente persistido (para mostrar la URL pública ya guardada).
  savedSlug: string = '';
  slugCopied = false;
  /** QR (PNG en data URL) de la URL pública de la tienda. */
  storeQrDataUrl = '';
  qrCopied = false;
  qrCopyError = '';
  slugSaving = false;
  slugError = '';
  slugSuccess = '';

  // Display mode: 'grid' (tarjetas) o un diseño de menú de restaurante
  // ('menu' Póster, 'menu-chalk' Pizarra, 'menu-clean' Elegante)
  displayMode: string = 'grid';
  readonly menuVariants = MENU_VARIANTS;
  readonly gridThemes = GRID_THEMES;

  /** Vitrina general: solo los temas generales (el servidor no acepta los de Minorista). */
  readonly homeGridThemes = GRID_THEMES.filter((t) => !t.retail && !t.fashion);

  /** Temas de la tienda: los de Minorista se ofrecen al comercio minorista (o si ya lo usa). */
  get storeGridThemes() {
    const retail = this.businessSector === 'retail' || !!gridPaletteAttr(this.displayMode);
    // Moda: para tiendas del sector moda (o si ya lo usa)
    const fashion = this.businessSector === 'fashion' || this.displayMode === 'grid-moda';
    return GRID_THEMES.filter((t) => (!t.retail || retail) && (!t.fashion || fashion));
  }
  /** Modo guardado de la tienda: para avisar si el elegido aún no se guarda. */
  savedDisplayMode = 'grid';
  /** Paleta de colores del tema (theme-palettes.ts); null = la original. */
  palette: string | null = null;
  savedPalette: string | null = null;
  /** Vitrina CycloNet Market: la cuenta de CycloNet puede cambiarle el tema. */
  canEditHomeTheme = false;
  /** Acceso de administrador en la vitrina: sin sesión, revisando, permitido, sin permiso o sesión vencida. */
  homeAdminState: 'none' | 'checking' | 'allowed' | 'denied' | 'expired' = 'none';
  /** Tenant de la sesión (para decir cuál no tiene permiso). */
  homeAdminTenant = '';
  savingHomeTheme = false;
  homeThemeSaved = 'grid';
  private previewMode: string | null = null;
  /** Paleta de la vista previa (?color=), aún sin guardar. */
  private previewPalette: string | null = null;
  /** WhatsApp y mensaje de bienvenida de la tienda (se muestran en el menú). */
  storeWhatsapp = '';
  storeWelcome = '';
  /** Horario de pedidos de hoy y textos de las promociones en curso: se calculan
   *  al cargar la tienda (no son getters: el menú los recibe como @Input). */
  todayHours: { open: boolean; label: string } | null = null;
  /** Horario de atención (aunque la programación esté inactiva) y su semana. */
  storeSchedule: StoreSchedule | null = null;
  /** La tienda no recibe pedidos (la prueba gratis del negocio venció sin cambio de plan). */
  ordersPaused = false;
  weekHours: { day: string; text: string; today: boolean; closed: boolean }[] = [];
  showWeekHours = false;
  /** Información de la carta (proteínas, salsas…, zonas de domicilio, solo domicilios). */
  menuExtras: MenuExtras = EMPTY_MENU_EXTRAS;
  extraThumb = extraThumb;
  extraPriceLabel = extraPriceLabel;
  promoTexts: string[] = [];
  /** Barra superior: su altura se publica en --mk-header-h para las pestañas fijas del menú. */
  @ViewChild('mkHeader', { static: true }) private mkHeader?: ElementRef<HTMLElement>;
  private headerObserver?: ResizeObserver;
  /** Cantidades del carrito por producto (misma referencia mientras no cambie). */
  menuQuantities: Record<string, number> = {};
  private menuQtyKey = '';
  readonly menuTagFor = (p: Product) => this.stockTag(p);

  // Cart
  cart: CartLine[] = [];
  /** Bonos de regalo: opciones de la tienda, formulario de compra y bonos del cliente con sesión. */
  giftCardOptions: GiftCardOptions | null = null;
  showGiftBuy = false;
  myGiftCards: GiftCardView[] = [];
  selectedGiftCardIds = new Set<string>();
  giftClaimCode = '';
  giftClaiming = false;
  giftCardsLoading = false;
  formatExpiry = formatExpiry;
  /** Modal "Arma tu producto": lo que el cliente va marcando. */
  /** Selector "Arma tu pedido": presentación (si la familia tiene varias) y opciones. */
  choicePicker: { product: Product; groups: ActiveChoiceGroup[]; selected: Record<string, string[]>; variants?: Product[]; variant?: Product } | null = null;
  /** Presentación -> id de la tarjeta de su familia (cantidades del menú). */
  private variantCardOf: Record<string, string> = {};
  showCheckout = false;
  checkoutData = { customerName: '', customerPhone: '', customerAddress: '', customerEmail: '', notes: '' };
  /** Formas de entrega de la tienda (GET marketplace-config/:tenantId/delivery-options). */
  deliveryOptions: DeliveryOptions | null = null;
  /** Cómo recibe el cliente su pedido. */
  fulfillment: 'DELIVERY' | 'PICKUP' | 'DINE_IN' = 'DELIVERY';
  /** Reservas de mesa en la tienda (null = la tienda no las recibe). */
  diningInfo: DiningPublicInfo | null = null;
  showTableBooking = false;
  /** Comer en el local: día, hora y personas elegidos en el pago. */
  dineChoice: DineInChoice | null = null;
  private readonly diningPublic = inject(DiningPublicService);
  /** Zona de entrega elegida (nombre de la zona u OTHER_ZONE); '' = sin elegir. */
  deliveryZone = '';
  readonly OTHER_ZONE = OTHER_ZONE;
  checkoutSending = false;
  orderSuccess: any = null;

  // Sesión opcional de cliente (rol clienteInout) en ESTE marketplace. No es
  // obligatoria: el checkout de invitado (arriba) sigue funcionando igual.
  // Se guarda en una clave de sessionStorage propia (no "authToken", esa es
  // la del staff) para no chocar con una sesión de administrador abierta en
  // el mismo navegador.
  clientLoginData = { email: '', password: '' };
  clientLoggedIn = false;
  clientEmail = '';
  protected clientToken: string | null = null;
  private get clientTokenKey(): string {
    return `marketplace_client_token_${this.tenantId}`;
  }

  // Cuenta de cliente en el checkout: invitado (default), iniciar sesión o
  // crear cuenta. El correo SIEMPRE se confirma con un código antes de que
  // la cuenta quede vinculada al negocio (Authoriza: rol clienteInout).
  accountMode: 'guest' | 'login' | 'register' = 'guest';
  /** form: formulario · verify: código de correo · join: cuenta existente que aún no es cliente de este negocio */
  authStep: 'form' | 'verify' | 'join' = 'form';
  authLoading = false;
  authError = '';
  authInfo = '';
  registerData = {
    firstName: '', secondName: '', firstSurname: '', secondSurname: '',
    documentType: 'CC', documentNumber: '', birthdate: '', gender: '', civilStatus: '',
    phone: '', email: '', password: '', confirmPassword: '',
  };
  /** Mismos códigos que Authoriza usa en el registro de InOut y de Shotra. */
  readonly genders = [
    { value: 'M', label: 'Masculino' },
    { value: 'F', label: 'Femenino' },
    { value: 'O', label: 'Otro' },
  ];
  readonly civilStatuses = [
    { value: 'S', label: 'Soltero/a' },
    { value: 'C', label: 'Casado/a' },
    { value: 'U', label: 'Unión libre' },
    { value: 'D', label: 'Divorciado/a' },
    { value: 'V', label: 'Viudo/a' },
  ];
  /** Fecha máxima de nacimiento para el selector (18 años cumplidos hoy). */
  readonly maxBirthdate = (() => {
    const d = new Date();
    d.setFullYear(d.getFullYear() - 18);
    return toLocalDateInput(d);
  })();
  /** Aceptación para crear/vincular la cuenta. */
  accountConsents = { terms: false, habeasData: false };
  /** Aceptación para el pedido (obligatoria también como invitado). */
  orderConsents = { terms: false, habeasData: false };
  verifyEmail = '';
  verifyCode = '';
  /** La cuenta aún no autorizó sus datos ante esta tienda: se piden junto con el código. */
  verifyConsentRequired = false;
  showRegisterPassword = false;
  /** Datos de la cuenta del cliente con sesión (Authoriza), para el pedido. */
  clientProfile: any = null;
  /** Menú de la sesión junto al carrito. */
  sessionMenuOpen = false;
  /** «Mis pedidos» de la cuenta del cliente (menú de su sesión). */
  showMyOrders = false;
  /** Modal "Mi estado de cuenta" (crédito del cliente en la tienda). */
  showCreditStatement = false;
  /** Crédito del cliente con sesión en esta tienda (cupo, disponible, trámite). */
  clientCredit: any = null;
  /** Forma de pago elegida en el checkout con sesión. */
  paymentPreference: 'CONTADO' | 'CREDITO' = 'CONTADO';

  // ─── Formas de pago y pedidos programados (configurados por la tienda) ───
  /** null = el backend no las ofrece (versión anterior): checkout clásico. */
  paymentOptions: any = null;
  /** Pago en línea de la tienda (Mercado Pago): disponible o "próximamente". */
  onlinePayments: StoreOnlinePayments | null = null;
  private readonly onlinePaymentsApi = inject(OnlinePaymentsService);
  schedulingOptions: any = null;
  paymentPlan: string | null = null;
  deliveryMode: 'ASAP' | 'SCHEDULED' = 'ASAP';
  scheduleDate = '';
  scheduleSlots: { start: string; end: string; available: boolean; remaining: number | null; reason?: string }[] = [];
  slotsLoading = false;
  scheduledStart: string | null = null;
  planLabels = PAYMENT_PLAN_LABELS;
  planLabel = planLabel;
  /** Ubicación exacta de entrega capturada con el GPS del navegador. */
  deliveryLocation: { lat: number; lng: number; accuracy: number } | null = null;
  geoLoading = false;
  geoError = '';

  /** Documento legal abierto en el visor (términos / tratamiento de datos). */
  legalDoc: LegalDocument | null = null;
  /** Documento pedido en la URL; se abre cuando ya se sabe el nombre del negocio. */
  private requestedLegal: LegalDocKey | null = null;
  /** Catálogo de Authoriza (document_types) para persona natural. */
  readonly documentTypes = [
    { value: 'CC', label: 'Cédula de ciudadanía' },
    { value: 'CE', label: 'Cédula de extranjería' },
    { value: 'PP', label: 'Pasaporte' },
  ];

  private get clientProfileKey(): string {
    return `${this.clientTokenKey}_profile`;
  }

  /** El pedido se muestra si compra como invitado o ya inició sesión; mientras
   * inicia sesión o crea su cuenta, el resto del checkout queda oculto. */
  get showOrderForm(): boolean {
    return this.clientLoggedIn || this.accountMode === 'guest';
  }

  /** Nombre completo del cliente con sesión, en mayúsculas (o su correo). */
  get clientDisplayName(): string {
    const p = this.clientProfile;
    const full = p ? [p.firstName, p.secondName, p.firstSurname, p.secondSurname].filter(Boolean).join(' ').trim() : '';
    return (full || this.checkoutData.customerName || this.clientEmail || '').toUpperCase();
  }

  get clientFirstName(): string {
    const first = this.clientProfile?.firstName || this.clientDisplayName.split(' ')[0] || 'Mi cuenta';
    return first.charAt(0).toUpperCase() + first.slice(1).toLowerCase();
  }

  /** Con sesión solo se pide teléfono si la cuenta no tiene uno. */
  get clientNeedsPhone(): boolean {
    return this.clientLoggedIn && !this.clientProfile?.phone;
  }

  get deliveryMapsLink(): string | null {
    const l = this.deliveryLocation;
    return l ? `https://www.google.com/maps?q=${l.lat},${l.lng}` : null;
  }

  /** Captura la ubicación exacta del comprador (requiere su permiso y HTTPS). */
  captureDeliveryLocation(): void {
    this.geoError = '';
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      this.geoError = 'Tu navegador no permite obtener la ubicación.';
      return;
    }
    this.geoLoading = true;
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        this.deliveryLocation = {
          lat: Number(pos.coords.latitude.toFixed(7)),
          lng: Number(pos.coords.longitude.toFixed(7)),
          accuracy: Math.round(pos.coords.accuracy),
        };
        this.geoLoading = false;
      },
      (err) => {
        this.geoLoading = false;
        this.geoError = err.code === err.PERMISSION_DENIED
          ? 'No diste permiso para usar tu ubicación. Puedes escribir la dirección.'
          : 'No pudimos obtener tu ubicación. Intenta de nuevo o escribe la dirección.';
      },
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 },
    );
  }

  clearDeliveryLocation(): void {
    this.deliveryLocation = null;
    this.geoError = '';
  }

  /** Abre el checkout en "Iniciar sesión" (desde el encabezado), aunque el carrito esté vacío. */
  openAccountLogin(): void {
    // En modo administrador no se inicia sesión como cliente de la tienda
    if (this.isAdminMode) return;
    this.setAccountMode('login');
    this.showCheckout = true;
    this.orderSuccess = null;
  }

  get orderConsentsAccepted(): boolean {
    return this.orderConsents.terms && this.orderConsents.habeasData;
  }

  protected baseUrl = environment.apiUrl;
  private authorizaUrl = environment.auth.authorizaUrl;

  constructor(
    private route: ActivatedRoute,
    private http: HttpClient,
    private titleService: Title,
    private brandingService: TenantBrandingService,
    private hostEl: ElementRef<HTMLElement>,
  ) {}

  // ─── Origen del pedido: ¿el comprador llegó desde CycloNet Market? ───
  /** Tienda (slug o id de la ruta) → cuándo llegó desde la vitrina general. */
  private static readonly MARKET_REF_KEY = 'cn_market_refs';
  private static readonly MARKET_REF_DAYS = 7;
  /** Valor de la ruta (slug o id) con que se abrió la tienda. */
  private routeStoreKey = '';

  private readMarketRefs(): Record<string, number> {
    try {
      return JSON.parse(localStorage.getItem(MarketplaceComponent.MARKET_REF_KEY) || '{}') || {};
    } catch {
      return {};
    }
  }

  /** Recuerda que a esta tienda se llegó desde la vitrina general. */
  private rememberMarketRef(store: string): void {
    if (!store || store === 'home') return;
    try {
      const refs = this.readMarketRefs();
      const limit = Date.now() - MarketplaceComponent.MARKET_REF_DAYS * 86400000;
      for (const k of Object.keys(refs)) if (refs[k] < limit) delete refs[k];
      refs[store] = Date.now();
      localStorage.setItem(MarketplaceComponent.MARKET_REF_KEY, JSON.stringify(refs));
    } catch { /* sin almacenamiento: el pedido queda como de la tienda */ }
  }

  /** MARKET si el comprador llegó desde la vitrina en los últimos 7 días; si no, STORE. */
  private orderSource(): 'MARKET' | 'STORE' {
    const refs = this.readMarketRefs();
    const limit = Date.now() - MarketplaceComponent.MARKET_REF_DAYS * 86400000;
    const hit = [this.routeStoreKey, this.tenantId].some((k) => k && (refs[k] || 0) >= limit);
    return hit ? 'MARKET' : 'STORE';
  }

  ngOnInit(): void {
    // Cambiar título del tab solo para marketplace
    this.titleService.setTitle('CM CycloNet Market');
    this.loadStoreFonts();
    this.trackHeaderHeight();
    
    this.route.params.subscribe(params => {
      this.tenantId = params['tenantId'] || 'current-tenant';
      this.routeStoreKey = this.tenantId;
      // Llegó desde la vitrina general (?ref=market): el pedido cuenta para el Market
      if (this.route.snapshot.queryParamMap.get('ref') === 'market') this.rememberMarketRef(this.tenantId);
      this.loadMarketplaceData();
    });
    
    // Verificar si viene desde el dashboard (modo admin)
    this.route.queryParams.subscribe(queryParams => {
      this.isAdminMode = queryParams['admin'] === 'true';
      // ?vista=menu-chalk: vista previa de un diseño sin guardarlo
      // ?legal=terms | habeasData: abre el documento de la tienda (lo enlaza Magenta antes de comprar)
      this.requestedLegal = queryParams['legal'] === 'terms' || queryParams['legal'] === 'habeasData' ? queryParams['legal'] : null;
      this.previewMode = isMenuMode(queryParams['vista']) || GRID_THEMES.some((t) => t.value === queryParams['vista']) ? queryParams['vista'] : null;
      this.previewPalette = /^[a-z]{2,20}$/.test(queryParams['color'] || '') ? queryParams['color'] : null;
      if (this.isAdminMode) {
        this.checkAuthentication();
        this.loadCurrentSlug();
      }
    });
  }

  loadMarketplaceData(): void {
    // Para ruta pública general, cargar todos los productos
    if (this.tenantId === 'home') {
      this.loadHomeTheme();
      this.loadPromotedStores();
      this.loadAllProducts();
      return;
    }
    
    // Check if it's a slug (not a UUID) — resolve it first
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(this.tenantId);
    
    if (!isUuid && this.tenantId !== 'current-tenant') {
      // Resolve slug to tenantId
      this.http.get<any>(`${this.baseUrl}/marketplace-config/resolve/${this.tenantId}`).subscribe({
        next: (resolved) => {
          this.tenantId = resolved.tenantId;
          this.loadTenantData(this.tenantId);
        },
        error: () => {
          // Slug not found — show empty state
          this.products = [];
          this.filteredProducts = [];
          this.loading = false;
        }
      });
      return;
    }

    // Para ruta pública, cargar datos del tenant específico
    if (this.tenantId && this.tenantId !== 'current-tenant') {
      this.loadTenantData(this.tenantId);
      return;
    }
    
    // Para ruta privada, cargar datos reales
    Promise.all([
      this.http.get<any>(`${this.baseUrl}/products`, { params: { limit: '5000' } }).toPromise(),
      this.http.get<any>(`${this.baseUrl}/sales`).toPromise()
    ]).then(async ([productsResponse, salesResponse]) => {
      this.products = (productsResponse.data || []).map((product: any) => ({
        ...product,
        image: product.images && product.images.length > 0 ? product.images[0].strImageUrl : null
      }));
      await this.aplicarEstadisticas(this.products);

      this.calculateStats();
      this.filteredProducts = [...this.products];
      this.loading = false;
    }).catch(() => {
      this.loadExampleData();
    });
  }

  /** Tema de la vitrina (público) y, con sesión de la cuenta de CycloNet, el permiso para cambiarlo. */
  private loadHomeTheme(): void {
    this.http.get<{ displayMode: string }>(`${this.baseUrl}/marketplace-config/home/theme`).subscribe({
      next: (r) => {
        if (isGridMode(r?.displayMode)) {
          this.homeThemeSaved = r.displayMode;
          this.displayMode = this.previewMode && isGridMode(this.previewMode) ? this.previewMode : r.displayMode;
        }
      },
      error: () => {},
    });
    const token = typeof sessionStorage !== 'undefined' ? sessionStorage.getItem('token') || localStorage.getItem('token') : null;
    if (!token) return;
    this.homeAdminTenant = this.tenantOfToken(token);
    this.homeAdminState = 'checking';
    this.http.get<{ canEdit: boolean }>(`${this.baseUrl}/marketplace-config/home/theme/permissions`, {
      headers: { Authorization: `Bearer ${token}` },
    }).subscribe({
      next: (r) => {
        this.canEditHomeTheme = !!r?.canEdit;
        this.homeAdminState = this.canEditHomeTheme ? 'allowed' : 'denied';
        if (this.canEditHomeTheme) this.loadFeaturedSettings(token);
      },
      error: (err) => {
        this.canEditHomeTheme = false;
        this.homeAdminState = err?.status === 401 ? 'expired' : 'denied';
      },
    });
  }

  /** tenantId del JWT (solo para mostrarlo; el permiso lo decide el servidor). */
  private tenantOfToken(token: string): string {
    try {
      const payload = JSON.parse(atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')));
      return String(payload?.tenantId || '');
    } catch {
      return '';
    }
  }

  /** Inicia sesión en InOut y vuelve a la vitrina como administrador. */
  get homeAdminLoginUrl(): string {
    return '/login?returnUrl=' + encodeURIComponent('/marketplace/home');
  }

  saveHomeTheme(): void {
    const token = sessionStorage.getItem('token') || localStorage.getItem('token');
    if (!token) return;
    this.savingHomeTheme = true;
    this.http.patch<{ displayMode: string }>(`${this.baseUrl}/marketplace-config/home/theme`, { displayMode: this.displayMode }, {
      headers: { Authorization: `Bearer ${token}` },
    }).subscribe({
      next: (r) => {
        this.savingHomeTheme = false;
        this.homeThemeSaved = r.displayMode;
        Swal.fire({ icon: 'success', title: 'Tema guardado', text: `CycloNet Market se mostrará con el tema ${this.displayModeLabel.replace('Tarjetas · ', '')}`, timer: 2000, showConfirmButton: false });
      },
      error: (err) => {
        this.savingHomeTheme = false;
        Swal.fire({ icon: 'error', title: 'No se pudo guardar', text: err?.error?.message || 'Intenta de nuevo.' });
      },
    });
  }

  loadAllProducts(): void {
    // Vitrina general: lo que cada tienda marcó visible en su MarketPlace. La
    // categoría del filtro es el sector del contrato de la tienda en Authoriza.
    Promise.all([
      this.http.get<any>(`${this.baseUrl}/products/all`).toPromise(),
      this.http.get<any[]>(`${this.baseUrl}/marketplace-config`).toPromise().catch(() => []),
    ]).then(async ([productsResponse, configs]) => {
      const raw: any[] = productsResponse?.data || [];
      (configs || []).forEach((c: any) => { if (c?.tenantId && c?.slug) this.homeStoreSlugs[c.tenantId] = c.slug; });

      const tenantIds = [...new Set(raw.map((p) => p.strTenantId).filter(Boolean))] as string[];
      const contracts = await Promise.all(tenantIds.map((id) =>
        this.http.get<any>(`${environment.auth.authorizaUrl}/contracts/tenant/${id}`).toPromise().catch(() => null)));
      tenantIds.forEach((id, i) => {
        const c = contracts[i];
        this.homeTenantSectors[id] = c?.businessSector || 'general';
        const b = c?.user?.basicData || {};
        const person = `${b.naturalPersonData?.firstName || ''} ${b.naturalPersonData?.firstSurname || ''}`.trim();
        this.homeTenantNames[id] = b.legalEntityData?.businessName || person || this.homeStoreSlugs[id] || 'Tienda';
      });
      // Logos (Configuración > Identidad del negocio): no bloquean la vitrina
      tenantIds.forEach((id) => this.brandingService.getPublic(id).subscribe({
        next: (br) => { this.homeTenantLogos[id] = br?.logoWebUrl || null; this.buildHomeShowcase(); },
        error: () => {},
      }));
      // Nombre de la tienda: el mismo que muestra su encabezado (parámetro
      // NEGOCIO_NOMBRE); la razón social del contrato queda de respaldo
      tenantIds.forEach((id) => this.http.get<{ name: string | null }>(`${this.baseUrl}/marketplace-config/${id}/store-name`).subscribe({
        next: (r) => { if (r?.name?.trim()) { this.homeTenantNames[id] = r.name.trim(); this.buildHomeShowcase(); } },
        error: () => {},
      }));

      const products: Product[] = raw.map((product: any) => ({
        ...product,
        image: product.images && product.images.length > 0 ? product.images[0].strImageUrl : null,
      }));
      this.products = this.interleaveByTenant(this.groupPresentations(products));
      await this.aplicarEstadisticas(this.products);

      this.calculateStats();
      this.filteredProducts = [...this.products];
      this.createProductGroups();
      this.createFeaturedProducts();
      this.setupCarousel();
      this.buildHomeShowcase();
      this.loading = false;
    }).catch(() => {
      this.products = [];
      this.filteredProducts = [];
      this.loading = false;
    });
  }

  /** Home: sector (contrato en Authoriza) y slug de la tienda de cada producto. */
  private homeTenantSectors: Record<string, string> = {};
  /** Home (CycloNet Market): tiendas y sectores para la portada propia. */
  homeStores: HomeStore[] = [];
  homeSectors: HomeSector[] = [];
  private homeTenantNames: Record<string, string> = {};
  private homeTenantLogos: Record<string, string | null> = {};
  private homeStoreSlugs: Record<string, string> = {};

  /** Tiendas destacadas (compraron "Destacado en CycloNet Market"): salen primero y con insignia. */
  private promotedTenants = new Set<string>();

  /** Carga las tiendas destacadas y reordena la vitrina si ya estaba cargada. */
  private loadPromotedStores(): void {
    this.http.get<{ tenantIds: string[] }>(`${this.baseUrl}/market-featured/active`).subscribe({
      next: (r) => {
        this.promotedTenants = new Set(r?.tenantIds || []);
        if (!this.promotedTenants.size || !this.products.length) return;
        this.products = this.interleaveByTenant(this.products);
        this.filteredProducts = [...this.products];
        this.buildHomeShowcase();
      },
      error: () => { /* sin destacados: la vitrina sigue igual */ },
    });
  }

  // ─── Destacados: precios y cupos (solo la cuenta de CycloNet) ───
  featuredSettings = { priceWeek: 0, priceMonth: 0, slots: 6 };
  savingFeaturedSettings = false;

  private loadFeaturedSettings(token: string): void {
    this.http.get<typeof this.featuredSettings>(`${this.baseUrl}/market-featured/settings`, { headers: { Authorization: `Bearer ${token}` } })
      .subscribe({ next: (s) => { if (s) this.featuredSettings = s; }, error: () => undefined });
  }

  saveFeaturedSettings(): void {
    const token = sessionStorage.getItem('authToken') || sessionStorage.getItem('token') || '';
    this.savingFeaturedSettings = true;
    this.http.patch<typeof this.featuredSettings>(`${this.baseUrl}/market-featured/settings`, {
      priceWeek: Number(this.featuredSettings.priceWeek) || 0,
      priceMonth: Number(this.featuredSettings.priceMonth) || 0,
      slots: Number(this.featuredSettings.slots) || 6,
    }, { headers: { Authorization: `Bearer ${token}` } }).subscribe({
      next: (s) => {
        this.savingFeaturedSettings = false;
        this.featuredSettings = s;
        Swal.fire({ icon: 'success', title: 'Destacados guardados', text: s.priceWeek || s.priceMonth ? 'Los negocios ya pueden comprar su destacado.' : 'Sin precios, los destacados quedan apagados.', timer: 2200, showConfirmButton: false });
      },
      error: () => {
        this.savingFeaturedSettings = false;
        Swal.fire({ icon: 'error', title: 'No se pudo guardar', text: 'Revisa tu sesión e intenta de nuevo.' });
      },
    });
  }

  /** Tiendas y sectores de la portada de CycloNet Market (con lo que hay en la vitrina). */
  private buildHomeShowcase(): void {
    const labels = new Map(HOME_SECTORS.map((c) => [c.value, c.label]));
    const byTenant = new Map<string, Product[]>();
    for (const p of this.products) {
      const t = (p as any).strTenantId;
      if (t) byTenant.set(t, [...(byTenant.get(t) || []), p]);
    }
    this.homeStores = [...byTenant.entries()]
      .filter(([t]) => this.homeStoreSlugs[t])
      .map(([t, items]) => ({
        tenantId: t,
        slug: this.homeStoreSlugs[t],
        name: this.homeTenantNames[t] || this.homeStoreSlugs[t],
        logo: this.homeTenantLogos[t] || null,
        sectorLabel: (() => { const cat = homeSectorOf(this.homeTenantSectors[t]); return cat === '31' ? 'Tienda local' : labels.get(cat) || 'Tienda local'; })(),
        count: items.length,
        cover: items.find((p) => p.image)?.image || null,
        promoted: this.promotedTenants.has(t),
      }))
      .sort((a, b) => Number(b.promoted) - Number(a.promoted) || b.count - a.count);
    const counts = new Map<string, number>();
    // Foto de cada sector (círculos de la portada): la del primer producto con foto
    const images = new Map<string, string>();
    for (const p of this.products) {
      const cat = this.categoryOf(p);
      if (cat && cat !== 'all') counts.set(cat, (counts.get(cat) || 0) + 1);
      if (cat && cat !== 'all' && p.image && !images.has(cat)) images.set(cat, p.image);
    }
    this.homeSectors = [...counts.entries()]
      .map(([value, count]) => ({ value, label: labels.get(value) || 'Otros', count, image: images.get(value) || null }))
      .sort((a, b) => b.count - a.count);
  }

  onHomeSearch(term: string): void {
    this.searchTerm = term;
    this.filterProducts();
    this.scrollToProducts();
  }

  /** Vitrina: menú "Categorías" de la cabecera (reemplaza la fila de píldoras). */
  catMenuOpen = false;

  /** Nombre de la categoría elegida para el botón del menú ("Moda y Belleza"). */
  get selectedCategoryLabel(): string {
    return this.homeSectors.find((s) => s.value === this.selectedCategory)?.label
      || this.getVisibleCategories().find((c) => c.value === this.selectedCategory)?.label
      || 'Categorías';
  }

  /** Elige una categoría desde el menú: filtra el catálogo y baja a él. */
  chooseHomeCategory(value: string): void {
    this.catMenuOpen = false;
    this.onHomeSector(value);
  }

  onHomeSector(value: string): void {
    this.selectedCategory = value;
    this.filterProducts();
    this.scrollToProducts();
  }

  onHomeStore(store: HomeStore): void {
    this.rememberMarketRef(store.slug);
    window.location.href = `/marketplace/${store.slug}?ref=market`;
  }

  /**
   * Orden aleatorio justo entre tiendas: se barajan las tiendas y los productos
   * de cada una, y se toman por turnos (uno de cada tienda). Así una tienda con
   * muchos productos no copa el inicio de la vitrina.
   */
  private interleaveByTenant(products: Product[]): Product[] {
    const shuffle = <T>(arr: T[]): T[] => {
      const a = [...arr];
      for (let i = a.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [a[i], a[j]] = [a[j], a[i]];
      }
      return a;
    };
    const byTenant = new Map<string, Product[]>();
    for (const p of products) {
      const key = (p as any).strTenantId || '';
      byTenant.set(key, [...(byTenant.get(key) || []), p]);
    }
    // Las tiendas destacadas van primero en cada vuelta
    const queues = shuffle([...byTenant.entries()])
      .sort(([a], [b]) => Number(this.promotedTenants.has(b)) - Number(this.promotedTenants.has(a)))
      .map(([, list]) => shuffle(list));
    const out: Product[] = [];
    while (queues.some((q) => q.length)) {
      for (const q of queues) if (q.length) out.push(q.shift()!);
    }
    return out;
  }

  /** Categoría para el filtro: en el home, la del sector de la tienda. */
  private categoryOf(product: Product): string {
    if (this.tenantId === 'home') {
      return homeSectorOf(this.homeTenantSectors[(product as any).strTenantId]);
    }
    return product.intCategoryId != null ? product.intCategoryId.toString() : '';
  }

  loadTenantData(tenantId: string): void {
    this.checkExistingClientSession();
    this.storeLogoUrl = null;
    this.brandingService.getPublic(tenantId).subscribe({
      next: (b) => (this.storeLogoUrl = b?.logoWebUrl || null),
      error: () => (this.storeLogoUrl = null),
    });
    this.ordersPaused = false;
    this.http.get<{ ordersPaused: boolean }>(`${this.baseUrl}/usage-status/store/${tenantId}`).subscribe({
      next: (s) => (this.ordersPaused = !!s?.ordersPaused),
      error: () => {},
    });
    Promise.all([
      this.http.get<any>(`${this.baseUrl}/products/tenant/${tenantId}`).toPromise(),
      this.http.get<any>(`${environment.auth.authorizaUrl}/contracts/tenant/${tenantId}`).toPromise().catch(() => ({ businessSector: 'general' })),
      this.http.get<any>(`${this.baseUrl}/marketplace-config/${tenantId}`).toPromise().catch(() => null),
      // Materiales de reventa visibles (precio/stock por presentación)
      this.http.get<any[]>(`${this.baseUrl}/products/tenant/${tenantId}/resale`).toPromise().catch(() => []),
      this.http.get<any>(`${this.baseUrl}/marketplace-config/${tenantId}/payment-options`).toPromise().catch(() => null),
      this.http.get<any>(`${this.baseUrl}/marketplace-config/${tenantId}/scheduling`).toPromise().catch(() => null),
      // Combos y kits de la tienda, y promociones en curso
      this.http.get<any[]>(`${this.baseUrl}/combos/tenant/${tenantId}/catalog`).toPromise().catch(() => []),
      this.http.get<any[]>(`${this.baseUrl}/promotions/tenant/${tenantId}/live`).toPromise().catch(() => []),
      // Nombre del negocio configurado en los parámetros del período (título del tab)
      this.http.get<{ name: string | null }>(`${this.baseUrl}/marketplace-config/${tenantId}/store-name`).toPromise().catch(() => null),
      this.http.get<DeliveryOptions>(`${this.baseUrl}/marketplace-config/${tenantId}/delivery-options`).toPromise().catch(() => null),
      this.http.get<any>(`${this.baseUrl}/marketplace-config/${tenantId}/gift-cards`).toPromise().catch(() => null),
    ]).then(async ([productsResponse, contractResponse, configResponse, resaleResponse, paymentOptions, scheduling, combosResponse, livePromotions, storeNameResponse, deliveryOptions, giftCardOptions]) => {
      this.giftCardOptions = giftCardOptionsFrom(giftCardOptions);
      if (this.clientLoggedIn && this.giftCardOptions.enabled) this.loadMyGiftCards();
      this.storeContract = contractResponse || null;
      this.paymentOptions = paymentOptions || null;
      this.onlinePaymentsApi.storeStatus(tenantId).subscribe((s) => (this.onlinePayments = s));
      this.schedulingOptions = scheduling?.enabled ? scheduling : null;
      this.storeSchedule = scheduling || null;
      this.weekHours = showsHours(this.storeSchedule) ? weeklyHours(this.storeSchedule, new Date()) : [];
      this.deliveryOptions = deliveryOptions || null;
      // Por defecto, la modalidad que ofrezca la tienda (domicilio si ofrece ambas)
      this.fulfillment = this.deliveryOptions && !this.deliveryOptions.deliveryEnabled ? 'PICKUP' : 'DELIVERY';
      // Reservas de mesa (comer en el local)
      this.diningInfo = null;
      // Condiciones de compra por prenda (talla, medidas, tela…): las pide la tienda si las activó
      this.orderCustom = orderCustomFrom(null);
      this.http.get<any>(`${this.baseUrl}/marketplace-config/${tenantId}/order-custom`).subscribe({ next: (s) => (this.orderCustom = orderCustomFrom(s)), error: () => {} });
      this.diningPublic.info(tenantId).subscribe({ next: (i) => { this.diningInfo = i?.enabled ? i : null; }, error: () => {} });
      // Colecciones por temporada (aviso "Nueva colección" / "Próximamente" y filtros)
      this.storeCollections = [];
      this.http.get<StoreCollection[]>(`${this.baseUrl}/collections/store/${tenantId}`).subscribe({ next: (cs) => (this.storeCollections = cs || []), error: () => {} });
      this.products = (productsResponse.data || []).map((product: any) => ({
        ...product,
        itemType: 'product',
        image: product.images && product.images.length > 0 ? product.images[0].strImageUrl : null
      }));
      
      // Visibilidad: la decide cada producto o material en su formulario
      // («Mostrar en el catálogo del MarketPlace»); la API ya devuelve solo
      // esos. Antes además había que marcarlos en «Productos visibles» de la
      // configuración, y esa doble decisión confundía.

      // Los materiales de reventa NO dependen de la selección de productos del
      // MarketPlace: su visibilidad se configura en el propio material.
      const resaleItems: Product[] = (resaleResponse || []).map((item: any) => ({
        ...item,
        intCategoryId: item.categoryId,
        image: item.images && item.images.length > 0 ? item.images[0].strImageUrl : null
      }));
      this.products = [...this.products, ...resaleItems];

      // Combos y kits: entran como un ítem más del catálogo (carrito, menú y
      // checkout funcionan igual). El precio lo confirma el servidor.
      const comboItems: Product[] = (combosResponse || []).map((c: any) => ({
        strId: c.strId,
        strName: c.strName,
        strDescription: c.strDescription || `Incluye: ${(c.components || []).map((x: any) => `${x.quantity} x ${x.name}`).join(', ')}`,
        fltPrice: Number(c.fltPrice) || 0,
        strLocation: '',
        intCategoryId: null as any,
        strStatus: 'active',
        itemType: c.itemType === 'kit' ? 'kit' : 'combo',
        // Combo con componentes bajo pedido (available = null): no tiene tope
        ingQuantity: c.available === null || c.available === undefined ? undefined : Number(c.available),
        ingReservedStock: 0,
        // Combo virtual sin tope, o kit cuyos componentes son todos bajo pedido
        blnMadeToOrder: c.itemType === 'kit' ? !!c.madeToOrder : (c.available === null || c.available === undefined),
        intProductionLeadMinutes: c.itemType === 'kit' ? Math.round((Number(c.productionLeadHours) || 0) * 60) : undefined,
        comboIncludes: (c.components || []).map((x: any) => `${x.quantity} x ${x.name}`),
        ...(Number(c.listPrice) > Number(c.fltPrice) ? { listPrice: Number(c.listPrice), promoLabel: `Ahorras ${this.formatCurrency(Number(c.listPrice) - Number(c.fltPrice))}` } : {}),
        image: c.strImageUrl || undefined,
      }));
      this.products = [...comboItems, ...this.products];
      this.livePromotions = livePromotions || [];
      this.applyLivePromotions(this.livePromotions);
      this.products = this.groupPresentations(this.products);
      this.promoTexts = this.livePromotions.map((p) => this.promoBannerText(p));
      this.todayHours = this.computeTodayHours();

      // Load display mode from config
      if (configResponse && configResponse.displayMode) {
        this.displayMode = configResponse.displayMode;
        this.savedDisplayMode = configResponse.displayMode;
      }
      this.palette = this.savedPalette = configResponse?.palette || null;
      if (this.previewMode && !this.isAdminMode) {
        this.displayMode = this.previewMode;
        this.palette = this.previewPalette;
      }
      this.storeWhatsapp = configResponse?.whatsapp || '';
      this.storeWelcome = configResponse?.welcomeMessage || '';
      this.menuExtras = menuExtrasFrom(configResponse?.menuExtras);
      // Las zonas con valor (Entrega) son las que muestra la carta
      if (this.deliveryOptions?.zones?.length) {
        this.menuExtras = { ...this.menuExtras, deliveryZones: this.deliveryOptions.zones.map((z) => z.name) };
      }
      
      // Obtener nombre del negocio y sector
      const businessSector = contractResponse?.businessSector || 'general';
      this.businessSector = businessSector;
      this.businessName = contractResponse?.user?.basicData?.legalEntityData?.businessName || 
                          contractResponse?.user?.basicData?.naturalPersonData?.strFirstName || '';
      // Tienda personalizada: el tab muestra el nombre del negocio (parámetro
      // NEGOCIO_NOMBRE del período; si no está, la razón social de Authoriza)
      const storeName = storeNameResponse?.name || this.businessName || configResponse?.slug;
      this.storeName = storeName || '';
      if (storeName) this.titleService.setTitle(storeName);
      if (this.requestedLegal) {
        this.openLegal(this.requestedLegal);
        this.requestedLegal = null;
      }

      this.customizeMarketplaceBySector(businessSector);
      // Modo menú guardado en una tienda que no es restaurante: se ve en tarjetas.
      // En el panel queda "Tarjetas" sin guardar, para que el aviso pida guardarlo.
      if (!this.setupProfile.menuDisplay && this.isMenuMode()) this.displayMode = 'grid';
      await this.aplicarEstadisticas(this.products);

      this.calculateStats();
      this.filteredProducts = [...this.products];
      this.createProductGroups();
      this.createFeaturedProducts();
      this.setupCarousel();
      this.loading = false;
    })
    .catch(() => {
      this.loadExampleData();
    });
  }

  loadExampleData(): void {
    // Datos de ejemplo para la vista pública
    this.products = [
      {
        strId: '1',
        strName: 'PATACÓN RELLENO DE CARNE DESMECHADA',
        strDescription: 'Crocante patacón de plátano verde servido con carne desmechada jugosa, gratinado con queso mozzarella y terminado con un toque de cilantro y salsa rosada.',
        fltPrice: 16000,
        strLocation: 'Sitio Principal',
        intCategoryId: 23,
        strStatus: 'active',
        views: 245,
        sales: 67,
        rating: 4.8,
        image: 'https://images.unsplash.com/photo-1565299624946-b28f40a0ca4b?w=400&h=300&fit=crop'
      },
      {
        strId: '2',
        strName: 'AREPA ASADA RELLENA CON CARNE DESMECHADA',
        strDescription: 'Deliciosa arepa asada rellena con carne desmechada jugosa, acompañada de queso rallado y salsa de ajo.',
        fltPrice: 12000,
        strLocation: 'Sitio Principal',
        intCategoryId: 23,
        strStatus: 'active',
        views: 189,
        sales: 43,
        rating: 5.0,
        image: 'https://images.unsplash.com/photo-1565299624946-b28f40a0ca4b?w=400&h=300&fit=crop'
      },
      {
        strId: '3',
        strName: 'TALADRO INALÁMBRICO 18V',
        strDescription: 'Taladro inalámbrico profesional de 18V con batería de larga duración. Ideal para trabajos de construcción.',
        fltPrice: 180000,
        strLocation: 'Ferretería Norte',
        intCategoryId: 25,
        strStatus: 'active',
        views: 156,
        sales: 89,
        rating: 4.3,
        image: 'https://images.unsplash.com/photo-1504148455328-c376907d081c?w=400&h=300&fit=crop'
      },
      {
        strId: '4',
        strName: 'CAMISETA POLO PREMIUM',
        strDescription: 'Camiseta polo de algodón 100% premium, disponible en varios colores. Perfecta para uso casual o formal.',
        fltPrice: 45000,
        strLocation: 'Tienda Centro',
        intCategoryId: 24,
        strStatus: 'active',
        views: 189,
        sales: 43,
        rating: 4.5,
        image: 'https://images.unsplash.com/photo-1521572163474-6864f9cf17ab?w=400&h=300&fit=crop'
      },
      {
        strId: '5',
        strName: 'LÁMPARA DECORATIVA LED',
        strDescription: 'Elegante lámpara decorativa con tecnología LED, perfecta para crear ambientes acogedores en el hogar.',
        fltPrice: 85000,
        strLocation: 'Hogar & Estilo',
        intCategoryId: 26,
        strStatus: 'active',
        views: 134,
        sales: 56,
        rating: 4.6,
        image: 'https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?w=400&h=300&fit=crop'
      },
      {
        strId: '6',
        strName: 'ZAPATILLAS DEPORTIVAS',
        strDescription: 'Zapatillas deportivas de alta calidad para running y entrenamiento. Tecnología de amortiguación avanzada.',
        fltPrice: 120000,
        strLocation: 'Deportes Pro',
        intCategoryId: 27,
        strStatus: 'active',
        views: 98,
        sales: 34,
        rating: 4.9,
        image: 'https://images.unsplash.com/photo-1542291026-7eec264c27ff?w=400&h=300&fit=crop'
      },
      {
        strId: '7',
        strName: 'CONSULTORÍA EMPRESARIAL',
        strDescription: 'Servicio de consultoría empresarial especializada en optimización de procesos y estrategia de negocio.',
        fltPrice: 250000,
        strLocation: 'Servicios Pro',
        intCategoryId: 28,
        strStatus: 'active',
        views: 312,
        sales: 78,
        rating: 4.7,
        image: 'https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?w=400&h=300&fit=crop'
      },
      {
        strId: '7',
        strName: 'HAMBURGUESA ARTESANAL',
        strDescription: 'Hamburguesa gourmet con carne 100% res, queso cheddar, lechuga, tomate y salsa especial de la casa.',
        fltPrice: 15000,
        strLocation: 'Sitio 3',
        intCategoryId: 23,
        strStatus: 'active',
        views: 278,
        sales: 92,
        rating: 4.4,
        image: 'https://images.unsplash.com/photo-1568901346375-23c9450c58cd?w=400&h=300&fit=crop'
      },
      {
        strId: '8',
        strName: 'PIZZA MARGHERITA',
        strDescription: 'Pizza clásica italiana con salsa de tomate, mozzarella fresca, albahaca y aceite de oliva extra virgen.',
        fltPrice: 22000,
        strLocation: 'Sitio 2',
        intCategoryId: 23,
        strStatus: 'active',
        views: 445,
        sales: 156,
        rating: 4.8,
        image: 'https://images.unsplash.com/photo-1574071318508-1cdbab80d002?w=400&h=300&fit=crop'
      },
      {
        strId: '9',
        strName: 'SMOOTHIE TROPICAL',
        strDescription: 'Batido refrescante con mango, piña, maracuyá y un toque de coco. Rico en vitaminas y antioxidantes.',
        fltPrice: 6500,
        strLocation: 'Sitio 1',
        intCategoryId: 24,
        strStatus: 'active',
        views: 167,
        sales: 73,
        rating: 4.5,
        image: 'https://images.unsplash.com/photo-1553530666-ba11a7da3888?w=400&h=300&fit=crop'
      },
      {
        strId: '10',
        strName: 'TACOS MEXICANOS',
        strDescription: 'Auténticos tacos con tortilla de maíz, carne al pastor, cebolla, cilantro y salsa verde picante.',
        fltPrice: 13500,
        strLocation: 'Sitio 3',
        intCategoryId: 23,
        strStatus: 'active',
        views: 203,
        sales: 85,
        rating: 4.6,
        image: 'https://images.unsplash.com/photo-1565299585323-38174c4a6c18?w=400&h=300&fit=crop'
      },
      {
        strId: '11',
        strName: 'CAFÉ COLOMBIANO PREMIUM',
        strDescription: 'Café 100% colombiano de origen único, tostado artesanalmente. Notas de chocolate y caramelo.',
        fltPrice: 5500,
        strLocation: 'Sitio 1',
        intCategoryId: 24,
        strStatus: 'active',
        views: 189,
        sales: 124,
        rating: 4.9,
        image: 'https://images.unsplash.com/photo-1509042239860-f550ce710b93?w=400&h=300&fit=crop'
      },
      {
        strId: '12',
        strName: 'CHEESECAKE DE FRUTOS ROJOS',
        strDescription: 'Delicioso cheesecake cremoso con base de galleta y cobertura de frutos rojos frescos.',
        fltPrice: 9500,
        strLocation: 'Sitio 2',
        intCategoryId: 25,
        strStatus: 'active',
        views: 145,
        sales: 67,
        rating: 4.7,
        image: 'https://images.unsplash.com/photo-1533134242443-d4fd215305ad?w=400&h=300&fit=crop'
      }
    ];
    
    this.calculateStats();
    this.filteredProducts = [...this.products];
    this.createProductGroups();
    this.createFeaturedProducts();
    this.setupCarousel();
    this.loading = false;
  }

  calculateStats(): void {
    this.stats.totalProducts = this.products.length;
    this.stats.totalViews = this.products.reduce((sum, p) => sum + (p.views || 0), 0);
    this.stats.totalSales = this.products.reduce((sum, p) => sum + (p.sales || 0), 0);
    
    this.stats.mostViewedProduct = this.products.reduce((max, p) => 
      (p.views || 0) > (max?.views || 0) ? p : max, this.products[0] || null);
    
    this.stats.mostSoldProduct = this.products.reduce((max, p) => 
      (p.sales || 0) > (max?.sales || 0) ? p : max, this.products[0] || null);
    
    // No hay calificaciones reales: el "mejor" es el más vendido
    this.stats.topRatedProduct = this.stats.mostSoldProduct;
  }

  onSearch(): void {
    this.filterProducts();
  }

  onCategoryChange(): void {
    this.filterProducts();
  }

  onSortChange(): void {
    this.sortProducts();
  }

  filterProducts(): void {
    this.filteredProducts = this.products.filter(product => {
      const term = (this.searchTerm || '').toLowerCase();
      const matchesSearch = (product.strName || '').toLowerCase().includes(term) ||
                           (product.strDescription || '').toLowerCase().includes(term);
      const matchesCategory = this.selectedCategory === 'all'
        || (this.selectedCategory.startsWith('col:') ? product.collection?.id === this.selectedCategory.slice(4)
          : this.selectedCategory === 'promos' ? this.isOffer(product) : this.categoryOf(product) === this.selectedCategory);
      return matchesSearch && matchesCategory;
    });
    this.sortProducts();
  }

  sortProducts(): void {
    this.filteredProducts.sort((a, b) => {
      switch (this.sortBy) {
        case 'price-low':
          return parseFloat(a.fltPrice.toString()) - parseFloat(b.fltPrice.toString());
        case 'price-high':
          return parseFloat(b.fltPrice.toString()) - parseFloat(a.fltPrice.toString());
        case 'views':
          return (b.views || 0) - (a.views || 0);
        case 'sales':
          return (b.sales || 0) - (a.sales || 0);
        case 'rating': // opción vieja: se ordena por más vendidos
          return (b.sales || 0) - (a.sales || 0);
        default:
          return a.strName.localeCompare(b.strName);
      }
    });
  }

  /** Formato de pesos de los pedidos: "$2.362.200". */
  formatCurrency(value: number): string {
    return formatCop(value);
  }

  formatNumber(value: number): string {
    return new Intl.NumberFormat('es-CO').format(value);
  }

  getStarRating(rating: number): string[] {
    const stars = [];
    const fullStars = Math.floor(rating);
    const hasHalfStar = rating % 1 >= 0.5;
    
    for (let i = 0; i < fullStars; i++) {
      stars.push('full');
    }
    if (hasHalfStar) {
      stars.push('half');
    }
    while (stars.length < 5) {
      stars.push('empty');
    }
    return stars;
  }

  onImageError(event: any, product: Product): void {
    this.imageErrors.add(product.strId);
  }

  hasImageError(productId: string): boolean {
    return this.imageErrors.has(productId);
  }

  setupCarousel(): void {
    this.carouselProducts = this.getRandomProducts(4, this.products);
    if (this.carouselProducts.length > 0) {
      this.startCarousel();
      this.startCarouselRotation();
    }
  }

  getRandomProducts(count: number, products: Product[] = this.products): Product[] {
    const productsWithImages = products.filter(p => p.image);
    const shuffled = [...productsWithImages].sort(() => 0.5 - Math.random());
    return shuffled.slice(0, count);
  }

  startCarouselRotation(): void {
    if (typeof window !== 'undefined') {
      setInterval(() => {
        this.carouselProducts = this.getRandomProducts(4);
        this.currentSlide = 0;
      }, 30000); // 30 segundos - configurable más adelante
    }
  }

  startCarousel(): void {
    if (typeof window !== 'undefined') {
      this.carouselInterval = setInterval(() => {
        this.currentSlide = (this.currentSlide + 1) % this.carouselProducts.length;
      }, 3000);
    }
  }

  /** Reinicia el autoplay tras una interacción manual (para no saltar de inmediato). */
  private restartCarouselAutoplay(): void {
    if (typeof window === 'undefined' || this.carouselProducts.length === 0) return;
    if (this.carouselInterval) clearInterval(this.carouselInterval);
    this.startCarousel();
  }

  /** Ir a un slide específico (dots). */
  goToSlide(index: number): void {
    if (!this.carouselProducts.length) return;
    this.currentSlide = (index + this.carouselProducts.length) % this.carouselProducts.length;
    this.restartCarouselAutoplay();
  }

  /** Slide siguiente (flecha derecha). */
  nextSlide(): void {
    if (!this.carouselProducts.length) return;
    this.currentSlide = (this.currentSlide + 1) % this.carouselProducts.length;
    this.restartCarouselAutoplay();
  }

  /** Slide anterior (flecha izquierda). */
  prevSlide(): void {
    if (!this.carouselProducts.length) return;
    this.currentSlide = (this.currentSlide - 1 + this.carouselProducts.length) % this.carouselProducts.length;
    this.restartCarouselAutoplay();
  }

  ngOnDestroy(): void {
    this.stopModalCarousel();
    // Restaurar título original al salir del marketplace
    this.titleService.setTitle('InOut');
    this.headerObserver?.disconnect();
    
    if (this.carouselInterval && typeof window !== 'undefined') {
      clearInterval(this.carouselInterval);
    }
  }

  getCardClass(index: number): string {
    const patterns = ['card-standard', 'card-wide', 'card-compact', 'card-featured'];
    return patterns[index % patterns.length];
  }

  isCompactCard(index: number): boolean {
    return index % 4 === 2;
  }

  createProductGroups(): void {
    const groups = [
      { title: '🍽️ Alimentos y Bebidas', category: 23, icon: '🍽️' },
      { title: '👕 Moda y Estilo', category: 24, icon: '👕' },
      { title: '🔨 Herramientas', category: 25, icon: '🔨' },
      { title: '🏠 Hogar y Decoración', category: 26, icon: '🏠' }
    ];

    this.productGroups = groups.map(group => ({
      title: group.title,
      products: this.filteredProducts.filter(p => this.categoryOf(p) === String(group.category)).slice(0, 6)
    })).filter(group => group.products.length > 0);

    // Si no hay productos por categoría, mostrar todos los productos sin agrupar
    if (this.productGroups.length === 0) {
      this.productGroups = [
        { title: '📦 Todos los Productos', products: this.filteredProducts }
      ];
    }
  }

  createFeaturedProducts(): void {
    const productsToUse = this.products;
    // Destacados = los más vendidos de verdad (antes: calificación inventada >= 4.5)
    this.featuredProducts = productsToUse.filter(p => (p.sales || 0) > 0)
      .sort((a, b) => (b.sales || 0) - (a.sales || 0)).slice(0, 10);
    if (this.featuredProducts.length === 0) {
      this.featuredProducts = productsToUse.slice(0, 10);
    }
    // La cinta se mueve con CSS (animación de -50%): la lista va duplicada
    this.infiniteFeaturedProducts = [...this.featuredProducts, ...this.featuredProducts];
  }


  customizeMarketplaceBySector(sector: string): void {
    if (sector !== 'general') {
      this.selectedCategory = this.getSectorCategory(sector);
      this.filterProducts();
    }
  }

  // ═══════ DISPLAY MODE ═══════
  setDisplayMode(mode: string): void {
    // Cada tema tiene sus paletas: al cambiar de tema se empieza por la original
    if (mode !== this.displayMode) this.palette = null;
    this.displayMode = mode;
  }

  /** Paletas del tema elegido (vacío si no tiene, p. ej. Minorista). */
  get themePalettes(): ThemePalette[] {
    return palettesFor(this.displayMode);
  }

  /** Paleta activa del selector (la original si no hay otra). */
  get activePalette(): string {
    return paletteFor(this.displayMode, this.palette) || this.themePalettes[0]?.value || '';
  }

  setPalette(value: string): void {
    this.palette = paletteFor(this.displayMode, value);
  }

  /** Paleta del menú de restaurante (null = la original del diseño). */
  get menuPalette(): string | null {
    return paletteFor(this.displayMode, this.palette);
  }

  /** Abre la tienda pública con el diseño elegido, aún sin guardar. */
  previewDisplayMode(): void {
    if (typeof window === 'undefined') return;
    const store = this.savedSlug || this.tenantId;
    const color = paletteFor(this.displayMode, this.palette);
    window.open(`/marketplace/${store}?vista=${this.displayMode}${color ? '&color=' + color : ''}`, '_blank', 'noopener');
  }

  isMenuMode(): boolean {
    return isMenuMode(this.displayMode);
  }

  isGridMode(): boolean {
    return isGridMode(this.displayMode);
  }

  /** El modo elegido es distinto del guardado (en la tienda pública aún no se ve). */
  get displayModeUnsaved(): boolean {
    return this.displayMode !== this.savedDisplayMode
      || paletteFor(this.displayMode, this.palette) !== paletteFor(this.savedDisplayMode, this.savedPalette);
  }

  get displayModeLabel(): string {
    const color = paletteFor(this.displayMode, this.palette) ? ` · ${paletteLabel(this.displayMode, this.palette)}` : '';
    const v = MENU_VARIANTS.find((m) => m.value === this.displayMode);
    if (v) return `Menú · ${v.label}${color}`;
    return `Tarjetas · ${GRID_THEMES.find((t) => t.value === this.displayMode)?.label || 'Nocturno'}${color}`;
  }

  /** La tienda pública se muestra como menú de restaurante (vista completa). */
  get showMenuBoard(): boolean {
    // El menú (carta) es solo de restaurantes: las demás tiendas se ven en tarjetas
    return this.isMenuMode() && this.setupProfile.menuDisplay && !this.isAdminMode && this.tenantId !== 'home';
  }

  /** Cantidades para el menú: se recalcula solo cuando cambia el carrito. */
  get cartQuantities(): Record<string, number> {
    const key = this.cart.map((i) => `${i.product.strId}:${i.quantity}`).join('|');
    if (key !== this.menuQtyKey) {
      this.menuQtyKey = key;
      const totals: Record<string, number> = {};
      for (const i of this.cart) {
        // Las presentaciones suman en la tarjeta de su familia
        const id = this.variantCardOf[i.product.strId] || i.product.strId;
        totals[id] = (totals[id] || 0) + i.quantity;
      }
      this.menuQuantities = totals;
    }
    return this.menuQuantities;
  }

  decreaseFromMenu(product: Product): void {
    // Producto armado: se quita de la última combinación agregada
    const item = [...this.cart].reverse().find((i) => i.product.strId === product.strId || this.variantCardOf[i.product.strId] === product.strId);
    if (!item) return;
    if (item.quantity > 1) this.updateCartQuantity(item, item.quantity - 1);
    else this.removeFromCart(item);
  }

  saveDisplayMode(): void {
    const token = sessionStorage.getItem('token') || localStorage.getItem('token');
    if (!token) return;

    const palette = paletteFor(this.displayMode, this.palette);
    const payload = {
      tenantId: this.tenantId,
      displayMode: this.displayMode,
      // '' = la paleta original del tema
      palette: palette || '',
    };

    this.http.post(`${this.baseUrl}/marketplace-config`, payload, {
      headers: { Authorization: `Bearer ${token}` }
    }).subscribe({
      next: () => {
        this.savedDisplayMode = this.displayMode;
        this.savedPalette = palette;
        Swal.fire({
          icon: 'success',
          title: 'Modo de visualización guardado',
          text: `Tu marketplace se mostrará como ${this.displayModeLabel.toLowerCase()}`,
          timer: 2000,
          showConfirmButton: false
        });
      },
      error: () => {
        Swal.fire({ icon: 'error', title: 'Error', text: 'No se pudo guardar el modo de visualización' });
      }
    });
  }

  getProductsByCategory(): { category: string; categoryId: string; products: Product[] }[] {
    const categoryMap: { [key: string]: string } = {
      '23': 'Alimentos y Restaurantes',
      '24': 'Moda y Belleza',
      '25': 'Ferretería y Electrónicos',
      '26': 'Hogar y Salud',
      '27': 'Deportes y Automotriz',
      '28': 'Servicios'
    };

    const grouped: { [key: string]: Product[] } = {};
    for (const product of this.filteredProducts) {
      const catId = product.intCategoryId?.toString() || 'other';
      if (!grouped[catId]) {
        grouped[catId] = [];
      }
      grouped[catId].push(product);
    }

    return Object.entries(grouped).map(([catId, products]) => ({
      category: categoryMap[catId] || 'Otros',
      categoryId: catId,
      products
    }));
  }

  private checkAuthentication(): void {
    if (typeof window === 'undefined' || typeof sessionStorage === 'undefined') {
      return;
    }
    
    const token = sessionStorage.getItem('token') || localStorage.getItem('token');
    if (!token) {
      Swal.fire({
        icon: 'error',
        title: 'Acceso Denegado',
        text: 'Debes iniciar sesión para acceder al modo administrador.',
        confirmButtonText: 'Entendido'
      }).then(() => {
        this.isAdminMode = false;
        window.location.href = `/marketplace/${this.tenantId}`;
      });
      return;
    }
    
    // Verificar que el token sea válido
    this.http.get(`${this.baseUrl}/auth/verify`, {
      headers: { Authorization: `Bearer ${token}` }
    }).subscribe({
      next: (response: any) => {
        // Si el usuario está autenticado pero está en el tenantId incorrecto, redirigir a su tenant
        if (response.tenantId !== this.tenantId) {
          window.location.href = `/marketplace/${response.tenantId}?admin=true`;
          return;
        }
      },
      error: () => {
        Swal.fire({
          icon: 'error',
          title: 'Sesión Expirada',
          text: 'Por favor, inicia sesión nuevamente.',
          confirmButtonText: 'Entendido'
        }).then(() => {
          localStorage.removeItem('token');
          this.isAdminMode = false;
          window.location.href = `/marketplace/${this.tenantId}`;
        });
      }
    });
  }

  getSectorCategory(sector: string): string {
    const sectorCategoryMap: { [key: string]: string } = {
      'restaurant': '23', // Alimentos y Restaurantes
      'fashion': '24',    // Moda y Belleza
      'hardware': '25',   // Ferretería y Electrónicos
      'beauty': '24',     // Moda y Belleza
      'electronics': '25', // Ferretería y Electrónicos
      'automotive': '27',  // Deportes y Automotriz
      'health': '26',     // Hogar y Salud
      'sports': '27',     // Deportes y Automotriz
      'home': '26',       // Hogar y Salud
      'services': '28',   // Servicios
      'retail': 'all'     // Tienda de barrio (todos)
    };
    return sectorCategoryMap[sector] || 'all';
  }

  /** Categorías + "Ofertas" (combos y productos en promoción) de segunda, cuando las hay. */
  getVisibleCategories(): Array<{value: string, label: string}> {
    const base = this.baseCategories();
    if (this.tenantId === 'home') return base;
    // Colecciones vigentes que tienen productos: un filtro cada una, después de "Todas"
    const collections = this.storeCollections
      .filter((c) => c.status === 'ACTIVE' && this.products.some((p) => p.collection?.id === c.id))
      .map((c) => ({ value: 'col:' + c.id, label: c.isNew ? `✨ ${c.name}` : c.name }));
    const offers = this.hasOffers ? [{ value: 'promos', label: '🔥 Ofertas' }] : [];
    return [base[0], ...collections, ...offers, ...base.slice(1)];
  }

  // ── Combos y promociones ──

  /** Combo/kit o producto con precio de promoción. */
  isOffer(product: Product): boolean {
    return product.itemType === 'combo' || product.itemType === 'kit' || this.hasPromo(product);
  }

  /** Lo que va en la franja de ofertas: primero combos y kits, luego productos en promoción. */
  get offerProducts(): Product[] {
    const offers = this.products.filter((p) => this.isOffer(p));
    const isCombo = (p: Product) => (p.itemType === 'combo' || p.itemType === 'kit' ? 0 : 1);
    return offers.sort((a, b) => isCombo(a) - isCombo(b));
  }

  get hasOffers(): boolean {
    return this.products.some((p) => this.isOffer(p));
  }

  /** "Hora feliz -20% · hasta las 6:00 p. m." / "… · hasta el 15 oct". */
  promoBannerText(promo: any): string {
    let until = '';
    if (promo.timeTo) {
      const [h, m] = String(promo.timeTo).split(':').map(Number);
      const d = new Date(2000, 0, 1, h, m || 0);
      until = ` · hasta las ${d.toLocaleTimeString('es-CO', { hour: 'numeric', minute: '2-digit' })}`;
    } else if (promo.endDate) {
      const [y, mo, da] = String(promo.endDate).slice(0, 10).split('-').map(Number);
      until = ` · hasta el ${new Date(y, mo - 1, da).toLocaleDateString('es-CO', { day: 'numeric', month: 'short' })}`;
    }
    return `${promo.strName} ${promo.label}${until}`;
  }

  /**
   * Horario de pedidos de hoy (hora de Colombia), según la programación de
   * pedidos de la tienda. null si la tienda no la tiene configurada.
   */
  private computeTodayHours(): { open: boolean; label: string } | null {
    return showsHours(this.storeSchedule) ? todayStatus(this.storeSchedule, new Date()) : null;
  }

  /** La tienda solo atiende en su horario y ahora está cerrada: no hay pedidos "lo antes posible". */
  get closedNow(): boolean {
    return !!this.storeSchedule?.onlyDuringHours && !isOpenAt(this.storeSchedule, new Date());
  }

  /** Cerrada y sin programación: solo se puede pedir en el horario (los bonos no dependen de él). */
  get orderBlockedByHours(): boolean {
    return this.closedNow && !this.schedulingOptions && !this.cartIsGiftOnly && this.fulfillment !== 'DINE_IN';
  }

  get closedMessage(): string {
    const next = this.storeSchedule ? nextOpeningLabel(this.storeSchedule, new Date()) : null;
    return next ? `La tienda está cerrada en este momento. Abrimos ${next}`.replace(/\.?$/, '.') : 'La tienda está cerrada en este momento.';
  }

  /** Nombre de la tienda para el encabezado: la última palabra va resaltada. */
  get heroTitle(): { lead: string; accent: string } {
    const words = (this.storeName || 'Nuestra tienda').trim().split(/\s+/);
    if (words.length === 1) return { lead: '', accent: words[0] };
    return { lead: words.slice(0, -1).join(' '), accent: words[words.length - 1] };
  }

  /** Formas de pago que la tienda tiene activas, en una frase ("Contado o contra entrega"). */
  get paymentSummary(): string {
    const o = this.paymentOptions;
    if (!o) return '';
    const names = [
      o.contado?.enabled && 'contado',
      o.contraEntrega?.enabled && 'contra entrega',
      o.mitadMitad?.enabled && '50/50',
      o.planSepare?.enabled && 'plan separe',
      o.credito?.enabled && 'crédito',
    ].filter(Boolean) as string[];
    if (!names.length) return '';
    const text = names.length === 1 ? names[0] : `${names.slice(0, -1).join(', ')} o ${names[names.length - 1]}`;
    return text.charAt(0).toUpperCase() + text.slice(1);
  }

  /** "Domicilios en Turbaco y Bonanza" (vacío si la tienda no configuró zonas). */
  get zonesText(): string {
    return joinZones(this.menuExtras.deliveryZones);
  }

  hasExtraPhotos(block: { items: { imageUrl: string | null }[] }): boolean {
    return block.items.some((i) => !!i.imageUrl);
  }

  /** Enlace de WhatsApp de la tienda (número colombiano de 10 dígitos → +57). */
  get storeWhatsappLink(): string | null {
    const digits = (this.storeWhatsapp || '').replace(/\D/g, '');
    if (!digits) return null;
    return `https://wa.me/${digits.length === 10 ? '57' + digits : digits}`;
  }

  /** Lleva a la lista de productos (botón del encabezado de la tienda). */
  scrollToProducts(): void {
    document.querySelector('.products-section')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  private trackHeaderHeight(): void {
    const header = this.mkHeader?.nativeElement;
    if (!header || typeof ResizeObserver === 'undefined') return;
    this.headerObserver = new ResizeObserver(() =>
      this.hostEl.nativeElement.style.setProperty('--mk-header-h', `${header.offsetHeight}px`));
    this.headerObserver.observe(header);
  }

  /** Tipografías de la landing de InOut (Sora + Inter), solo en el MarketPlace. */
  private loadStoreFonts(): void {
    if (typeof document === 'undefined' || document.getElementById('market-fonts')) return;
    const link = document.createElement('link');
    link.id = 'market-fonts';
    link.rel = 'stylesheet';
    link.href = 'https://fonts.googleapis.com/css2?family=Sora:wght@600;700;800&family=Inter:wght@400;500;600;700&display=swap';
    document.head.appendChild(link);
  }

  /** "Ver todas": el catálogo filtrado a ofertas. */
  showAllOffers(): void {
    this.selectedCategory = 'promos';
    this.onCategoryChange();
    setTimeout(() => document.querySelector('.products-section')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 0);
  }

  private baseCategories(): Array<{value: string, label: string}> {
    const allCategories = [
      { value: 'all', label: 'Todas las categorías' },
      { value: '23', label: 'Alimentos y Restaurantes' },
      { value: '24', label: 'Moda y Belleza' },
      { value: '25', label: 'Ferretería y Electrónicos' },
      { value: '26', label: 'Hogar y Salud' },
      { value: '27', label: 'Deportes y Automotriz' },
      { value: '28', label: 'Servicios' }
    ];

    // Vitrina general: todos los sectores (incluye minoristas, manufactura y otros)
    if (this.tenantId === 'home') {
      return [allCategories[0], ...HOME_SECTORS];
    }
    // Si es sector general, mostrar todas las categorías
    if (this.businessSector === 'general') {
      return allCategories;
    }

    // Para sectores específicos, mostrar solo "Todas las categorías" y la categoría del sector
    const sectorCategory = this.getSectorCategory(this.businessSector);
    if (sectorCategory === 'all') {
      return [allCategories[0]]; // Solo "Todas las categorías"
    }

    const categoryMap: { [key: string]: string } = {
      '23': 'Alimentos y Restaurantes',
      '24': 'Moda y Belleza', 
      '25': 'Ferretería y Electrónicos',
      '26': 'Hogar y Salud',
      '27': 'Deportes y Automotriz',
      '28': 'Servicios'
    };

    return [
      allCategories[0], // "Todas las categorías"
      { value: sectorCategory, label: categoryMap[sectorCategory] || 'Otros' }
    ].filter(Boolean);
  }

  // ── Video del producto (detalle) ──

  /** Video reconocido del producto abierto (null si no tiene o el enlace no es válido). */
  modalVideo: ParsedVideo | null = null;
  /** El detalle muestra el video en lugar de las fotos. */
  modalShowVideo = false;
  /** Dirección del reproductor: se arma una vez (si cambiara en cada ciclo, el iframe se recargaría). */
  modalVideoSrc: SafeResourceUrl | null = null;
  private readonly sanitizer = inject(DomSanitizer);

  /** El producto tiene un video que la tienda puede mostrar (marca "▶ Video" de la tarjeta). */
  hasVideo(product: Product | null | undefined): boolean {
    return !!parseVideoUrl(product?.strVideoUrl);
  }

  showModalVideo(on: boolean): void {
    this.modalShowVideo = on && !!this.modalVideo;
    // Solo se confía en la dirección armada desde el id reconocido (product-video.ts), nunca en la URL pegada
    this.modalVideoSrc = this.modalShowVideo ? this.sanitizer.bypassSecurityTrustResourceUrl(this.modalVideo!.embedUrl) : null;
    if (this.modalShowVideo) this.stopModalCarousel();
    else this.startModalCarousel();
  }

  openProductDetails(product: Product): void {
    this.selectedProduct = product;
    this.modalVideo = parseVideoUrl(product?.strVideoUrl);
    this.modalShowVideo = false;
    this.modalVideoSrc = null;
    this.modalImageIndex = 0;
    this.startModalCarousel();
    this.loadProviderInfo(product);
    this.registrarVista(product);
  }

  closeProductDetails(): void {
    this.stopModalCarousel();
    this.modalShowVideo = false;
    this.modalVideoSrc = null;
    this.modalVideo = null;
    this.selectedProduct = null;
    this.providerInfo = null;
  }

  /** Fotos del ítem en el detalle: todas las que tiene (antes solo la primera). */
  get modalImages(): string[] {
    const p = this.selectedProduct;
    if (!p) return [];
    const urls = (p.images || []).map((i) => i?.strImageUrl).filter((u): u is string => !!u);
    const unique = [...new Set(urls)];
    return unique.length ? unique : p.image ? [p.image] : [];
  }

  /** Avanza solo cada 3,5 s; se pausa al pasar el mouse y no corre con "reducir movimiento". */
  startModalCarousel(): void {
    this.stopModalCarousel();
    const reduced = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (reduced || this.modalImages.length < 2) return;
    this.modalImageTimer = setInterval(() => this.goModalImage(this.modalImageIndex + 1, false), 3500);
  }

  trackByIndex = (i: number) => i;

  stopModalCarousel(): void {
    if (this.modalImageTimer) clearInterval(this.modalImageTimer);
    this.modalImageTimer = null;
  }

  /** Va a una foto (con vuelta al inicio); `manual` reinicia el avance automático. */
  goModalImage(index: number, manual = true): void {
    const n = this.modalImages.length;
    if (!n) return;
    this.modalImageIndex = ((index % n) + n) % n;
    if (manual) this.startModalCarousel();
  }

  onModalTouchStart(ev: TouchEvent): void {
    this.modalTouchX = ev.touches[0]?.clientX ?? null;
  }

  onModalTouchEnd(ev: TouchEvent): void {
    if (this.modalTouchX === null) return;
    const dx = (ev.changedTouches[0]?.clientX ?? this.modalTouchX) - this.modalTouchX;
    this.modalTouchX = null;
    if (Math.abs(dx) > 40) this.goModalImage(this.modalImageIndex + (dx < 0 ? 1 : -1));
  }

  /** Tienda del ítem abierto en el detalle (para sus opiniones). */
  get selectedProductTenant(): string | null {
    return this.selectedProduct ? this.tenantDe(this.selectedProduct) : null;
  }

  /** Tienda a la que pertenece un ítem (los combos no traen strTenantId: son de la tienda abierta). */
  private tenantDe(product: Product): string | null {
    const id = (product as any)?.strTenantId || (this.tenantId !== 'home' && this.tenantId !== 'current-tenant' ? this.tenantId : null);
    return id && /^[0-9a-fA-F-]{8,64}$/.test(id) ? id : null;
  }

  /**
   * Vistas y unidades vendidas reales de cada ítem (antes eran Math.random()).
   * Se piden por tienda: en la vitrina general hay productos de varias.
   */
  private async aplicarEstadisticas(items: Product[]): Promise<void> {
    const tenants = [...new Set(items.map((p) => this.tenantDe(p)).filter(Boolean))] as string[];
    const porTenant = await Promise.all(tenants.map((t) =>
      this.http.get<Record<string, { views: number; sold: number }>>(`${this.baseUrl}/marketplace-config/${t}/stats`).toPromise()
        .then((r) => r || {}).catch(() => ({} as Record<string, { views: number; sold: number }>))));
    const stats = new Map(tenants.map((t, i) => [t, porTenant[i]]));
    for (const p of items) {
      const s = stats.get(this.tenantDe(p) || '')?.[p.strId];
      p.views = s?.views || 0;
      p.sales = s?.sold || 0;
    }
  }

  /** Suma una vista al abrir el detalle, una sola vez por visitante y sesión. */
  private registrarVista(product: Product): void {
    const tenant = this.tenantDe(product);
    if (!tenant || !product?.strId || this.isAdminMode || typeof sessionStorage === 'undefined') return;
    const clave = `mk-visto-${tenant}-${product.strId}`;
    try {
      if (sessionStorage.getItem(clave)) return;
      sessionStorage.setItem(clave, '1');
    } catch { return; }
    this.http.post(`${this.baseUrl}/marketplace-config/${tenant}/items/${product.strId}/view`, {}).subscribe({
      next: () => { product.views = (product.views || 0) + 1; },
      error: () => {},
    });
  }

  /** Contrato del negocio de la tienda abierta (Authoriza): nombre y contacto del proveedor. */
  private storeContract: any = null;

  /** Etiqueta del sector del negocio ("restaurant" → "Alimentos y restaurantes"). */
  private sectorLabel(sector?: string | null): string {
    const etiquetas: Record<string, string> = {
      restaurant: 'Alimentos y restaurantes', fashion: 'Moda', beauty: 'Belleza', hardware: 'Ferretería',
      electronics: 'Electrónicos', automotive: 'Automotriz', health: 'Salud', sports: 'Deportes',
      home: 'Hogar', services: 'Servicios', retail: 'Tienda de barrio',
    };
    const valor = (sector || '').trim();
    if (!valor || valor.toLowerCase() === 'general') return '';
    // Clave en inglés ("restaurant") o el nombre que el negocio escribió ("Alimentos y bebidas")
    return etiquetas[valor.toLowerCase()] || (/^[a-z_]+$/.test(valor) ? '' : valor);
  }

  /**
   * Datos reales del negocio: razón social o nombre, correo y teléfono de
   * contacto (Authoriza) y el WhatsApp configurado en la tienda. Antes se
   * leían campos que no existen y siempre salían datos de ejemplo
   * ("Proveedor", contacto@proveedor.com, 3001234567).
   */
  private providerDesde(contract: any, whatsappTienda = ''): any {
    const bd = contract?.user?.basicData;
    const le = bd?.legalEntityData;
    const np = bd?.naturalPersonData;
    const nombre = le?.businessName || [np?.firstName, np?.firstSurname].filter(Boolean).join(' ') || '';
    const telefono = (le?.contactPhone || np?.phone || '').toString().trim();
    return {
      businessName: nombre,
      sector: this.sectorLabel(contract?.businessSector),
      email: (le?.contactEmail || '').trim(),
      phone: telefono,
      whatsapp: (whatsappTienda || telefono || '').toString().trim(),
    };
  }

  loadProviderInfo(product: Product): void {
    const tenantId = this.tenantDe(product);
    this.providerInfo = null;
    if (!tenantId) return;

    // La tienda abierta: ya se cargó su contrato y su WhatsApp
    if (tenantId === this.tenantId && this.storeContract) {
      this.providerInfo = this.conNombreDeTienda(this.providerDesde(this.storeContract, this.storeWhatsapp), tenantId);
      return;
    }
    this.http.get<any>(`${environment.auth.authorizaUrl}/contracts/tenant/${tenantId}`).toPromise()
      .then((contract) => {
        if (this.selectedProduct === product) this.providerInfo = this.conNombreDeTienda(this.providerDesde(contract), tenantId);
      })
      .catch(() => { this.providerInfo = null; });
  }

  /** El proveedor se muestra con el nombre de la tienda (NEGOCIO_NOMBRE), no con la razón social. */
  private conNombreDeTienda(info: any, tenantId: string): any {
    const nombre = tenantId === this.tenantId ? this.storeName : this.homeTenantNames[tenantId];
    return nombre ? { ...info, businessName: nombre } : info;
  }

  /** Enlace de WhatsApp con el producto en el mensaje. Número colombiano de 10 dígitos → +57. */
  whatsappProducto(numero: string | null | undefined, product: Product | null): string | null {
    const digitos = (numero || '').replace(/\D/g, '');
    if (digitos.length < 10) return null;
    const destino = digitos.length === 10 ? '57' + digitos : digitos;
    const texto = product ? `Hola, me interesa "${product.strName}" que vi en tu tienda de CycloNet Market.` : 'Hola, vi tu tienda en CycloNet Market.';
    return `https://wa.me/${destino}?text=${encodeURIComponent(texto)}`;
  }

  // ═══════ CART & CHECKOUT ═══════
  isResale(product: Product): boolean {
    return product.itemType === 'material' || product.itemType === 'material_t';
  }

  /** Stock disponible (para reventa, en presentaciones); null si no se conoce. */
  getAvailableStock(product: Product): number | null {
    if (product.ingQuantity === undefined || product.ingQuantity === null) return null;
    return Math.max(0, Number(product.ingQuantity) - Number(product.ingReservedStock || 0));
  }

  private warnStock(product: Product, available: number): void {
    Swal.fire({
      icon: 'warning',
      title: available > 0 ? 'Stock insuficiente' : 'Sin stock',
      text: available > 0
        ? `Solo hay ${available} unidad(es) disponibles de ${product.strName}.`
        : `${product.strName} no tiene stock disponible por ahora.`,
      confirmButtonText: 'Entendido'
    });
  }

  addToCart(product: Product): void {
    // En la vitrina general cada producto es de una tienda distinta: el pedido
    // se hace en la tienda del producto (su carrito, pagos y agenda).
    if (this.tenantId === 'home') {
      const tenant = (product as any).strTenantId;
      if (tenant) {
        const store = this.homeStoreSlugs[tenant] || tenant;
        this.rememberMarketRef(store);
        window.location.href = `/marketplace/${store}?ref=market`;
      }
      return;
    }
    // Varias presentaciones (8 oz, 12 oz…): el cliente escoge la suya
    if (product.variants && product.variants.length > 1) {
      const variant = product.variants.find((v) => this.variantAvailable(v)) || product.variants[0];
      const groups = this.activeChoiceGroups(variant);
      this.choicePicker = { product, variants: product.variants, variant, groups, selected: Object.fromEntries(groups.map((g) => [g.title, []])) };
      return;
    }
    // Producto para armar: primero el cliente escoge sus opciones
    const groups = this.activeChoiceGroups(product);
    if (groups.length) {
      this.choicePicker = { product, groups, selected: Object.fromEntries(groups.map((g) => [g.title, []])) };
      return;
    }
    this.addLine(product);
  }

  // ── Condiciones de compra por prenda ("Personaliza tu prenda") ──

  /** Configuración de la tienda (GET /marketplace-config/:id/order-custom). */
  orderCustom: OrderCustomSettings = orderCustomFrom(null);
  readonly customLimits = ORDER_CUSTOM_LIMITS;
  /** Ventana abierta: la prenda (con lo escogido antes, si era para armar) y lo que lleva escrito. */
  customPicker: { product: Product; choices?: LineChoice[]; draft: CustomDraft; error: string } | null = null;

  /** Productos y materiales piden condiciones si la tienda las tiene activas (no combos, kits ni bonos). */
  private asksCustom(product: Product): boolean {
    return this.orderCustom.enabled && ['product', 'material', 'material_t'].includes(product.itemType || 'product');
  }

  private openCustomPicker(product: Product, choices?: LineChoice[]): void {
    this.customPicker = {
      product, choices, error: '',
      draft: { size: '', measures: {}, fabric: '', fabricOther: '', color: '', colorOther: '', notes: '' },
    };
  }

  closeCustomPicker(): void {
    this.customPicker = null;
  }

  /** Arma lo indicado y agrega la prenda (valida lo mismo que el servidor). */
  confirmCustom(): void {
    const p = this.customPicker;
    if (!p) return;
    const s = this.orderCustom;
    const d = p.draft;
    const custom: LineCustom = {};
    if (s.sizes.length) {
      if (d.size) custom.size = d.size;
      else if (s.sizeRequired) { p.error = 'Elige tu talla.'; return; }
    }
    const measures: { label: string; cm: number }[] = [];
    for (const label of s.measurements) {
      const raw = String(d.measures[label] ?? '').replace(',', '.').trim();
      if (!raw) continue;
      const cm = Math.round(Number(raw) * 10) / 10;
      if (!Number.isFinite(cm) || cm < this.customLimits.measureMin || cm > this.customLimits.measureMax) {
        p.error = `La medida "${label}" debe estar entre ${this.customLimits.measureMin} y ${this.customLimits.measureMax} cm.`;
        return;
      }
      measures.push({ label, cm });
    }
    if (measures.length) custom.measurements = measures;
    const fabric = d.fabric === '__otra' ? d.fabricOther.trim() : d.fabric;
    if (fabric) custom.fabric = fabric.slice(0, this.customLimits.option);
    const color = d.color === '__otro' ? d.colorOther.trim() : d.color;
    if (color) custom.color = color.slice(0, this.customLimits.option);
    const notes = d.notes.trim();
    if (s.allowNotes && notes) custom.notes = notes.slice(0, this.customLimits.notes);
    this.customPicker = null;
    this.addLine(p.product, p.choices, Object.keys(custom).length ? custom : null);
  }

  /** Suma una unidad a la línea del producto con esas opciones (o crea la línea). */
  private addLine(product: Product, choices?: LineChoice[], custom?: LineCustom | null): void {
    // Primero lo que el cliente quiere de la prenda (talla, medidas, tela…): undefined = aún no se preguntó
    if (custom === undefined && this.asksCustom(product)) {
      this.openCustomPicker(product, choices);
      return;
    }
    const key = this.choicesKey(choices) + '#' + customKey(custom);
    const existing = this.cart.find((item) => item.product.strId === product.strId
      && this.choicesKey(item.choices) + '#' + customKey(item.custom) === key);
    const available = this.getAvailableStock(product);
    const wanted = this.cartQuantityOf(product.strId) + 1;
    // Los productos "bajo pedido" se fabrican: no se limitan por el stock
    if (available !== null && wanted > available && !this.isMadeToOrder(product)) {
      this.warnStock(product, available);
      return;
    }
    if (existing) {
      existing.quantity++;
    } else {
      const extra = this.choicesExtra(choices);
      this.cart.push({ product, quantity: 1, ...(choices?.length ? { choices } : {}), ...(extra > 0 ? { extra } : {}), ...(custom ? { custom } : {}) });
    }
    this.refreshSlotsIfScheduled();
    Swal.fire({ icon: 'success', title: 'Agregado', text: `${product.strName} añadido al carrito`, timer: 1200, showConfirmButton: false, position: 'top-end', toast: true });
  }

  /** Unidades del producto en el carrito (todas sus combinaciones). */
  private cartQuantityOf(productId: string): number {
    return this.cart.filter((i) => i.product.strId === productId).reduce((s, i) => s + i.quantity, 0);
  }

  private choicesKey(choices?: LineChoice[]): string {
    return (choices || []).map((c) => `${c.group}:${c.options.join(',')}`).join('|');
  }

  /** Grupos del producto cuya lista existe en la carta (máximo ≤ opciones de la lista). */
  activeChoiceGroups(product: Product): ActiveChoiceGroup[] {
    if ((product.itemType || 'product') !== 'product' || !product.jsonChoiceGroups?.length) return [];
    const out: ActiveChoiceGroup[] = [];
    for (const g of product.jsonChoiceGroups) {
      const block = this.menuExtras.blocks.find((b) => b.title.trim().toLowerCase() === String(g.block || '').trim().toLowerCase());
      if (!block || !block.items.length) continue;
      const max = Math.min(Number(g.max) || 1, block.items.length);
      out.push({ title: block.title, items: block.items.map((i) => i.name), prices: block.items.map((i) => i.price || 0), max, min: Math.min(Number(g.min) || 0, max) });
    }
    return out;
  }

  /** "Escoge 2", "Hasta 3 (opcional)", "De 1 a 2". */
  choiceRule(g: ActiveChoiceGroup): string {
    return g.min === g.max ? `Escoge ${g.max}` : g.min === 0 ? `Hasta ${g.max} (opcional)` : `Escoge de ${g.min} a ${g.max}`;
  }

  isChoiceSelected(group: string, option: string): boolean {
    return !!this.choicePicker?.selected[group]?.includes(option);
  }

  /** Lleno: ya escogió el máximo (las demás opciones quedan deshabilitadas). */
  isChoiceGroupFull(g: ActiveChoiceGroup): boolean {
    return (this.choicePicker?.selected[g.title]?.length || 0) >= g.max;
  }

  toggleChoice(g: ActiveChoiceGroup, option: string): void {
    const p = this.choicePicker;
    if (!p) return;
    const list = p.selected[g.title] || [];
    if (list.includes(option)) {
      p.selected[g.title] = list.filter((o) => o !== option);
    } else if (g.max === 1) {
      p.selected[g.title] = [option]; // una sola: cambia la escogida
    } else if (list.length < g.max) {
      p.selected[g.title] = [...list, option];
    }
  }

  /** Lo que suman las opciones escogidas a cada unidad. */
  private choicesExtra(choices?: LineChoice[]): number {
    return (choices || []).reduce((s, c) => s + (c.prices || []).reduce((a, p) => a + (p > 0 ? p : 0), 0), 0);
  }

  /** "+$3.000" de una opción del selector (vacío si no cuesta). */
  choiceOptionPrice(g: ActiveChoiceGroup, option: string): string {
    return extraPriceLabel(g.prices[g.items.indexOf(option)]);
  }

  /** Precio en vivo del producto armado (presentación + adiciones escogidas). */
  get choicePickerTotal(): number {
    const p = this.choicePicker;
    if (!p) return 0;
    const extra = p.groups.reduce((s, g) =>
      s + (p.selected[g.title] || []).reduce((a, o) => a + (g.prices[g.items.indexOf(o)] || 0), 0), 0);
    return Number((p.variant || p.product).fltPrice) + extra;
  }

  /** Precio base del selector: el de la presentación escogida. */
  get choicePickerBase(): number {
    const p = this.choicePicker;
    return p ? Number((p.variant || p.product).fltPrice) : 0;
  }

  /** Cambia la presentación del selector; conserva las opciones de listas que sigan. */
  selectVariant(variant: Product): void {
    const p = this.choicePicker;
    if (!p || !this.variantAvailable(variant)) return;
    const groups = this.activeChoiceGroups(variant);
    p.variant = variant;
    p.groups = groups;
    p.selected = Object.fromEntries(groups.map((g) => [g.title, (p.selected[g.title] || []).filter((o) => g.items.includes(o)).slice(0, g.max)]));
  }

  /** Se puede pedir: tiene stock o se fabrica bajo pedido. */
  variantAvailable(variant: Product): boolean {
    const available = this.getAvailableStock(variant);
    return available === null || available > 0 || this.isMadeToOrder(variant);
  }

  /** "Desde " en la tarjeta de una familia con precios distintos. */
  pricePrefix(product: Product): string {
    const v = product.variants;
    return v && v.length > 1 && Number(v[v.length - 1].fltPrice) > Number(v[0].fltPrice) ? 'Desde ' : '';
  }

  /**
   * Presentaciones de venta: las de una misma familia se muestran como una
   * sola tarjeta (con el nombre común y "Desde" el precio más bajo). Al
   * agregarla, el cliente escoge la presentación y esa va al carrito.
   */
  private groupPresentations(products: Product[]): Product[] {
    const families = new Map<string, Product[]>();
    for (const p of products) {
      if ((p.itemType || 'product') !== 'product' || !p.strVariantGroupId || !p.strVariantLabel) continue;
      const key = `${(p as any).strTenantId || ''}:${p.strVariantGroupId}`;
      families.set(key, [...(families.get(key) || []), p]);
    }
    const cardOf = new Map<Product, Product | null>();
    this.variantCardOf = {};
    families.forEach((members) => {
      if (members.length < 2) return;
      const variants = [...members].sort((a, b) => Number(a.fltPrice) - Number(b.fltPrice));
      const first = variants[0];
      const card: Product = {
        ...first,
        strName: familyName(members),
        variants,
        ingQuantity: members.reduce((s, m) => s + (Number(m.ingQuantity) || 0), 0),
        ingReservedStock: members.reduce((s, m) => s + (Number(m.ingReservedStock) || 0), 0),
        blnMadeToOrder: members.some((m) => !!m.blnMadeToOrder),
        listPrice: undefined,
        promoLabel: members.some((m) => m.promoLabel) ? 'Promo' : undefined,
      };
      members.forEach((m) => { cardOf.set(m, null); this.variantCardOf[m.strId] = card.strId; });
      cardOf.set(members[0], card);
    });
    // La tarjeta va donde estaba la primera presentación de la familia
    return products.flatMap((p) => (cardOf.has(p) ? (cardOf.get(p) ? [cardOf.get(p)!] : []) : [p]));
  }

  get choicePickerReady(): boolean {
    const p = this.choicePicker;
    return !!p && p.groups.every((g) => (p.selected[g.title]?.length || 0) >= g.min);
  }

  confirmChoices(): void {
    const p = this.choicePicker;
    if (!p || !this.choicePickerReady) return;
    // En el orden de la lista de la carta
    const choices: LineChoice[] = p.groups
      .map((g) => {
        const options = g.items.filter((o) => p.selected[g.title]?.includes(o));
        const prices = options.map((o) => g.prices[g.items.indexOf(o)] || 0);
        return { group: g.title, options, ...(prices.some((x) => x > 0) ? { prices } : {}) };
      })
      .filter((c) => c.options.length);
    this.choicePicker = null;
    this.addLine(p.variant || p.product, choices);
  }

  closeChoicePicker(): void {
    this.choicePicker = null;
  }

  /** ["Proteínas: Pollo, Cerdo"] para mostrar en el carrito. */
  choiceLines(item: CartLine): string[] {
    return [
      ...(item.choices || []).map((c) => `${c.group}: ${c.options
        .map((o, i) => (c.prices?.[i] ? `${o} (${extraPriceLabel(c.prices[i])})` : o))
        .join(', ')}`),
      // Condiciones de la prenda ("Talla: M", "Tela: Lino"…)
      ...customText(item.custom),
    ];
  }

  /** Precio de la unidad en el carrito: producto + adiciones escogidas. */
  lineUnitPrice(item: CartLine): number {
    return Number(item.product.fltPrice) + (item.extra || 0);
  }

  removeFromCart(item: CartLine): void {
    this.cart = this.cart.filter((i) => i !== item);
    this.refreshSlotsIfScheduled();
  }

  updateCartQuantity(item: CartLine, qty: number): void {
    if (!this.cart.includes(item) || item.giftCard) return; // un bono por línea
    const available = this.getAvailableStock(item.product);
    const others = this.cartQuantityOf(item.product.strId) - item.quantity;
    if (available !== null && others + qty > available && !this.isMadeToOrder(item.product)) {
      this.warnStock(item.product, available);
      item.quantity = Math.max(1, available - others);
      return;
    }
    item.quantity = Math.max(1, qty);
    this.refreshSlotsIfScheduled();
  }

  /** Tiene precio con promoción (o es un combo con ahorro). */
  hasPromo(product: Product): boolean {
    return !!product.listPrice && product.listPrice > product.fltPrice + 0.5;
  }

  /** Etiqueta de disponibilidad: "Bajo pedido" (se fabrica) o "Agotado". */
  stockTag(product: Product): { text: string; cls: string } | null {
    const available = this.getAvailableStock(product);
    // Bajo pedido: siempre se anuncia. Si hay unidades ya hechas se dice cuántas;
    // lo que pase de ahí toma el tiempo de preparación.
    if (this.isMadeToOrder(product)) {
      const m = product.intProductionLeadMinutes ?? (Number(product.intProductionLeadHours) || 0) * 60;
      const time = !m ? '' : m < 60 ? `~${m} min` : m < 1440 ? `~${String(Math.round(m / 6) / 10).replace('.', ',')} h` : `~${Math.ceil(m / 1440)} día(s)`;
      const ready = Math.floor(available ?? 0);
      if (ready > 0) {
        return { text: `🛠 Bajo pedido · ${ready} disponible${ready > 1 ? 's' : ''} ya${time ? `, más en ${time}` : ''}`, cls: 'tag-made' };
      }
      return { text: `🛠 Bajo pedido${time ? ` · listo en ${time}` : ''}`, cls: 'tag-made' };
    }
    if (available === null || available > 0) return null;
    return { text: 'Agotado', cls: 'tag-out' };
  }

  /** Si se está programando, las franjas dependen del carrito: se recalculan. */
  private refreshSlotsIfScheduled(): void {
    if (this.deliveryMode === 'SCHEDULED' && this.scheduleDate) this.selectScheduleDate(this.scheduleDate, true);
  }

  isMadeToOrder(product: Product): boolean {
    const type = product.itemType || 'product';
    // Productos, combos, kits y materiales compuestos de reventa
    return (type === 'product' || type === 'combo' || type === 'kit' || type === 'material_t') && !!product.blnMadeToOrder;
  }

  /** Unidades del carrito que habría que fabricar (superan el stock disponible). */
  get cartHasMadeToOrder(): boolean {
    return this.cart.some((i) => {
      if (!this.isMadeToOrder(i.product)) return false;
      const available = this.getAvailableStock(i.product);
      return available !== null && i.quantity > available;
    });
  }

  /** La tienda cobra el domicilio según la zona. */
  get hasDeliveryZones(): boolean {
    return !!this.deliveryOptions?.deliveryEnabled && !!this.deliveryOptions?.zones?.length;
  }

  /** Valor del domicilio a la zona elegida (null si aún no elige). */
  private zoneFee(zone: string): number | null {
    const o = this.deliveryOptions;
    if (!o || !zone) return null;
    if (zone === OTHER_ZONE) return o.otherZones ? Number(o.deliveryFee) || 0 : null;
    const z = o.zones.find((x) => x.name === zone);
    return z ? Number(z.fee) || 0 : null;
  }

  /** "+ $5.000" / "Sin costo" para la lista de zonas. */
  zoneFeeLabel(fee: number): string {
    return fee > 0 ? '+ ' + this.formatCurrency(fee) : 'Sin costo';
  }

  /** En el botón "A domicilio": el valor, o "desde $1.000" si depende de la zona. */
  get deliveryFeeHint(): string {
    const o = this.deliveryOptions;
    if (!o) return '';
    if (this.hasDeliveryZones) {
      const chosen = this.zoneFee(this.deliveryZone);
      if (chosen !== null) return this.zoneFeeLabel(chosen);
      const fees = [...o.zones.map((z) => Number(z.fee) || 0), ...(o.otherZones ? [Number(o.deliveryFee) || 0] : [])];
      const min = Math.min(...fees);
      return min > 0 ? 'Desde ' + this.formatCurrency(min) : 'Según la zona';
    }
    return o.deliveryFee > 0 ? '+ ' + this.formatCurrency(o.deliveryFee) : 'Sin costo';
  }

  /** Valor del domicilio que se suma al pedido (0 si recoge en la tienda). */
  get deliveryFeeApplied(): number {
    if (this.cartIsGiftOnly) return 0; // un bono no se entrega a domicilio
    if (this.fulfillment !== 'DELIVERY') return 0;
    if (this.hasDeliveryZones) return this.zoneFee(this.deliveryZone) ?? 0;
    return Number(this.deliveryOptions?.deliveryFee) || 0;
  }

  // ─── Bonos de regalo ───

  get cartHasGiftCards(): boolean {
    return this.cart.some((i) => !!i.giftCard);
  }

  /** Solo bonos: no hay nada que entregar (ni domicilio ni dirección). */
  get cartIsGiftOnly(): boolean {
    return this.cart.length > 0 && this.cart.every((i) => !!i.giftCard);
  }

  /** La tienda vende bonos (botón en la tienda pública). */
  get canBuyGiftCards(): boolean {
    return !!this.giftCardOptions?.enabled && this.tenantId !== 'home' && !this.isAdminMode;
  }

  openGiftBuy(): void {
    this.sessionMenuOpen = false;
    this.showGiftBuy = true;
  }

  addGiftCardToCart(draft: GiftCardDraft): void {
    this.showGiftBuy = false;
    this.cart.push({
      product: { strId: GIFT_CARD_PRODUCT_ID, strName: '🎁 BONO DE REGALO', strDescription: '', fltPrice: draft.amount, strLocation: '', intCategoryId: 0, strStatus: 'active', itemType: GIFT_CARD_ITEM_TYPE },
      quantity: 1,
      giftCard: draft,
    });
    Swal.fire({ icon: 'success', title: 'Bono agregado', text: `Bono de ${this.formatCurrency(draft.amount)} para ${draft.recipientName}`, timer: 1500, showConfirmButton: false, position: 'top-end', toast: true });
  }

  /** Bonos que puede usar el cliente con sesión (activos y con saldo). */
  get usableGiftCards(): GiftCardView[] {
    return this.myGiftCards.filter((c) => c.status === 'ACTIVO' && c.balance > 0);
  }

  /** Lo que pagan los bonos escogidos (no se pueden pagar bonos con bonos). */
  get giftCardApplied(): number {
    if (!this.clientLoggedIn || this.cartHasGiftCards) return 0;
    const chosen = this.usableGiftCards.filter((c) => this.selectedGiftCardIds.has(c.id));
    return allocateGiftCards(this.orderTotal, chosen).reduce((s, a) => s + a.amount, 0);
  }

  /** Lo que queda por pagar con la forma de pago elegida. */
  get amountDue(): number {
    return Math.max(0, Math.round((this.orderTotal - this.giftCardApplied) * 100) / 100);
  }

  toggleGiftCard(card: GiftCardView): void {
    if (this.selectedGiftCardIds.has(card.id)) this.selectedGiftCardIds.delete(card.id);
    else this.selectedGiftCardIds.add(card.id);
    this.selectedGiftCardIds = new Set(this.selectedGiftCardIds);
  }

  /** Bonos de la cuenta del cliente (fetch con su token, como el checkout). */
  loadMyGiftCards(): void {
    if (!this.clientToken) return;
    this.giftCardsLoading = true;
    fetch(`${this.baseUrl}/gift-cards/marketplace/mine`, { headers: { Authorization: `Bearer ${this.clientToken}` } })
      .then((r) => (r.ok ? r.json() : []))
      .then((rows: GiftCardView[]) => {
        this.myGiftCards = Array.isArray(rows) ? rows : [];
        // Los que ya no se pueden usar salen de la selección
        const usable = new Set(this.usableGiftCards.map((c) => c.id));
        this.selectedGiftCardIds = new Set([...this.selectedGiftCardIds].filter((id) => usable.has(id)));
      })
      .catch(() => (this.myGiftCards = []))
      .finally(() => (this.giftCardsLoading = false));
  }

  /** El cliente escribe el código que le compartieron: queda en su cuenta y se aplica. */
  claimGiftCard(): void {
    const code = this.giftClaimCode.trim();
    if (!code || !this.clientToken || this.giftClaiming) return;
    this.giftClaiming = true;
    fetch(`${this.baseUrl}/gift-cards/marketplace/claim`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${this.clientToken}` },
      body: JSON.stringify({ code }),
    })
      .then(async (r) => {
        const data = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(data?.message || 'No se pudo agregar el bono.');
        return data as GiftCardView;
      })
      .then((card) => {
        this.giftClaimCode = '';
        this.myGiftCards = [card, ...this.myGiftCards.filter((c) => c.id !== card.id)];
        if (card.status === 'ACTIVO' && card.balance > 0) this.selectedGiftCardIds = new Set([...this.selectedGiftCardIds, card.id]);
        Swal.fire({ icon: 'success', title: 'Bono agregado a tu cuenta', text: `Saldo: ${this.formatCurrency(card.balance)}`, timer: 1800, showConfirmButton: false, toast: true, position: 'top-end' });
      })
      .catch((err) => Swal.fire({ icon: 'warning', title: 'Bono', text: err?.message || 'No se pudo agregar el bono.' }))
      .finally(() => (this.giftClaiming = false));
  }

  /** Total a pagar: productos + domicilio. El servidor lo recalcula igual. */
  get orderTotal(): number {
    return this.getCartTotal() + this.deliveryFeeApplied;
  }

  /** Comer en el local con pedido anticipado (reserva de mesa). */
  get canDineIn(): boolean {
    return !!this.diningInfo && this.diningInfo.preorderMode !== 'none';
  }

  /** La tienda ofrece más de una modalidad: el cliente elige. */
  get canChooseFulfillment(): boolean {
    const n = [this.deliveryOptions?.deliveryEnabled, this.deliveryOptions?.pickupEnabled, this.canDineIn].filter(Boolean).length;
    return n > 1;
  }

  /** Formas de pago que ofrece la tienda para este carrito y este comprador. */
  get planChoices(): PlanChoice[] {
    const o = this.paymentOptions;
    if (!o) return [];
    // Las formas de pago aplican sobre lo que queda después de los bonos
    const total = this.amountDue;
    const pct = (p: number) => Math.round((total * p) / 100);
    const choices: PlanChoice[] = [];

    if (o.contraEntrega?.enabled) {
      const overMax = o.contraEntrega.maxOrderTotal && total > o.contraEntrega.maxOrderTotal;
      const needsDeposit = this.cartHasMadeToOrder && o.madeToOrderRequiresDeposit;
      choices.push({
        plan: 'CONTRA_ENTREGA', label: this.planLabels['CONTRA_ENTREGA'],
        detail: 'Pagas cuando recibas tu pedido.',
        disabled: !!overMax || !!needsDeposit,
        note: needsDeposit ? 'Los productos por fabricar requieren un anticipo.'
          : overMax ? `No disponible: tu pedido (${this.formatCurrency(total)}) supera el tope de ${this.formatCurrency(o.contraEntrega.maxOrderTotal)} para contra entrega.` : undefined,
      });
    }
    if (o.contado?.enabled) {
      choices.push({
        plan: 'CONTADO', label: this.planLabels['CONTADO'],
        detail: `Pagas ${this.formatCurrency(total)} ahora (transferencia, Nequi…) y subes el comprobante.`,
        disabled: false,
      });
    }
    if (o.mitadMitad?.enabled) {
      const dep = pct(o.mitadMitad.depositPercent);
      choices.push({
        plan: 'MITAD_MITAD', label: planLabel('MITAD_MITAD', { depositPercent: o.mitadMitad.depositPercent }),
        detail: `Pagas ${this.formatCurrency(dep)} ahora y ${this.formatCurrency(total - dep)} al recibir.`,
        disabled: false,
      });
    }
    if (o.planSepare?.enabled) {
      const underMin = o.planSepare.minOrderTotal && total < o.planSepare.minOrderTotal;
      const deadline = new Date(Date.now() + o.planSepare.maxDays * 86400000)
        .toLocaleDateString('es-CO', { day: 'numeric', month: 'long' });
      choices.push({
        plan: 'PLAN_SEPARE', label: this.planLabels['PLAN_SEPARE'],
        detail: `Separas con ${this.formatCurrency(pct(o.planSepare.minInitialPercent))} y completas el pago antes del ${deadline}. Te lo entregamos pagado.`,
        disabled: !this.clientLoggedIn || !!underMin,
        note: !this.clientLoggedIn ? 'Inicia sesión o crea tu cuenta para usarlo.'
          : underMin ? `No disponible: tu pedido (${this.formatCurrency(total)}) no alcanza el mínimo de ${this.formatCurrency(o.planSepare.minOrderTotal)}.` : undefined,
      });
    }
    if (o.credito?.enabled && this.clientLoggedIn && this.clientCredit?.eligibility?.approvedLimit > 0) {
      const e = this.clientCredit.eligibility;
      choices.push({
        plan: 'CREDITO', label: this.planLabels['CREDITO'],
        detail: `Disponible ${this.formatCurrency(e.available)} · pagas a ${e.termDays} días.`,
        disabled: !this.canPayWithCredit,
      });
    }
    return choices;
  }

  // planChoices / scheduleDates son getters que devuelven objetos nuevos en cada
  // detección de cambios: sin trackBy el *ngFor recreaba los elementos y un clic
  // podía perderse (el radio del 50/50 "no se dejaba" seleccionar).
  trackByPlan = (_: number, c: PlanChoice) => c.plan;
  trackByValue = (_: number, d: { value: string }) => d.value;
  trackByStart = (_: number, s: { start: string }) => s.start;

  /** Forma de pago que se enviará: la elegida si sigue disponible, si no la primera disponible. */
  get effectivePlan(): string | null {
    const choices = this.planChoices.filter((c) => !c.disabled);
    return choices.find((c) => c.plan === this.paymentPlan)?.plan || choices[0]?.plan || null;
  }

  /** Días que se pueden programar (hora de Colombia), con su horario activo. */
  get scheduleDates(): { value: string; label: string }[] {
    const s = this.schedulingOptions;
    if (!s) return [];
    const dates: { value: string; label: string }[] = [];
    for (let i = 0; i <= s.maxDaysAhead; i++) {
      const d = new Date(Date.now() + i * 86400000);
      const value = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Bogota' }).format(d);
      const weekday = new Date(`${value}T12:00:00Z`).getUTCDay();
      if (!s.hours?.find((h: any) => h.day === weekday)?.active) continue;
      const label = i === 0 ? 'Hoy' : i === 1 ? 'Mañana'
        : new Date(`${value}T12:00:00`).toLocaleDateString('es-CO', { weekday: 'short', day: 'numeric', month: 'short' });
      dates.push({ value, label });
    }
    return dates;
  }

  setDeliveryMode(mode: 'ASAP' | 'SCHEDULED'): void {
    if (mode === 'ASAP' && this.closedNow && !this.cartIsGiftOnly) return;
    this.deliveryMode = mode;
    if (mode === 'SCHEDULED' && !this.scheduleDate && this.scheduleDates.length) {
      // Cerrada por el resto del día: se propone el próximo día de atención
      const dates = this.scheduleDates;
      const closedToday = this.closedNow && !nextOpeningLabel(this.storeSchedule!, new Date())?.startsWith('hoy');
      this.selectScheduleDate((closedToday ? dates.find((d) => d.label !== 'Hoy') : null)?.value || dates[0].value);
    }
  }

  /** Franjas del día para lo que hay en el carrito (considera la cola y la fabricación). */
  selectScheduleDate(date: string, keepSelection = false): void {
    const previous = keepSelection ? this.scheduledStart : null;
    this.scheduleDate = date;
    this.scheduledStart = null;
    this.scheduleSlots = [];
    this.slotsLoading = true;
    this.http.post<any>(`${this.baseUrl}/orders/marketplace/slots`, {
      tenantId: this.tenantId,
      date,
      items: this.orderItemsPayload(),
    }).subscribe({
      next: (res) => {
        this.scheduleSlots = res?.slots || [];
        this.slotsLoading = false;
        if (previous) {
          // El carrito cambió: se conserva la franja si todavía alcanza
          if (this.scheduleSlots.some((s) => s.start === previous && s.available)) this.scheduledStart = previous;
          else Swal.fire({ icon: 'info', title: 'Elige otra franja', text: 'Con los cambios en tu carrito, la franja elegida ya no está disponible.', timer: 2600, showConfirmButton: false, toast: true, position: 'top-end' });
        }
      },
      error: () => { this.slotsLoading = false; },
    });
  }

  slotLabel(slot: { start: string; end: string }): string {
    const f = (iso: string) => new Date(iso).toLocaleTimeString('es-CO', { hour: 'numeric', minute: '2-digit' });
    return `${f(slot.start)} – ${f(slot.end)}`;
  }

  slotReason(reason?: string): string {
    const m: Record<string, string> = { PASADA: 'Ya pasó', ANTICIPACION: 'Muy pronto', PREPARACION: 'No alcanza a estar listo', LLENA: 'Llena' };
    return reason ? m[reason] || '' : '';
  }

  get hasAvailableSlots(): boolean {
    return this.scheduleSlots.some((s) => s.available);
  }

  private orderItemsPayload() {
    return this.cart.map(item => ({
      productId: item.product.strId,
      itemType: item.product.itemType || 'product',
      productName: item.product.strName,
      quantity: Number(item.quantity),
      unitPrice: this.lineUnitPrice(item),
      subtotal: this.lineUnitPrice(item) * Number(item.quantity),
      // Solo lo escogido: el precio de las adiciones lo pone el servidor desde la carta
      ...(item.choices?.length ? { choices: item.choices.map(({ group, options }) => ({ group, options })) } : {}),
      ...(item.giftCard ? { giftCard: item.giftCard } : {}),
      // Condiciones de la prenda: las vuelve a validar el servidor con la configuración de la tienda
      ...(item.custom ? { custom: item.custom } : {}),
    }));
  }

  openMyOrders(): void {
    this.sessionMenuOpen = false;
    this.showMyOrders = true;
  }

  /** Enlace de seguimiento del pedido recién creado. */
  get trackingUrl(): string | null {
    const token = this.orderSuccess?.order?.trackingToken;
    if (!token) return null;
    return `${window.location.origin}/marketplace/${this.marketplaceSlug || this.tenantId}/pedido/${token}`;
  }

  get successNeedsPayment(): boolean {
    const o = this.orderSuccess?.order;
    return !!o?.trackingToken && ['CONTADO', 'MITAD_MITAD', 'PLAN_SEPARE'].includes(o.paymentPlan);
  }

  successSchedule(): string | null {
    const o = this.orderSuccess?.order;
    return o?.scheduledStart ? formatScheduleRange(o.scheduledStart, o.scheduledEnd) : null;
  }

  copyTrackingUrl(): void {
    if (!this.trackingUrl) return;
    navigator.clipboard?.writeText(this.trackingUrl).then(() => {
      Swal.fire({ icon: 'success', title: 'Enlace copiado', timer: 1200, showConfirmButton: false, toast: true, position: 'top-end' });
    }).catch(() => {});
  }

  /**
   * Aplica al catálogo la mejor promoción en curso de cada ítem (para
   * mostrarla). Mismo criterio que el servidor; el tope del período lo aplica
   * el servidor y se concilia al enviar el pedido (reconcilePrices).
   */
  private applyLivePromotions(promotions: any[]): void {
    if (!promotions.length) return;
    for (const product of this.products) {
      const type = product.itemType || 'product';
      // Sobre el precio del ítem (en un combo, su precio de combo)
      const base = product.fltPrice;
      let best: { discount: number; promo: any } | null = null;
      for (const promo of promotions) {
        const matches = promo.scope === 'ALL' || (promo.targets || []).some((t: any) =>
          t.type === 'category'
            ? type !== 'combo' && type !== 'kit' && product.intCategoryId !== null && product.intCategoryId !== undefined && String(product.intCategoryId) === String(t.id)
            : t.type === type && t.id === product.strId);
        if (!matches) continue;
        const raw = promo.discountType === 'PERCENT' ? base * (Math.min(100, Number(promo.value)) / 100) : Number(promo.value);
        const discount = Math.round(Math.min(raw, base) * 100) / 100;
        if (discount > 0 && (!best || discount > best.discount)) best = { discount, promo };
      }
      if (!best) continue;
      // El combo conserva su precio normal (suma de componentes) como referencia
      product.listPrice = product.listPrice && product.listPrice > base ? product.listPrice : base;
      product.fltPrice = Math.round((base - best.discount) * 100) / 100;
      product.promoLabel = best.promo.label;
      product.promoName = best.promo.strName;
    }
  }

  /**
   * Antes de enviar el pedido se pide el precio al servidor (el mismo cálculo
   * con el que se crea el pedido). Si algo cambió (terminó una promoción, tope
   * del período), se actualiza el carrito y se avisa: devuelve false.
   */
  private async reconcilePrices(): Promise<boolean> {
    try {
      const quote: any = await this.http.post(`${this.baseUrl}/promotions/marketplace/quote`, {
        tenantId: this.tenantId,
        items: this.cart.map((i) => ({ productId: i.product.strId, itemType: i.product.itemType || 'product', quantity: Number(i.quantity) })),
      }).toPromise();
      const before = this.getCartTotal();
      (quote?.items || []).forEach((line: any, idx: number) => {
        const item = this.cart[idx];
        if (!item || item.product.strId !== line.productId) return;
        if (Math.abs(Number(line.unitPrice) - Number(item.product.fltPrice)) >= 0.5) {
          item.product.fltPrice = Number(line.unitPrice);
          if (!line.promotion) item.product.promoLabel = undefined;
        }
      });
      if (Math.abs(this.getCartTotal() - before) >= 0.5) {
        await Swal.fire({
          icon: 'info',
          title: 'Actualizamos los precios',
          text: `Algunos precios cambiaron (por ejemplo, terminó una promoción). El total ahora es ${this.formatCurrency(this.getCartTotal())}. Revisa tu pedido y vuelve a confirmarlo.`,
          confirmButtonText: 'Revisar',
        });
        return false;
      }
    } catch {
      // Si la cotización falla, el servidor igual fija el precio al crear el pedido
    }
    return true;
  }

  getCartTotal(): number {
    return this.cart.reduce((sum, item) => sum + (this.lineUnitPrice(item) * item.quantity), 0);
  }

  getCartCount(): number {
    return this.cart.reduce((sum, item) => sum + item.quantity, 0);
  }

  openCheckout(): void {
    if (this.cart.length === 0) return;
    // Tienda cerrada que programa pedidos: se abre directo en "Programar"
    if (this.closedNow && this.schedulingOptions && !this.cartIsGiftOnly) this.setDeliveryMode('SCHEDULED');
    this.showCheckout = true;
    this.orderSuccess = null;
  }

  /** El horario de la semana se cierra al tocar fuera de él. */
  @HostListener('document:click', ['$event'])
  closeWeekHours(event: Event): void {
    if (this.showWeekHours && !(event.target as HTMLElement)?.closest?.('.mk-hours')) this.showWeekHours = false;
  }

  closeCheckout(): void {
    this.showCheckout = false;
  }

  // ═══════ SESIÓN OPCIONAL DE CLIENTE (rol clienteInout) ═══════

  /** Restaura la sesión de cliente si hay un token guardado válido para ESTE tenant. */
  private checkExistingClientSession(): void {
    if (typeof window === 'undefined') return;
    const token = sessionStorage.getItem(this.clientTokenKey);
    if (!token) return;

    const payload = decodeJwtPayload(token);
    const isValid = payload?.rol === 'clienteInout'
      && payload?.tenantId === this.tenantId
      && (!payload?.exp || payload.exp * 1000 > Date.now());

    if (isValid) {
      this.clientToken = token;
      this.clientEmail = payload.email || '';
      this.clientLoggedIn = true;
      this.checkoutData.customerEmail = this.clientEmail;
      let profile: any = null;
      try {
        profile = JSON.parse(sessionStorage.getItem(this.clientProfileKey) || 'null');
      } catch { /* perfil corrupto: se vuelve a pedir */ }
      if (profile) this.prefillFromProfile(profile);
      else this.fetchClientProfile();
      this.prefillFromLastOrder();
      this.loadClientCredit();
      this.loadMyGiftCards();
    } else {
      sessionStorage.removeItem(this.clientTokenKey);
      sessionStorage.removeItem(this.clientProfileKey);
    }
  }

  /** Precarga nombre/teléfono con los datos de la cuenta (Authoriza). Solo
   * llena campos vacíos: no pisa lo que el cliente ya escribió. */
  private prefillFromProfile(profile: any): void {
    if (!profile) return;
    this.clientProfile = profile;
    const fullName = [profile.firstName, profile.secondName, profile.firstSurname, profile.secondSurname]
      .filter(Boolean).join(' ').trim();
    if (!this.checkoutData.customerName.trim() && fullName) this.checkoutData.customerName = fullName;
    if (!this.checkoutData.customerPhone.trim() && profile.phone) this.checkoutData.customerPhone = profile.phone;
  }

  // ═══════ CRÉDITO DEL CLIENTE EN LA TIENDA ═══════

  /** Crédito del cliente con sesión: cupo, disponible, plazo y estado del trámite. */
  private loadClientCredit(): void {
    if (!this.clientToken) return;
    fetch(`${this.baseUrl}/credit/marketplace/me`, { headers: { Authorization: `Bearer ${this.clientToken}` } })
      .then((res) => (res.ok ? res.json() : null))
      .then((c) => {
        this.clientCredit = c;
        if (!this.canPayWithCredit) this.paymentPreference = 'CONTADO';
      })
      .catch(() => { this.clientCredit = null; });
  }

  /** Crédito aprobado, sin mora, y el total cabe en el cupo disponible. */
  get canPayWithCredit(): boolean {
    const e = this.clientCredit?.eligibility;
    return !!e?.eligible && this.amountDue <= (e.available || 0) + 0.005;
  }

  /** Texto de estado del crédito para el checkout (o null si no aplica). */
  get creditStatusText(): string | null {
    const c = this.clientCredit;
    if (!c) return null;
    const e = c.eligibility;
    if (c.suspended) return 'Tu crédito en esta tienda está suspendido.';
    if (e?.approvedLimit > 0 && !e.eligible) return e.reason;
    if (e?.eligible && this.amountDue > e.available) return `Tu pedido supera tu cupo disponible (${this.formatCurrency(e.available)}).`;
    if (['SOLICITADA', 'VALIDADA', 'CUPO_ASIGNADO'].includes(c.requestStatus)) return 'Tu solicitud de crédito está en trámite. Te avisaremos cuando sea aprobada.';
    if (c.requestStatus === 'RECHAZADA' && !(e?.approvedLimit > 0)) return `Tu solicitud de crédito no fue aprobada${c.rejectionReason ? ': ' + c.rejectionReason : ''}.`;
    return null;
  }

  /** Tiene crédito en la tienda (cupo aprobado o saldo por pagar): ve su estado de cuenta. */
  get hasCreditStatement(): boolean {
    const e = this.clientCredit?.eligibility;
    return !!e && (e.approvedLimit > 0 || e.outstanding > 0);
  }

  openCreditStatement(): void {
    this.sessionMenuOpen = false;
    this.showCreditStatement = true;
  }

  /** ¿Puede enviar una nueva solicitud (no tiene una en trámite)? */
  get canRequestCredit(): boolean {
    const c = this.clientCredit;
    return !!c && !['SOLICITADA', 'VALIDADA', 'CUPO_ASIGNADO'].includes(c.requestStatus);
  }

  async requestCredit(): Promise<void> {
    if (!this.clientToken) return;
    const approved = this.clientCredit?.eligibility?.approvedLimit > 0;
    const res = await Swal.fire({
      title: approved ? 'Solicitar aumento de cupo' : 'Solicitar crédito',
      html: `
        <div class="pf-form">
          <p class="pf-note">${this.businessName ? `<strong>${this.escapeHtml(this.businessName)}</strong> revisará` : 'El negocio revisará'} tu solicitud y te informará la decisión. Si es aprobada podrás pagar tus pedidos a crédito, dentro de tu cupo y plazo.</p>
          <label>Cupo que solicitas *<input id="mc-amount" type="number" min="1" step="1000" class="swal2-input" placeholder="Ej.: 500000"></label>
          <label>Plazo para pagar *
            <select id="mc-term" class="swal2-select">
              ${[8, 15, 30, 45, 60].map((d) => `<option value="${d}" ${d === 30 ? 'selected' : ''}>${d} días</option>`).join('')}
            </select></label>
          <label>Comentarios<textarea id="mc-notes" class="swal2-textarea" maxlength="1000" placeholder="Ej.: compro semanalmente para mi tienda"></textarea></label>
        </div>`,
      showCancelButton: true,
      confirmButtonText: 'Enviar solicitud',
      cancelButtonText: 'Cancelar',
      confirmButtonColor: '#e65c00',
      preConfirm: () => {
        const amount = Number((document.getElementById('mc-amount') as HTMLInputElement).value);
        if (!(amount > 0)) { Swal.showValidationMessage('Indica el cupo que solicitas.'); return false; }
        return {
          requestedAmount: amount,
          requestedTermDays: Number((document.getElementById('mc-term') as HTMLSelectElement).value),
          notes: (document.getElementById('mc-notes') as HTMLTextAreaElement).value.trim() || undefined,
          customerName: this.clientDisplayName || this.clientEmail,
        };
      },
    });
    if (!res.isConfirmed || !res.value) return;
    try {
      const r = await fetch(`${this.baseUrl}/credit/marketplace/request`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${this.clientToken}` },
        body: JSON.stringify(res.value),
      });
      const data = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(data?.message || 'No se pudo enviar la solicitud.');
      Swal.fire({ icon: 'success', title: 'Solicitud enviada', text: 'Te avisaremos cuando el negocio la revise.', timer: 2200, showConfirmButton: false });
      this.loadClientCredit();
    } catch (err: any) {
      Swal.fire('Error', err?.message || 'No se pudo enviar la solicitud.', 'error');
    }
  }

  private escapeHtml(v: string): string {
    return String(v ?? '').replace(/[&<>"']/g, (c) => (
      { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' } as Record<string, string>
    )[c]);
  }

  /** Perfil de la cuenta desde Authoriza (sesiones abiertas antes de guardar el perfil). */
  private fetchClientProfile(): void {
    if (!this.clientToken) return;
    fetch(`${this.authorizaUrl}/auth/marketplace/client/me`, {
      headers: { Authorization: `Bearer ${this.clientToken}` },
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((profile: any) => {
        if (!profile) return;
        sessionStorage.setItem(this.clientProfileKey, JSON.stringify(profile));
        this.prefillFromProfile(profile);
      })
      .catch(() => { /* sin perfil: se usan los datos del último pedido */ });
  }

  /** Dirección (y nombre/teléfono más recientes) de su último pedido en esta tienda. */
  private prefillFromLastOrder(): void {
    if (!this.clientToken) return;
    fetch(`${this.baseUrl}/orders/marketplace/me/last-contact`, {
      headers: { Authorization: `Bearer ${this.clientToken}` },
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((last: any) => {
        if (!last) return;
        if (last.customerAddress && !this.checkoutData.customerAddress.trim()) this.checkoutData.customerAddress = last.customerAddress;
        if (last.customerPhone && !this.checkoutData.customerPhone.trim()) this.checkoutData.customerPhone = last.customerPhone;
        if (last.customerName && !this.checkoutData.customerName.trim()) this.checkoutData.customerName = last.customerName;
      })
      .catch(() => { /* sin historial: se deja el formulario como está */ });
  }

  setAccountMode(mode: 'guest' | 'login' | 'register'): void {
    this.accountMode = mode;
    this.authStep = 'form';
    this.authError = '';
    this.authInfo = '';
  }

  openLegal(key: LegalDocKey): void {
    this.legalDoc = buildLegalDocument(key, { businessName: this.businessName });
  }

  closeLegal(): void {
    this.legalDoc = null;
  }

  /** POST a los endpoints públicos de clientes del MarketPlace en Authoriza.
   * fetch() directo, NO HttpClient: el interceptor global reemplazaría el
   * header Authorization por el token de staff si hay una sesión de
   * administrador abierta en el mismo navegador. */
  private async authPost(path: string, body: any): Promise<any> {
    const res = await fetch(`${this.authorizaUrl}/auth/marketplace/client/${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ tenantId: this.tenantId, ...body }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const err: any = new Error(data?.message || 'No se pudo completar la solicitud.');
      err.code = data?.code;
      throw err;
    }
    return data;
  }

  private consentPayload() {
    return {
      acceptTerms: true,
      acceptHabeasData: true,
      termsVersion: LEGAL_VERSIONS.terms,
      habeasDataVersion: LEGAL_VERSIONS.habeasData,
    };
  }

  /** Respuesta de login/registro/verificación: pide código o abre la sesión. */
  private handleAuthResult(result: any, email: string): void {
    if (result?.verificationRequired) {
      this.verifyEmail = email;
      this.verifyCode = '';
      this.verifyConsentRequired = !!result.consentRequired;
      if (this.verifyConsentRequired) this.accountConsents = { terms: false, habeasData: false };
      this.authStep = 'verify';
      this.authInfo = result.message || 'Te enviamos un código a tu correo.';
      return;
    }
    this.applyClientToken(result?.access_token, result?.profile);
  }

  private applyClientToken(token: string, profile?: any): void {
    const payload = token ? decodeJwtPayload(token) : null;
    if (!token || payload?.rol !== 'clienteInout' || payload?.tenantId !== this.tenantId) {
      this.authError = 'No se pudo abrir tu sesión de cliente en esta tienda.';
      return;
    }
    sessionStorage.setItem(this.clientTokenKey, token);
    if (profile) sessionStorage.setItem(this.clientProfileKey, JSON.stringify(profile));
    this.clientToken = token;
    this.clientEmail = payload.email || this.verifyEmail;
    this.clientLoggedIn = true;
    this.checkoutData.customerEmail = this.clientEmail;
    // Precargar el pedido con los datos guardados de la cuenta y su último pedido
    this.prefillFromProfile(profile || {
      firstName: this.registerData.firstName, firstSurname: this.registerData.firstSurname, phone: this.registerData.phone,
    });
    this.prefillFromLastOrder();
    this.loadClientCredit();
    this.loadMyGiftCards();
    // Aceptó estas mismas versiones al crear/vincular su cuenta
    if (this.accountConsents.terms && this.accountConsents.habeasData) {
      this.orderConsents = { terms: true, habeasData: true };
    }
    this.authStep = 'form';
    this.authError = '';
    this.authInfo = '';
    this.clientLoginData = { email: '', password: '' };
    this.registerData.password = '';
    this.registerData.confirmPassword = '';
    // Sin productos en el carrito no hay pedido que continuar: se cierra el
    // panel y el cliente sigue en la tienda (antes quedaba en "Tu Pedido" vacío)
    if (this.cart.length === 0) this.showCheckout = false;
    Swal.fire({ icon: 'success', title: '¡Listo!', text: `Sesión iniciada como ${this.clientEmail}`, timer: 1500, showConfirmButton: false, toast: true, position: 'top-end' });
  }

  async clientLogin(): Promise<void> {
    const email = this.clientLoginData.email.trim();
    if (!email || !this.clientLoginData.password) {
      this.authError = 'Ingresa tu correo y contraseña.';
      return;
    }
    this.authLoading = true;
    this.authError = '';
    try {
      const result = await this.authPost('login', { email, password: this.clientLoginData.password });
      this.handleAuthResult(result, email);
    } catch (err: any) {
      if (err?.code === 'NOT_A_CLIENT' || err?.code === 'CONSENT_REQUIRED') {
        // NOT_A_CLIENT: tiene cuenta en CycloNet pero no es cliente de ESTA
        // tienda. CONSENT_REQUIRED: es cliente (lo creó el negocio) pero no ha
        // aceptado los términos de la tienda. En ambos casos se aceptan una
        // vez y se continúa con la misma contraseña.
        this.accountConsents = { terms: false, habeasData: false };
        this.authStep = 'join';
        this.authInfo = err.message;
      } else {
        this.authError = err?.message || 'No se pudo iniciar sesión.';
      }
    } finally {
      this.authLoading = false;
    }
  }

  /** Vincula una cuenta existente a esta tienda (prueba su contraseña + acepta términos). */
  async joinStore(): Promise<void> {
    if (!this.accountConsents.terms || !this.accountConsents.habeasData) {
      this.authError = 'Debes aceptar los Términos y la autorización de tratamiento de datos.';
      return;
    }
    const email = this.clientLoginData.email.trim();
    this.authLoading = true;
    this.authError = '';
    try {
      const result = await this.authPost('register', { email, password: this.clientLoginData.password, ...this.consentPayload() });
      this.handleAuthResult(result, email);
    } catch (err: any) {
      this.authError = err?.message || 'No se pudo vincular tu cuenta.';
    } finally {
      this.authLoading = false;
    }
  }

  async clientRegister(): Promise<void> {
    const d = this.registerData;
    const email = d.email.trim().toLowerCase();
    if (!d.firstName.trim() || !d.firstSurname.trim() || !d.phone.trim() || !email) {
      this.authError = 'Completa nombre, apellido, teléfono y correo.';
      return;
    }
    if (!d.documentType || !/^[A-Za-z0-9-]{4,20}$/.test(d.documentNumber.replace(/[\s.]/g, ''))) {
      this.authError = 'Indica tu tipo y número de documento.';
      return;
    }
    if (!d.birthdate) {
      this.authError = 'Indica tu fecha de nacimiento.';
      return;
    }
    if (d.birthdate > this.maxBirthdate) {
      this.authError = 'Debes ser mayor de 18 años para crear una cuenta.';
      return;
    }
    if (!d.gender || !d.civilStatus) {
      this.authError = 'Selecciona tu sexo y tu estado civil.';
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      this.authError = 'Ingresa un correo válido.';
      return;
    }
    if (d.password.length < 8) {
      this.authError = 'La contraseña debe tener al menos 8 caracteres.';
      return;
    }
    if (d.password !== d.confirmPassword) {
      this.authError = 'Las contraseñas no coinciden.';
      return;
    }
    if (!this.accountConsents.terms || !this.accountConsents.habeasData) {
      this.authError = 'Debes aceptar los Términos y la autorización de tratamiento de datos.';
      return;
    }

    this.authLoading = true;
    this.authError = '';
    try {
      const result = await this.authPost('register', {
        email,
        password: d.password,
        firstName: d.firstName.trim(),
        secondName: d.secondName.trim() || undefined,
        firstSurname: d.firstSurname.trim(),
        secondSurname: d.secondSurname.trim() || undefined,
        birthdate: d.birthdate,
        gender: d.gender,
        civilStatus: d.civilStatus,
        documentType: d.documentType,
        documentNumber: d.documentNumber.replace(/[\s.]/g, ''),
        phone: d.phone.trim(),
        ...this.consentPayload(),
      });
      this.handleAuthResult(result, email);
    } catch (err: any) {
      if (err?.code === 'EMAIL_ALREADY_REGISTERED') {
        // Ya tiene cuenta (quizá de otra tienda o app de CycloNet): que inicie sesión
        this.setAccountMode('login');
        this.clientLoginData.email = email;
        this.authInfo = err.message;
      } else {
        this.authError = err?.message || 'No se pudo crear la cuenta.';
      }
    } finally {
      this.authLoading = false;
    }
  }

  async verifyClientCode(): Promise<void> {
    const code = (this.verifyCode || '').replace(/\D/g, '');
    if (code.length !== 6) {
      this.authError = 'Ingresa el código de 6 dígitos.';
      return;
    }
    if (this.verifyConsentRequired && (!this.accountConsents.terms || !this.accountConsents.habeasData)) {
      this.authError = 'Debes aceptar los Términos y la autorización de tratamiento de datos.';
      return;
    }
    this.authLoading = true;
    this.authError = '';
    try {
      const consents = this.verifyConsentRequired ? this.consentPayload() : {};
      const result = await this.authPost('verify', { email: this.verifyEmail, code, ...consents });
      this.verifyConsentRequired = false;
      this.applyClientToken(result?.access_token, result?.profile);
    } catch (err: any) {
      if (err?.code === 'CONSENT_REQUIRED' && !this.verifyConsentRequired) {
        // El código es válido pero falta la autorización ante esta tienda:
        // se muestran los checks y se reintenta con el mismo código
        this.verifyConsentRequired = true;
        this.accountConsents = { terms: false, habeasData: false };
        this.authError = 'Acepta los Términos y la autorización de datos de esta tienda para continuar.';
        return;
      }
      this.authError = err?.message || 'No se pudo confirmar el código.';
    } finally {
      this.authLoading = false;
    }
  }

  async resendClientCode(): Promise<void> {
    this.authError = '';
    try {
      const result = await this.authPost('resend-code', { email: this.verifyEmail });
      this.authInfo = result?.message || 'Te enviamos un nuevo código.';
    } catch (err: any) {
      this.authError = err?.message || 'No se pudo reenviar el código.';
    }
  }

  clientLogout(): void {
    if (typeof window !== 'undefined') {
      sessionStorage.removeItem(this.clientTokenKey);
      sessionStorage.removeItem(this.clientProfileKey);
    }
    this.clientToken = null;
    this.clientLoggedIn = false;
    this.clientEmail = '';
    this.clientProfile = null;
    this.clientCredit = null;
    this.showCreditStatement = false;
    this.myGiftCards = [];
    this.selectedGiftCardIds = new Set();
    this.paymentPreference = 'CONTADO';
    this.sessionMenuOpen = false;
    this.setAccountMode('guest');
  }

  async submitOrder(): Promise<void> {
    if (this.cart.length === 0 || this.checkoutSending) return;
    if (this.ordersPaused) {
      Swal.fire({ icon: 'info', title: 'Tienda en pausa', text: 'Esta tienda no está recibiendo pedidos por ahora. Escríbele directamente o vuelve más tarde.' });
      return;
    }
    // Con sesión, nombre/teléfono/correo vienen de la cuenta
    if (this.clientLoggedIn) {
      this.checkoutData.customerName = this.clientDisplayName;
      if (this.clientProfile?.phone) this.checkoutData.customerPhone = this.clientProfile.phone;
      this.checkoutData.customerEmail = this.clientEmail;
    }
    if (!this.checkoutData.customerName.trim() || !this.checkoutData.customerPhone.trim()) {
      Swal.fire({ icon: 'warning', title: 'Datos requeridos', text: this.clientLoggedIn ? 'Ingresa tu teléfono para continuar.' : 'Ingresa tu nombre y teléfono para continuar.' });
      return;
    }
    // Invitado: aceptación obligatoria con el pedido. Con sesión ya se aceptó
    // al registrarse o al iniciar sesión.
    if (!this.clientLoggedIn && (!this.orderConsents.terms || !this.orderConsents.habeasData)) {
      Swal.fire({
        icon: 'warning',
        title: 'Falta tu autorización',
        text: 'Para hacer el pedido debes aceptar los Términos y Condiciones y autorizar el tratamiento de tus datos personales.',
      });
      return;
    }

    // Con zonas, el valor del domicilio depende de la que elija (el servidor también lo exige)
    if (!this.cartIsGiftOnly && this.fulfillment === 'DELIVERY' && this.hasDeliveryZones && this.zoneFee(this.deliveryZone) === null) {
      Swal.fire({ icon: 'warning', title: 'Zona de entrega', text: 'Elige la zona donde recibes tu pedido: el valor del domicilio depende de ella.' });
      return;
    }

    // A domicilio la dirección es obligatoria (el servidor también lo exige); un bono no se entrega
    if (!this.cartIsGiftOnly && this.deliveryOptions && this.fulfillment === 'DELIVERY' && this.checkoutData.customerAddress.trim().length < 5) {
      Swal.fire({ icon: 'warning', title: 'Dirección de entrega', text: 'Escribe la dirección donde quieres recibir tu pedido (calle, número, barrio).' });
      return;
    }

    // Si los bonos cubren todo, no hace falta forma de pago
    const coveredByGiftCards = this.giftCardApplied > 0 && this.amountDue < 1;
    const plan = this.paymentOptions && !coveredByGiftCards ? this.effectivePlan : null;
    if (this.paymentOptions && !plan && !coveredByGiftCards) {
      Swal.fire({ icon: 'warning', title: 'Forma de pago', text: 'No hay una forma de pago disponible para este pedido. Revisa las opciones o contacta a la tienda.' });
      return;
    }
    // Comer en el local: la hora la da la reserva
    if (!this.cartIsGiftOnly && this.closedNow && this.deliveryMode !== 'SCHEDULED' && this.fulfillment !== 'DINE_IN') {
      Swal.fire({ icon: 'info', title: 'Tienda cerrada', text: this.schedulingOptions ? `${this.closedMessage} Programa tu pedido para cuando estemos abiertos.` : `${this.closedMessage} Haz tu pedido dentro de nuestro horario de atención.` });
      if (this.schedulingOptions) this.setDeliveryMode('SCHEDULED');
      return;
    }
    if (this.deliveryMode === 'SCHEDULED' && !this.scheduledStart && this.fulfillment !== 'DINE_IN') {
      Swal.fire({ icon: 'warning', title: 'Elige una franja', text: 'Selecciona el día y la franja horaria de entrega, o elige "Lo antes posible".' });
      return;
    }

    if (this.fulfillment === 'DINE_IN' && !this.cartIsGiftOnly && !this.dineChoice) {
      Swal.fire({ icon: 'warning', title: 'Elige tu reserva', text: 'Escoge el día, la hora y cuántas personas van a comer en el local.' });
      return;
    }

    this.checkoutSending = true;
    // El precio final lo pone el servidor: si cambió, se muestra antes de enviar
    if (!(await this.reconcilePrices())) {
      this.checkoutSending = false;
      return;
    }
    const subtotal = this.getCartTotal();

    const payload = {
      tenantId: this.tenantId,
      // De dónde llegó el comprador (vitrina general o tienda directa)
      source: this.orderSource(),
      customerName: this.checkoutData.customerName.trim(),
      customerPhone: this.checkoutData.customerPhone.trim(),
      customerAddress: this.fulfillment !== 'DELIVERY' || this.cartIsGiftOnly ? undefined : this.checkoutData.customerAddress.trim() || undefined,
      customerEmail: this.checkoutData.customerEmail.trim() || undefined,
      items: this.orderItemsPayload(),
      notes: this.checkoutData.notes.trim() || undefined,
      subtotal: Number(subtotal),
      tax: 0,
      total: Number(subtotal) + this.deliveryFeeApplied,
      // Sin opciones de entrega cargadas (falló la consulta), como antes; un bono no se entrega
      ...(this.deliveryOptions && !this.cartIsGiftOnly ? { fulfillment: this.fulfillment } : {}),
      ...(this.hasDeliveryZones && this.fulfillment === 'DELIVERY' && !this.cartIsGiftOnly && this.deliveryZone ? { deliveryZone: this.deliveryZone } : {}),
      // Bonos con los que paga (solo con sesión; el servidor valida saldo y dueño)
      ...(this.giftCardApplied > 0 ? { giftCardIds: [...this.selectedGiftCardIds] } : {}),
      ...(this.clientLoggedIn ? {} : this.consentPayload()),
      ...(this.fulfillment === 'DINE_IN' && this.dineChoice && !this.cartIsGiftOnly ? { reservation: this.dineChoice } : {}),
      ...(this.deliveryLocation && this.fulfillment === 'DELIVERY' && !this.cartIsGiftOnly ? { deliveryLatitude: this.deliveryLocation.lat, deliveryLongitude: this.deliveryLocation.lng } : {}),
      // Formas de pago configuradas por la tienda; sin ellas, el checkout clásico
      ...(plan
        ? { paymentPlan: plan }
        : coveredByGiftCards ? {} : this.clientLoggedIn ? { paymentPreference: this.canPayWithCredit && this.paymentPreference === 'CREDITO' ? 'CREDITO' : 'CONTADO' } : {}),
      ...(this.deliveryMode === 'SCHEDULED' && this.scheduledStart && this.fulfillment !== 'DINE_IN' ? { scheduledStart: this.scheduledStart } : {}),
    };

    const onSuccess = (response: any) => {
      this.checkoutSending = false;
      this.orderSuccess = response;
      this.cart = [];
      this.checkoutData = { customerName: '', customerPhone: '', customerAddress: '', customerEmail: this.clientEmail, notes: '' };
      this.deliveryLocation = null;
      this.selectedGiftCardIds = new Set();
      if (this.clientLoggedIn) {
        this.loadMyGiftCards();
        this.prefillFromProfile(this.clientProfile);
        this.prefillFromLastOrder();
        this.loadClientCredit();
        this.paymentPreference = 'CONTADO';
      }
      this.paymentPlan = null;
      this.deliveryMode = 'ASAP';
      this.dineChoice = null;
      this.scheduleDate = '';
      this.scheduleSlots = [];
      this.scheduledStart = null;

      if (response.whatsapp) {
        const o = response.order || {};
        const pago = o.paymentPlan
          ? ` - ${planLabel(o.paymentPlan, o).replace(/^\S+\s/, '')}`
          : o.requestedPaymentType === 'CREDITO' ? ' - A crédito' : ' - Contra-entrega';
        const cuando = o.scheduledStart ? ` - Entrega: ${formatScheduleRange(o.scheduledStart, o.scheduledEnd)}` : '';
        const mesa = o.reservation ? ` - Comer en el local: ${o.reservation.code}, ${new Date(o.reservation.startAt).toLocaleString('es-CO', { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}, ${o.reservation.partySize} personas` : ' - Comer en el local';
        const entrega = o.fulfillment === 'PICKUP' ? ' - Recoge en tienda' : o.fulfillment === 'DELIVERY' ? ' - A domicilio' : o.fulfillment === 'DINE_IN' ? mesa : '';
        const msg = encodeURIComponent(`¡Nuevo pedido ${o.orderCode}! - ${payload.customerName} - Total: ${this.formatCurrency(Number(o.total) || payload.total)}${entrega}${pago}${cuando}`);
        window.open(`https://wa.me/${response.whatsapp}?text=${msg}`, '_blank');
      }
    };

    const onError = (message?: string) => {
      this.checkoutSending = false;
      Swal.fire({ icon: 'error', title: 'Error', text: message || 'No se pudo crear el pedido. Intenta de nuevo.' });
    };

    if (this.clientLoggedIn && this.clientToken) {
      // Comprando con sesión iniciada: fetch() directo (ver nota en
      // clientLogin) para que el interceptor global no reemplace el token.
      fetch(`${this.baseUrl}/orders/marketplace/authenticated`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${this.clientToken}` },
        body: JSON.stringify(payload),
      })
        .then(async (res) => {
          const data = await res.json().catch(() => ({}));
          if (!res.ok) throw new Error(data?.message || 'No se pudo crear el pedido.');
          return data;
        })
        .then(onSuccess)
        .catch((err) => onError(err?.message));
    } else {
      this.http.post<any>(`${this.baseUrl}/orders/marketplace`, payload).subscribe({
        next: onSuccess,
        error: (err) => onError(err.error?.message),
      });
    }
  }

  // ═══════ SLUG EDITOR ═══════
  loadCurrentSlug(): void {
    this.http.get<any>(`${this.baseUrl}/marketplace-config/${this.tenantId}`).subscribe({
      next: (config) => {
        if (config?.slug) {
          this.marketplaceSlug = config.slug;
          this.savedSlug = config.slug;
          this.generateStoreQr();
        } else if (this.isAdminMode) {
          this.createStoreConfig();
        }
      },
      error: () => {}
    });
  }

  /** Primera vez: crea la tienda (con su URL) sin pedir nada más. Antes se
   *  creaba al guardar «Productos visibles», sección que ya no existe. */
  private createStoreConfig(): void {
    const token = sessionStorage.getItem('token') || localStorage.getItem('token');
    if (!token) return;
    this.http.post<any>(`${this.baseUrl}/marketplace-config`, { tenantId: this.tenantId, displayMode: this.displayMode || 'grid' }, {
      headers: { Authorization: `Bearer ${token}` },
    }).subscribe({
      next: (config) => {
        if (config?.slug) {
          this.marketplaceSlug = config.slug;
          this.savedSlug = config.slug;
          this.generateStoreQr();
        }
      },
      error: () => {},
    });
  }

  getBaseUrl(): string {
    if (typeof window !== 'undefined') {
      return window.location.origin;
    }
    return 'https://app.cyclonet.com.co';
  }

  /** URL pública completa de la tienda ya guardada. */
  getStoreUrl(): string {
    return `${this.getBaseUrl()}/marketplace/${this.savedSlug}`;
  }

  /** Copia la URL pública al portapapeles con feedback temporal en el botón. */
  copyStoreUrl(): void {
    if (!this.savedSlug) return;
    const url = this.getStoreUrl();

    const done = () => {
      this.slugCopied = true;
      setTimeout(() => (this.slugCopied = false), 2000);
    };

    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(url).then(done).catch(() => this.fallbackCopy(url, done));
    } else {
      this.fallbackCopy(url, done);
    }
  }

  /** Genera el QR de la URL pública (librería cargada bajo demanda: solo la usa el admin). */
  async generateStoreQr(): Promise<void> {
    this.storeQrDataUrl = '';
    if (!this.savedSlug || typeof window === 'undefined') return;
    try {
      // CommonJS: con import() dinámico las funciones quedan en `default`
      const mod: any = await import('qrcode');
      const QRCode = mod.default ?? mod;
      this.storeQrDataUrl = await QRCode.toDataURL(this.getStoreUrl(), {
        width: 512,
        margin: 2,
        errorCorrectionLevel: 'M',
        color: { dark: '#0f172a', light: '#ffffff' },
      });
    } catch {
      this.storeQrDataUrl = '';
    }
  }

  /** Copia la imagen del QR al portapapeles (para pegarla en WhatsApp, un documento, etc.). */
  async copyStoreQr(): Promise<void> {
    if (!this.storeQrDataUrl) return;
    this.qrCopyError = '';
    try {
      const ClipboardItemCtor = (window as any).ClipboardItem;
      if (!navigator.clipboard?.write || !ClipboardItemCtor) throw new Error('unsupported');
      const blob = await (await fetch(this.storeQrDataUrl)).blob();
      await navigator.clipboard.write([new ClipboardItemCtor({ 'image/png': blob })]);
      this.qrCopied = true;
      setTimeout(() => (this.qrCopied = false), 2000);
    } catch {
      // Navegadores sin copia de imágenes (o sin HTTPS): se ofrece la descarga
      this.qrCopyError = 'Tu navegador no permite copiar imágenes; usa "Descargar".';
    }
  }

  downloadStoreQr(): void {
    if (!this.storeQrDataUrl || typeof document === 'undefined') return;
    const a = document.createElement('a');
    a.href = this.storeQrDataUrl;
    a.download = `qr-marketplace-${this.savedSlug}.png`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  }

  private fallbackCopy(text: string, done: () => void): void {
    if (typeof document === 'undefined') return;
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.focus();
    ta.select();
    try {
      document.execCommand('copy');
      done();
    } catch {
      /* noop */
    }
    document.body.removeChild(ta);
  }

  onSlugInput(event: any): void {
    // Normalize as they type
    this.slugError = '';
    this.slugSuccess = '';
    let value = event.target.value || '';
    value = value.toLowerCase().replace(/[^a-z0-9-]/g, '-').replace(/-+/g, '-');
    this.marketplaceSlug = value;
  }

  saveSlug(): void {
    if (!this.marketplaceSlug || this.marketplaceSlug.length < 3) {
      this.slugError = 'El nombre debe tener al menos 3 caracteres';
      return;
    }

    this.slugSaving = true;
    this.slugError = '';
    this.slugSuccess = '';

    const token = sessionStorage.getItem('token') || localStorage.getItem('token');
    this.http.patch(`${this.baseUrl}/marketplace-config/${this.tenantId}/slug`, 
      { slug: this.marketplaceSlug },
      { headers: { Authorization: `Bearer ${token}` } }
    ).subscribe({
      next: (response: any) => {
        this.slugSaving = false;
        this.marketplaceSlug = response.slug;
        this.savedSlug = response.slug;
        this.generateStoreQr();
        this.slugSuccess = `✓ URL guardada: ${this.getBaseUrl()}/marketplace/${response.slug}`;
      },
      error: (err) => {
        this.slugSaving = false;
        this.slugError = err.error?.message || 'Error al guardar. Intenta con otro nombre.';
      }
    });
  }
}