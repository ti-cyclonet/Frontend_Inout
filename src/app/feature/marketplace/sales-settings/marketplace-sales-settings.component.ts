import { Component, Input, OnChanges } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpClient } from '@angular/common/http';
import Swal from 'sweetalert2';
import { environment } from '../../../../environments/environment';
import { splitPlanLabel } from '../order-tracking/order-labels';
import { DEFAULT_DELIVERY_OPTIONS, DELIVERY_ZONE_LIMITS, DeliveryOptions } from '../delivery-options';
import { DEFAULT_GIFT_CARD_OPTIONS, GiftCardOptions, giftCardOptionsFrom } from '../gift-cards/gift-cards';
import {
  DEFAULT_THANKS_MESSAGES, THANKS_MAX_LENGTH, THANKS_STYLES, ThanksMessages, ThanksTextKey, fillThanks, isThanksStyle, loadThanksFonts,
} from '../order-tracking/thanks-messages';
import { InfoTipComponent } from '../../../shared/components/info-tip/info-tip.component';
import { OnlinePaymentsSettingsComponent } from './online-payments-settings.component';

const DAYS = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];

/** WhatsApp y mensaje de bienvenida de la tienda (marketplace-config/:tenantId/store-info). */
interface StoreInfo {
  whatsapp: string;
  welcomeMessage: string;
}

/** «Vender a técnicos de Magenta» (magenta-sales). `offered`: aplica al tipo de negocio; `articles`: los marcados que salen. */
interface MagentaSettings { offered: boolean; enabled: boolean; city: string; articles: number }

interface MagentaItem {
  itemType: string; itemId: string; name: string; brand: string | null; price: number; available: number; madeToOrder: boolean; marked: boolean;
}

/** Igual que WELCOME_MAX_LENGTH del backend (store-info.ts). */
const WELCOME_MAX_LENGTH = 300;

/**
 * Configuración de ventas del MarketPlace (modo administrador): datos de la
 * tienda (WhatsApp y bienvenida), formas de pago
 * que ofrece la tienda, pedidos programados (horario de entregas y franjas) y
 * los textos del agradecimiento al entregar el pedido.
 * El backend normaliza y valida los rangos (payment-plans.ts / scheduling.ts).
 */
@Component({
  selector: 'app-marketplace-sales-settings',
  standalone: true,
  imports: [InfoTipComponent, CommonModule, FormsModule, OnlinePaymentsSettingsComponent],
  templateUrl: './marketplace-sales-settings.component.html',
  styleUrls: ['./marketplace-sales-settings.component.css'],
})
export class MarketplaceSalesSettingsComponent implements OnChanges {
  @Input() tenantId = '';

  payments: any = null;
  scheduling: any = null;
  savingPayments = false;
  savingScheduling = false;
  thanks: ThanksMessages | null = null;
  savingThanks = false;
  maxLen = THANKS_MAX_LENGTH;
  thanksStyles = THANKS_STYLES;
  tagName = '{nombre}';
  tagOrder = '{pedido}';
  /** Datos de ejemplo para la vista previa. */
  previewName = 'Laura';
  previewCode = 'P-00042';
  storeInfo: StoreInfo | null = null;
  savingStoreInfo = false;
  welcomeMax = WELCOME_MAX_LENGTH;
  delivery: DeliveryOptions | null = null;
  savingDelivery = false;
  zoneLimits = DELIVERY_ZONE_LIMITS;
  giftCards: GiftCardOptions | null = null;
  /** Valores sugeridos como texto ("20000, 50000, 100000"). */
  giftPresetsText = '';
  savingGiftCards = false;
  /** Null = cargando, sin permiso o no aplica al tipo de negocio: no se muestra. */
  magenta: MagentaSettings | null = null;
  /** Artículos que se pueden ofrecer a los técnicos. Null = sin cargar. */
  magentaItems: MagentaItem[] | null = null;
  magentaItemsFailed = false;
  magentaSearch = '';
  /** Los que ya estaban marcados, para enviar solo los cambios. */
  private magentaMarked = new Set<string>();
  savingMagenta = false;
  open: 'store' | 'delivery' | 'gifts' | 'payments' | 'scheduling' | 'thanks' | 'magenta' | null = null;
  days = DAYS;
  splitPlanLabel = splitPlanLabel;

  private base = `${environment.apiUrl}/marketplace-config`;
  private magentaUrl = `${environment.apiUrl}/magenta-sales`;

  constructor(private http: HttpClient) {}

  ngOnChanges(): void {
    if (!this.tenantId) return;
    this.http.get<StoreInfo>(`${this.base}/${this.tenantId}/store-info`).subscribe({
      next: (i) => (this.storeInfo = { whatsapp: this.formatPhone(i?.whatsapp || ''), welcomeMessage: i?.welcomeMessage || '' }),
      error: () => (this.storeInfo = { whatsapp: '', welcomeMessage: '' }),
    });
    this.http.get<any>(`${this.base}/${this.tenantId}/gift-cards`).subscribe({
      next: (g) => this.setGiftCards(giftCardOptionsFrom(g)),
      error: () => this.setGiftCards({ ...DEFAULT_GIFT_CARD_OPTIONS }),
    });
    this.http.get<DeliveryOptions>(`${this.base}/${this.tenantId}/delivery-options`).subscribe({
      next: (d) => (this.delivery = { ...DEFAULT_DELIVERY_OPTIONS, ...d, zones: (d?.zones || []).map((z) => ({ ...z })) }),
      error: () => (this.delivery = { ...DEFAULT_DELIVERY_OPTIONS, zones: [] }),
    });
    this.http.get<MagentaSettings>(this.magentaUrl).subscribe({ next: (m) => (this.magenta = m?.offered ? m : null), error: () => (this.magenta = null) });
    this.http.get<any>(`${this.base}/${this.tenantId}/payment-options`).subscribe({ next: (p) => (this.payments = p), error: () => {} });
    this.http.get<any>(`${this.base}/${this.tenantId}/scheduling`).subscribe({ next: (s) => (this.scheduling = s), error: () => {} });
    this.http.get<ThanksMessages>(`${this.base}/${this.tenantId}/thanks-messages`).subscribe({
      next: (t) => (this.thanks = { ...DEFAULT_THANKS_MESSAGES, ...t, style: isThanksStyle(t?.style) ? t.style : 'clasico' }),
      error: () => (this.thanks = { ...DEFAULT_THANKS_MESSAGES }),
    });
  }

  toggle(section: 'store' | 'delivery' | 'gifts' | 'payments' | 'scheduling' | 'thanks' | 'magenta'): void {
    this.open = this.open === section ? null : section;
    if (this.open === 'thanks') loadThanksFonts();
    if (this.open === 'magenta' && !this.magentaItems) this.loadMagentaItems();
  }

  /** Dígitos del WhatsApp sin indicativo (+57). */
  private phoneDigits(value: string): string {
    const d = (value || '').replace(/\D/g, '');
    return d.length === 12 && d.startsWith('57') ? d.slice(2) : d;
  }

  /** 3001205337 → "300 120 5337" (lo demás se deja como lo escribió). */
  private formatPhone(value: string): string {
    const d = this.phoneDigits(value);
    return d.length === 10 ? `${d.slice(0, 3)} ${d.slice(3, 6)} ${d.slice(6)}` : value;
  }

  /** Celular colombiano válido (10 dígitos, empieza por 3) o vacío. */
  get whatsappValid(): boolean {
    const d = this.phoneDigits(this.storeInfo?.whatsapp || '');
    return !d || /^3\d{9}$/.test(d);
  }

  /** Enlace para probar el número desde el panel. */
  get whatsappTestLink(): string | null {
    const d = this.phoneDigits(this.storeInfo?.whatsapp || '');
    return /^3\d{9}$/.test(d) ? `https://wa.me/57${d}` : null;
  }

  get storeInfoSummary(): string {
    if (!this.storeInfo) return 'Cargando…';
    return this.storeInfo.whatsapp ? `WhatsApp ${this.formatPhone(this.storeInfo.whatsapp)}` : 'Sin WhatsApp';
  }

  saveStoreInfo(): void {
    if (!this.storeInfo) return;
    if (!this.whatsappValid) {
      Swal.fire({ icon: 'warning', title: 'Revisa el WhatsApp', text: 'Debe ser un celular colombiano de 10 dígitos que empiece por 3 (por ejemplo 300 120 5337).' });
      return;
    }
    this.savingStoreInfo = true;
    this.http.patch<StoreInfo>(`${this.base}/${this.tenantId}/store-info`, this.storeInfo).subscribe({
      next: (saved) => {
        this.storeInfo = { whatsapp: this.formatPhone(saved.whatsapp), welcomeMessage: saved.welcomeMessage };
        this.savingStoreInfo = false;
        Swal.fire({ icon: 'success', title: 'Datos de la tienda guardados', text: 'Recarga la tienda pública para verlos.', timer: 1800, showConfirmButton: false });
      },
      error: (err) => {
        this.savingStoreInfo = false;
        Swal.fire({ icon: 'error', title: 'No se pudo guardar', text: err?.error?.message || 'Intenta de nuevo.' });
      },
    });
  }

  get magentaSummary(): string {
    const m = this.magenta;
    if (!m?.enabled) return 'Apagado';
    return `Activo · ${m.city} · ${m.articles === 1 ? '1 artículo' : `${m.articles || 'sin'} artículos`}`;
  }

  loadMagentaItems(): void {
    this.magentaItemsFailed = false;
    this.http.get<MagentaItem[]>(`${this.magentaUrl}/items`).subscribe({
      next: (items) => {
        this.magentaItems = items;
        this.magentaMarked = new Set(items.filter((i) => i.marked).map((i) => i.itemId));
      },
      error: () => (this.magentaItemsFailed = true),
    });
  }

  /** Los que coinciden con lo que escribió, sin distinguir tildes. */
  get magentaShown(): MagentaItem[] {
    const plain = (v: string) => v.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    const words = plain(this.magentaSearch).split(/\s+/).filter(Boolean);
    return (this.magentaItems || []).filter((i) => words.every((w) => plain(`${i.name} ${i.brand || ''}`).includes(w)));
  }

  get magentaCount(): number {
    return (this.magentaItems || []).filter((i) => i.marked).length;
  }

  /** Marca o desmarca todos los que se ven en la lista. */
  markShown(marked: boolean): void {
    this.magentaShown.forEach((i) => (i.marked = marked));
  }

  trackItem = (_: number, i: MagentaItem) => i.itemId;

  saveMagenta(): void {
    const m = this.magenta;
    if (!m) return;
    this.savingMagenta = true;
    const items = (this.magentaItems || []).filter((i) => i.marked !== this.magentaMarked.has(i.itemId))
      .map(({ itemType, itemId, marked }) => ({ itemType, itemId, marked }));
    this.http.patch<MagentaSettings>(this.magentaUrl, { enabled: !!m.enabled, city: m.city, items }).subscribe({
      next: (saved) => {
        this.magenta = saved;
        this.magentaMarked = new Set((this.magentaItems || []).filter((i) => i.marked).map((i) => i.itemId));
        this.savingMagenta = false;
        Swal.fire({
          ...(!saved.enabled
            ? { icon: 'success' as const, title: 'Vender a técnicos está apagado', text: 'Los pedidos que ya recibiste siguen igual.' }
            : saved.articles
              ? { icon: 'success' as const, title: 'Ya vendes a técnicos de Magenta', text: 'Sus pedidos llegan a Pedidos con la marca «Magenta».' }
              : { icon: 'info' as const, title: 'Falta marcar artículos', text: 'Quedó activo, pero los técnicos no verán nada hasta que marques al menos un repuesto o insumo.' }),
          ...(saved.enabled && !saved.articles ? {} : { timer: 2600, showConfirmButton: false }),
        });
      },
      error: (err) => {
        this.savingMagenta = false;
        Swal.fire({ icon: 'error', title: 'No se pudo guardar', text: err?.error?.message || 'Intenta de nuevo.' });
      },
    });
  }

  private setGiftCards(g: GiftCardOptions): void {
    this.giftCards = g;
    this.giftPresetsText = g.presets.join(', ');
  }

  get giftCardsSummary(): string {
    const g = this.giftCards;
    if (!g) return 'Cargando…';
    return g.enabled ? `Activos · $${g.minAmount.toLocaleString('es-CO')} a $${g.maxAmount.toLocaleString('es-CO')}` : 'Inactivos';
  }

  saveGiftCards(): void {
    const g = this.giftCards;
    if (!g) return;
    const presets = this.giftPresetsText.split(/[,;\s]+/).map((x) => Number(x.replace(/[^\d]/g, ''))).filter((n) => n > 0);
    this.savingGiftCards = true;
    this.http.patch<GiftCardOptions>(`${this.base}/${this.tenantId}/gift-cards`, {
      enabled: !!g.enabled, minAmount: Number(g.minAmount), maxAmount: Number(g.maxAmount), presets, validityMonths: Number(g.validityMonths),
    }).subscribe({
      next: (saved) => {
        this.setGiftCards(giftCardOptionsFrom(saved));
        this.savingGiftCards = false;
        Swal.fire({ icon: 'success', title: 'Bonos guardados', timer: 1500, showConfirmButton: false });
      },
      error: (err) => {
        this.savingGiftCards = false;
        Swal.fire({ icon: 'error', title: 'No se pudo guardar', text: err?.error?.message || 'Intenta de nuevo.' });
      },
    });
  }

  /** Agrega una zona vacía para escribirla (el foco va a su nombre). */
  addZone(): void {
    const d = this.delivery;
    if (!d || d.zones.length >= this.zoneLimits.zones) return;
    d.zones.push({ name: '', fee: d.deliveryFee || 0 });
    setTimeout(() => (document.querySelector('.ss-zone:last-child input') as HTMLInputElement | null)?.focus());
  }

  removeZone(i: number): void {
    this.delivery?.zones.splice(i, 1);
  }

  /** "$1.000 – $5.000" para el resumen. */
  private zonesRange(d: DeliveryOptions): string {
    const fees = d.zones.map((z) => Number(z.fee) || 0);
    const fmt = (n: number) => (n > 0 ? '$' + n.toLocaleString('es-CO') : 'gratis');
    const min = Math.min(...fees);
    const max = Math.max(...fees);
    return min === max ? fmt(min) : `${fmt(min)} – ${fmt(max)}`;
  }

  /** Resumen en el encabezado de la sección Entrega. */
  get deliverySummary(): string {
    const d = this.delivery;
    if (!d) return 'Cargando…';
    const parts = [
      d.deliveryEnabled
        ? d.zones.length
          ? `Domicilio a ${d.zones.length} zona${d.zones.length === 1 ? '' : 's'} (${this.zonesRange(d)})`
          : `Domicilio ${d.deliveryFee > 0 ? '$' + Number(d.deliveryFee).toLocaleString('es-CO') : 'gratis'}`
        : '',
      d.pickupEnabled ? 'Recoger en tienda' : '',
    ].filter(Boolean);
    return parts.join(' · ') || 'Sin configurar';
  }

  saveDelivery(): void {
    const d = this.delivery;
    if (!d) return;
    if (!d.deliveryEnabled && !d.pickupEnabled) {
      Swal.fire({ icon: 'warning', title: 'Activa una forma de entrega', text: 'Los clientes necesitan recibir su pedido a domicilio o recogerlo en la tienda.' });
      return;
    }
    if (d.pickupEnabled && (d.pickupAddress || '').trim().length < 5) {
      Swal.fire({ icon: 'warning', title: 'Dirección del local', text: 'Escribe la dirección donde el cliente recoge su pedido.' });
      return;
    }
    // Filas sin nombre ni valor se descartan; con valor pero sin nombre, se avisa
    const zones = d.zones
      .map((z) => ({ name: (z.name || '').trim(), fee: Number(z.fee) || 0 }))
      .filter((z) => z.name || z.fee);
    if (zones.some((z) => !z.name)) {
      Swal.fire({ icon: 'warning', title: 'Zona sin nombre', text: 'Escribe el nombre de cada zona de entrega (o quítala).' });
      return;
    }
    const seen = new Set<string>();
    const repeated = zones.find((z) => {
      const k = z.name.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
      if (seen.has(k)) return true;
      seen.add(k);
      return false;
    });
    if (repeated) {
      Swal.fire({ icon: 'warning', title: 'Zona repetida', text: `«${repeated.name}» está dos veces. Si tiene dos valores, llámalas distinto, p. ej. «${repeated.name} (cerca)» y «${repeated.name} (lejos)».` });
      return;
    }
    this.savingDelivery = true;
    this.http.patch<DeliveryOptions>(`${this.base}/${this.tenantId}/delivery-options`, { ...d, zones, deliveryFee: Number(d.deliveryFee) || 0 }).subscribe({
      next: (saved) => {
        this.delivery = { ...DEFAULT_DELIVERY_OPTIONS, ...saved, zones: (saved?.zones || []).map((z) => ({ ...z })) };
        this.savingDelivery = false;
        Swal.fire({ icon: 'success', title: 'Entrega guardada', timer: 1500, showConfirmButton: false });
      },
      error: (err) => {
        this.savingDelivery = false;
        Swal.fire({ icon: 'error', title: 'No se pudo guardar', text: err?.error?.message || 'Intenta de nuevo.' });
      },
    });
  }

  get enabledPlansCount(): number {
    const p = this.payments;
    if (!p) return 0;
    return ['contado', 'contraEntrega', 'mitadMitad', 'planSepare', 'credito'].filter((k) => p[k]?.enabled).length;
  }

  savePayments(): void {
    if (!this.enabledPlansCount) {
      Swal.fire({ icon: 'warning', title: 'Activa al menos una forma de pago', text: 'Sin formas de pago los clientes no podrán hacer pedidos.' });
      return;
    }
    this.savingPayments = true;
    this.http.patch<any>(`${this.base}/${this.tenantId}/payment-options`, this.payments).subscribe({
      next: (saved) => {
        this.payments = saved;
        this.savingPayments = false;
        Swal.fire({ icon: 'success', title: 'Formas de pago guardadas', timer: 1500, showConfirmButton: false });
      },
      error: (err) => {
        this.savingPayments = false;
        Swal.fire({ icon: 'error', title: 'No se pudo guardar', text: err?.error?.message || 'Intenta de nuevo.' });
      },
    });
  }

  get schedulingSummary(): string {
    const s = this.scheduling;
    const parts = [s.onlyDuringHours ? 'Atiende en horario' : 'Pedidos a toda hora', s.enabled ? 'programados activos' : ''];
    return parts.filter(Boolean).join(' · ');
  }

  saveScheduling(): void {
    this.savingScheduling = true;
    this.http.patch<any>(`${this.base}/${this.tenantId}/scheduling`, this.scheduling).subscribe({
      next: (saved) => {
        this.scheduling = saved;
        this.savingScheduling = false;
        Swal.fire({ icon: 'success', title: 'Horario guardado', timer: 1500, showConfirmButton: false });
      },
      error: (err) => {
        this.savingScheduling = false;
        Swal.fire({ icon: 'error', title: 'No se pudo guardar', text: err?.error?.message || 'Intenta de nuevo.' });
      },
    });
  }

  /** Vista previa con un cliente de ejemplo. */
  preview(key: ThanksTextKey): string {
    const value = this.thanks?.[key]?.trim() || DEFAULT_THANKS_MESSAGES[key];
    return fillThanks(value, this.previewName, this.previewCode);
  }

  resetThanks(): void {
    if (!this.thanks) return;
    this.thanks = { ...DEFAULT_THANKS_MESSAGES, enabled: this.thanks.enabled, style: this.thanks.style };
  }

  saveThanks(): void {
    if (!this.thanks) return;
    this.savingThanks = true;
    this.http.patch<ThanksMessages>(`${this.base}/${this.tenantId}/thanks-messages`, this.thanks).subscribe({
      next: (saved) => {
        this.thanks = saved;
        this.savingThanks = false;
        Swal.fire({ icon: 'success', title: 'Mensaje de agradecimiento guardado', timer: 1500, showConfirmButton: false });
      },
      error: (err) => {
        this.savingThanks = false;
        Swal.fire({ icon: 'error', title: 'No se pudo guardar', text: err?.error?.message || 'Intenta de nuevo.' });
      },
    });
  }
}
