import { Component, OnDestroy, OnInit, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpClient } from '@angular/common/http';
import Swal from 'sweetalert2';
import { environment } from '../../../environments/environment';
import { OrderFormComponent } from './form/order-form.component';
import { OrderPaymentsPanelComponent } from './payments/order-payments-panel.component';
import { PAYMENT_PLAN_LABELS, planLabel } from '../marketplace/order-tracking/order-labels';
import { InvoiceService } from '../../shared/services/invoice.service';
import { DocumentsService } from '../../shared/services/documents.service';
import { StockAlertsService } from '../../shared/services/stock-alerts.service';
import { UiPrefsService } from '../../shared/services/ui-prefs/ui-prefs.service';
import { DeliveryLauncherService } from '../../shared/services/delivery-launcher.service';
import { CreditService, CreditEligibility, PAYMENT_METHODS, paymentMethodLabel } from '../../shared/services/credit.service';
import { formatCop } from '../../shared/utils/currency.util';
import { ProfitBubbleService } from '../../shared/services/profit-bubble.service';
import { DisplayLine, documentLines, groupComboLines } from '../../shared/utils/combo-lines.util';
import { InfoTipComponent } from '../../shared/components/info-tip/info-tip.component';
import { taxLabelFor } from '../../shared/services/tax.service';
import { BusinessModulesService } from '../../shared/services/business-modules.service';

interface OrderItem {
  productId: string;
  productName: string;
  quantity: number;
  unitPrice: number;
  subtotal: number;
}

interface Order {
  id: string;
  tenantId: string;
  orderCode: string;
  customerId: string | null;
  customerName: string;
  status: string;
  items: OrderItem[];
  notes: string;
  deliveryDate: string;
  cancellationReason?: string | null;
  customerPhone?: string | null;
  customerEmail?: string | null;
  customerAddress?: string | null;
  deliveryLatitude?: number | string | null;
  paymentType?: string | null;
  paymentMethod?: string | null;
  requestedPaymentType?: string | null;
  deliveryLongitude?: number | string | null;
  cancelledAt?: string | null;
  // Formas de pago del MarketPlace, fabricación y programación
  paymentPlan?: string | null;
  paymentStatus?: string | null;
  depositRequired?: number | string;
  amountPaid?: number | string;
  depositDeadline?: string | null;
  layawayDeadline?: string | null;
  refundPending?: boolean;
  scheduledStart?: string | null;
  scheduledEnd?: string | null;
  subtotal: number;
  tax: number;
  discount: number;
  total: number;
  createdAt: string;
  updatedAt: string;
  /** Solicitud de domicilio en Shotra que entrega este pedido. */
  shotraRequestId?: string | null;
  /** 'DELIVERY' (a domicilio) | 'PICKUP' (recoge en la tienda); null en pedidos anteriores. */
  fulfillment?: 'DELIVERY' | 'PICKUP' | 'DINE_IN' | null;
  /** Valor del domicilio cobrado al cliente (incluido en total): presupuesto mínimo del domicilio en Shotra. */
  deliveryFee?: number | string | null;
  /** Zona de entrega que eligió el cliente ("Turbaco", "Otra zona"). */
  deliveryZone?: string | null;
}

interface OrderStats {
  total: number;
  DRAFT: number;
  CONFIRMED: number;
  IN_PRODUCTION: number;
  READY: number;
  OUT_FOR_DELIVERY?: number;
  DELIVERED: number;
  INVOICED: number;
  CANCELLED: number;
}

/** Tiempos por etapa y cola de producción (GET /orders/queue). */
interface QueueInfo {
  orderId: string;
  stageDueAt: string | null;
  pendingVouchers?: number;
  scheduledStart: string | null;
  scheduledEnd: string | null;
  queuePosition: number | null;
  waitMinutes: number | null;
  estimatedStartAt: string | null;
  estimatedReadyAt: string | null;
  /** false = nada por fabricar: de Confirmado (alistando) pasa a Listo. */
  needsProduction?: boolean;
}

/** Turno de producción: días (0 = domingo), horario y personas que preparan. */
interface ProductionShift {
  name?: string;
  days: number[];
  start: string;
  end: string;
  people: number;
}

interface TimingSettings {
  stageDurations: Record<string, number>;
  productionCapacity: number;
  shifts?: ProductionShift[];
}

/** Días para los turnos, de lunes a domingo. */
const SHIFT_DAYS = [
  { value: 1, label: 'L' }, { value: 2, label: 'M' }, { value: 3, label: 'M' }, { value: 4, label: 'J' },
  { value: 5, label: 'V' }, { value: 6, label: 'S' }, { value: 0, label: 'D' },
];

/** Etapas del kanban que admiten duración (mismas que el backend). */
const TIMED_STAGES = ['DRAFT', 'CONFIRMED', 'IN_PRODUCTION', 'READY', 'OUT_FOR_DELIVERY', 'DELIVERED'];

/** Cada cuánto se refresca el tablero mientras la pestaña está visible. */
const REFRESH_MS = 20_000;

@Component({
  selector: 'app-orders',
  standalone: true,
  imports: [InfoTipComponent, CommonModule, FormsModule, OrderFormComponent, OrderPaymentsPanelComponent],
  templateUrl: './orders.component.html',
  styleUrls: ['./orders.component.css'],
})
export class OrdersComponent implements OnInit, OnDestroy {
  activeTab: 'panel' | 'list' | 'kanban' = 'panel';
  orders: Order[] = [];
  stats: OrderStats = { total: 0, DRAFT: 0, CONFIRMED: 0, IN_PRODUCTION: 0, READY: 0, OUT_FOR_DELIVERY: 0, DELIVERED: 0, INVOICED: 0, CANCELLED: 0 };
  loading = true;
  selectedOrder: Order | null = null;
  showCreateModal = false;
  filterStatus = 'all';

  private baseUrl = `${environment.apiUrl}/orders`;
  private readonly modules = inject(BusinessModulesService);

  // ─── Pagos, agenda y pendientes por fabricar ───
  planLabels = PAYMENT_PLAN_LABELS;
  showAgenda = false;
  agendaDays: { date: string; label: string; orders: Order[] }[] = [];
  showToManufacture = false;
  toManufacture: { productId: string; productName: string; quantity: number; orders: any[] }[] = [];

  // ─── Tiempos por etapa y cola ───
  queueInfo = new Map<string, QueueInfo>();
  timingSettings: TimingSettings = { stageDurations: {}, productionCapacity: 1, shifts: [] };
  readonly shiftDays = SHIFT_DAYS;
  /** Reloj para los contadores de las tarjetas (se actualiza cada 30 s). */
  now = Date.now();
  private clockTimer: ReturnType<typeof setInterval> | null = null;
  /** Refresco automático del tablero (pedidos que llegan del MarketPlace u otro equipo). */
  private refreshTimer: ReturnType<typeof setInterval> | null = null;
  private refreshing = false;
  private onVisible = () => { if (document.visibilityState === 'visible') this.refreshBoard(); };
  showTimingModal = false;
  timingSaving = false;
  timingStages = TIMED_STAGES;
  timingForm: { durations: Record<string, { hours: number | null; minutes: number | null }>; capacity: number; shifts: ProductionShift[] } = {
    durations: {},
    capacity: 1,
    shifts: [],
  };

  constructor(
    private http: HttpClient,
    private invoiceService: InvoiceService,
    private documentsService: DocumentsService,
    private stockAlertsService: StockAlertsService,
    private uiPrefs: UiPrefsService,
    private deliveryLauncher: DeliveryLauncherService,
    private creditService: CreditService,
    private profitBubble: ProfitBubbleService
  ) {}

  private ordersChangedSub?: { unsubscribe(): void };

  ngOnInit(): void {
    this.loadOrders();
    this.loadStats();
    this.clockTimer = setInterval(() => { this.now = Date.now(); }, 30000);
    // Los pedidos nuevos (p. ej. desde el celular) aparecen solos, sin recargar
    this.refreshTimer = setInterval(() => {
      if (document.visibilityState === 'visible') this.refreshBoard();
    }, REFRESH_MS);
    document.addEventListener('visibilitychange', this.onVisible);
    // Un pedido quedó ligado a Shotra o avanzó por su contrato: recargar
    this.ordersChangedSub = this.deliveryLauncher.ordersChanged$.subscribe(() => {
      this.loadOrders();
      this.loadStats();
    });
  }

  ngOnDestroy(): void {
    if (this.clockTimer) clearInterval(this.clockTimer);
    if (this.refreshTimer) clearInterval(this.refreshTimer);
    document.removeEventListener('visibilitychange', this.onVisible);
    this.ordersChangedSub?.unsubscribe();
  }

  /**
   * Refresco silencioso: trae los pedidos sin pantalla de carga y avisa con
   * un toast si llegaron pedidos nuevos desde la última carga.
   */
  refreshBoard(): void {
    if (this.refreshing || this.loading) return;
    this.refreshing = true;
    const known = new Set(this.orders.map(o => o.id));
    this.http.get<{ data: Order[] }>(this.baseUrl).subscribe({
      next: (res) => {
        this.refreshing = false;
        const fresh = res.data || [];
        const added = known.size ? fresh.filter(o => !known.has(o.id) && o.status !== 'DRAFT') : [];
        this.orders = fresh;
        // El detalle abierto se queda con su versión más reciente
        if (this.selectedOrder) {
          const updated = fresh.find(o => o.id === this.selectedOrder!.id);
          if (updated && updated.status !== this.selectedOrder.status) this.selectedOrder = updated;
        }
        this.now = Date.now();
        this.loadQueue();
        this.loadStats();
        if (added.length) {
          Swal.fire({
            toast: true, position: 'top-end', icon: 'info', timer: 5000, showConfirmButton: false,
            title: added.length === 1 ? `Nuevo pedido ${added[0].orderCode}` : `${added.length} pedidos nuevos`,
          });
        }
      },
      error: () => { this.refreshing = false; },
    });
  }

  /**
   * Pedido que se entrega con Shotra: En reparto y Entregado los pone el
   * sistema según el contrato del domiciliario (no se avanza a mano).
   */
  isShotraManaged(order: Order | null | undefined): boolean {
    return !!order?.shotraRequestId && (order.status === 'READY' || order.status === 'OUT_FOR_DELIVERY');
  }

  /** ¿Se puede avanzar a mano? (no si el siguiente paso lo controla Shotra) */
  canAdvanceManually(order: Order): boolean {
    return !!this.nextStatusFor(order) && !this.isShotraManaged(order);
  }

  /** Insignias de pago / fabricación de una tarjeta del kanban. */
  cardBadges(order: Order): { text: string; cls: string }[] {
    const badges: { text: string; cls: string }[] = [];
    const pending = this.queueInfo.get(order.id)?.pendingVouchers || 0;
    if (pending) badges.push({ text: `🔍 ${pending} comprobante(s) por verificar`, cls: 'badge-voucher' });
    if (order.paymentPlan) {
      const plan = planLabel(order.paymentPlan, order).replace(/^\S+\s/, '');
      const status = order.paymentStatus === 'ANTICIPO_PENDIENTE' ? ' · anticipo pendiente'
        : order.paymentStatus === 'PAGADO' ? ' · pagado' : '';
      badges.push({ text: plan + status, cls: order.paymentStatus === 'ANTICIPO_PENDIENTE' ? 'badge-warn' : 'badge-plan' });
    }
    if ((order.items || []).some((i: any) => Number(i.toManufacture) > 0)) badges.push({ text: '🛠 Por fabricar', cls: 'badge-make' });
    else if (['CONFIRMED', 'IN_PRODUCTION'].includes(order.status) && !this.isGiftOnly(order) && !this.needsProduction(order)) {
      badges.push({ text: '📦 Sin producción · solo alistar', cls: 'badge-ready' });
    }
    if (this.isShotraManaged(order)) badges.push({ text: '🛵 Entrega con Shotra · avanza sola', cls: 'badge-shotra' });
    if (order.refundPending) badges.push({ text: '↩ Devolución pendiente', cls: 'badge-refund' });
    // Taller enlazado: la tienda ve en qué va su taller; el taller ve de qué tienda es
    for (const s of this.supplierRefs(order)) {
      badges.push({ text: `🧵 ${s.workshopName}: ${this.supplierStatusText(s)}`, cls: s.status === 'CANCELLED' ? 'badge-refund' : s.received ? 'badge-ready' : 'badge-make' });
    }
    const linked = (order as any).linkedStore;
    if (linked) badges.push({ text: `🏪 Pedido de ${linked.storeName} · ${linked.orderCode}`, cls: 'badge-plan' });
    return badges;
  }

  /** Pedidos que la tienda le hizo a sus talleres enlazados por este pedido. */
  supplierRefs(order: Order | null): any[] {
    const refs = (order as any)?.supplierOrders;
    return Array.isArray(refs) ? refs : [];
  }

  /** "En producción · listo ~vie 4 dic, 3:00 p. m." / "✓ Recibido" / "Cancelado por el taller". */
  supplierStatusText(s: any): string {
    if (s.received) return '✓ recibido en la tienda';
    if (s.status === 'CANCELLED') return 'canceló su pedido';
    const label = this.getStatusLabel(s.status);
    const eta = s.estimatedReadyAt ? new Date(s.estimatedReadyAt) : null;
    const when = eta && !isNaN(eta.getTime())
      ? ` · listo ~${eta.toLocaleString('es-CO', { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', timeZone: 'America/Bogota' })}`
      : '';
    return `${label}${when}`;
  }

  /** Recarga el pedido abierto (después de registrar o verificar un pago). */
  /**
   * Copia el enlace público de seguimiento del pedido para compartirlo con el
   * cliente (ahí ve el estado, sus pagos y puede subir comprobantes).
   */
  copyTrackingLink(order: Order): void {
    this.http.get<{ orderCode: string; token: string; store: string }>(`${this.baseUrl}/${order.id}/tracking-link`).subscribe({
      next: ({ orderCode, token, store }) => {
        const url = `${window.location.origin}/marketplace/${store}/pedido/${token}`;
        const done = () => Swal.fire({
          icon: 'success', title: 'Enlace copiado', text: `Seguimiento del pedido ${orderCode}`,
          timer: 1800, showConfirmButton: false, toast: true, position: 'top-end',
        });
        if (navigator.clipboard?.writeText) {
          navigator.clipboard.writeText(url).then(done).catch(() => this.showLinkToCopy(url));
        } else {
          this.showLinkToCopy(url);
        }
      },
      error: (err) => Swal.fire({ icon: 'error', title: 'No se pudo obtener el enlace', text: err?.error?.message || 'Intenta de nuevo.' }),
    });
  }

  /** Sin acceso al portapapeles (p. ej. sitio sin HTTPS): se muestra para copiarlo a mano. */
  private showLinkToCopy(url: string): void {
    Swal.fire({ title: 'Enlace de seguimiento', input: 'text', inputValue: url, confirmButtonText: 'Cerrar' });
  }

  refreshSelectedOrder(): void {
    if (!this.selectedOrder) return;
    const id = this.selectedOrder.id;
    this.http.get<Order>(`${this.baseUrl}/${id}`).subscribe({
      next: (order) => { if (this.selectedOrder?.id === id) this.selectedOrder = order; },
      error: () => {},
    });
    this.loadOrders();
  }

  toggleAgenda(): void {
    this.showAgenda = !this.showAgenda;
    if (this.showAgenda) this.loadAgenda();
  }

  /** Pedidos programados de hoy y los próximos 6 días, agrupados por día. */
  loadAgenda(): void {
    const fmt = (d: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Bogota' }).format(d);
    const from = fmt(new Date());
    const to = fmt(new Date(Date.now() + 6 * 86400000));
    this.http.get<{ data: Order[] }>(`${this.baseUrl}/agenda`, { params: { from, to } }).subscribe({
      next: (res) => {
        const byDay = new Map<string, Order[]>();
        for (const o of res.data || []) {
          const day = fmt(new Date(o.scheduledStart!));
          byDay.set(day, [...(byDay.get(day) || []), o]);
        }
        this.agendaDays = [...byDay.entries()].map(([date, orders]) => ({
          date,
          label: new Date(`${date}T12:00:00`).toLocaleDateString('es-CO', { weekday: 'long', day: 'numeric', month: 'long' }),
          orders,
        }));
      },
      error: () => { this.agendaDays = []; },
    });
  }

  slotTime(o: Order): string {
    const f = (iso: string) => new Date(iso).toLocaleTimeString('es-CO', { hour: 'numeric', minute: '2-digit' });
    return o.scheduledStart ? `${f(o.scheduledStart)}${o.scheduledEnd ? ' – ' + f(o.scheduledEnd) : ''}` : '';
  }

  toggleToManufacture(): void {
    this.showToManufacture = !this.showToManufacture;
    if (this.showToManufacture) this.loadToManufacture();
  }

  loadToManufacture(): void {
    this.http.get<{ data: any[] }>(`${this.baseUrl}/to-manufacture`).subscribe({
      next: (res) => { this.toManufacture = res.data || []; },
      error: () => { this.toManufacture = []; },
    });
  }

  loadQueue(): void {
    this.http.get<{ settings: TimingSettings; orders: QueueInfo[] }>(`${this.baseUrl}/queue`).subscribe({
      next: (res) => {
        this.timingSettings = res.settings || this.timingSettings;
        this.queueInfo = new Map((res.orders || []).map((q) => [q.orderId, q]));
        this.now = Date.now();
      },
      error: () => { /* el kanban funciona igual sin tiempos */ },
    });
  }

  /** Contador de la etapa: tiempo restante o atraso. Null si la etapa no tiene duración. */
  stageTimer(order: Order): { text: string; cls: string } | null {
    const due = this.queueInfo.get(order.id)?.stageDueAt;
    if (!due) return null;
    const diff = Math.round((new Date(due).getTime() - this.now) / 60000);
    if (diff < 0) return { text: `⚠ Atrasado ${this.formatMinutes(-diff)}`, cls: 'timer-late' };
    const expected = this.timingSettings.stageDurations[order.status] || 0;
    const warn = diff <= 10 || (expected > 0 && diff <= expected * 0.2);
    return { text: `⏱ Vence en ${this.formatMinutes(diff)}`, cls: warn ? 'timer-warn' : 'timer-ok' };
  }

  /** Posición y estimados en la cola de producción. */
  queueLabel(order: Order): string | null {
    const q = this.queueInfo.get(order.id);
    if (!q?.estimatedReadyAt) return null;
    const ready = this.formatClock(q.estimatedReadyAt);
    if (order.status === 'CONFIRMED' && !this.needsProduction(order)) return `Alistando · listo ~${ready}`;
    if (order.status === 'CONFIRMED' && q.queuePosition) {
      const start = q.waitMinutes ? ` · inicia ~${this.formatClock(q.estimatedStartAt!)}` : ' · puede iniciar ya';
      return `#${q.queuePosition} en cola${start} · listo ~${ready}`;
    }
    return order.status === 'IN_PRODUCTION' ? `Listo ~${ready}` : null;
  }

  /** Franja de entrega de un pedido programado: "📅 30 sep, 10:00 a. m.–11:00 a. m.". */
  scheduleLabel(order: Order): string | null {
    const q = this.queueInfo.get(order.id);
    if (!q?.scheduledStart) return null;
    const start = new Date(q.scheduledStart);
    const day = start.toLocaleDateString('es-CO', { weekday: 'short', day: 'numeric', month: 'short' });
    const from = start.toLocaleTimeString('es-CO', { hour: 'numeric', minute: '2-digit' });
    const to = q.scheduledEnd ? new Date(q.scheduledEnd).toLocaleTimeString('es-CO', { hour: 'numeric', minute: '2-digit' }) : '';
    return `📅 ${day}, ${from}${to ? '–' + to : ''}`;
  }

  formatMinutes(total: number): string {
    const m = Math.max(0, Math.round(total));
    if (m < 60) return `${m} min`;
    const d = Math.floor(m / 1440);
    const h = Math.floor((m % 1440) / 60);
    const min = m % 60;
    if (d > 0) return `${d} d ${h} h`;
    return min ? `${h} h ${min} min` : `${h} h`;
  }

  /** Hora (y día si no es hoy) en formato local. */
  formatClock(iso: string): string {
    const d = new Date(iso);
    const time = d.toLocaleTimeString('es-CO', { hour: 'numeric', minute: '2-digit' });
    return d.toDateString() === new Date(this.now).toDateString()
      ? time
      : `${d.toLocaleDateString('es-CO', { day: 'numeric', month: 'short' })} ${time}`;
  }

  openTimingModal(event?: Event): void {
    event?.stopPropagation();
    const durations: Record<string, { hours: number | null; minutes: number | null }> = {};
    for (const stage of TIMED_STAGES) {
      const total = this.timingSettings.stageDurations[stage] || 0;
      durations[stage] = total ? { hours: Math.floor(total / 60), minutes: total % 60 } : { hours: null, minutes: null };
    }
    this.timingForm = {
      durations,
      capacity: this.timingSettings.productionCapacity || 1,
      shifts: (this.timingSettings.shifts || []).map((s) => ({ ...s, days: [...s.days] })),
    };
    this.showTimingModal = true;
  }

  // ─── Turnos de producción (solo para estimar las entregas) ───

  addShift(): void {
    const last = this.timingForm.shifts[this.timingForm.shifts.length - 1];
    this.timingForm.shifts.push(last
      ? { name: '', days: [...last.days], start: last.end, end: last.end < '18:00' ? '18:00' : '22:00', people: 1 }
      : { name: 'Mañana', days: [1, 2, 3, 4, 5, 6], start: '08:00', end: '14:00', people: 1 });
  }

  removeShift(i: number): void {
    this.timingForm.shifts.splice(i, 1);
  }

  toggleShiftDay(shift: ProductionShift, day: number): void {
    shift.days = shift.days.includes(day) ? shift.days.filter((d) => d !== day) : [...shift.days, day].sort();
  }

  /** Error del turno para mostrarlo en la fila (null si está bien). */
  shiftError(s: ProductionShift): string | null {
    if (!s.days.length) return 'Elige al menos un día.';
    if (!s.start || !s.end || s.end <= s.start) return 'La hora de fin debe ser después del inicio.';
    if (!(Number(s.people) >= 1)) return 'Indica cuántas personas preparan.';
    return null;
  }

  saveTiming(): void {
    if (this.timingForm.shifts.some((s) => this.shiftError(s))) {
      Swal.fire({ icon: 'warning', title: 'Revisa los turnos', text: 'Hay un turno incompleto: corrígelo o quítalo.' });
      return;
    }
    const stageDurations: Record<string, number> = {};
    for (const stage of TIMED_STAGES) {
      const { hours, minutes } = this.timingForm.durations[stage] || { hours: null, minutes: null };
      const total = (Number(hours) || 0) * 60 + (Number(minutes) || 0);
      if (total > 0) stageDurations[stage] = total;
    }
    this.timingSaving = true;
    this.http.patch<TimingSettings>(`${this.baseUrl}/settings/timing`, {
      stageDurations,
      productionCapacity: Number(this.timingForm.capacity) || 1,
      shifts: this.timingForm.shifts.map((s) => ({
        name: (s.name || '').trim() || undefined,
        days: s.days,
        start: s.start,
        end: s.end,
        people: Math.max(1, Math.round(Number(s.people) || 1)),
      })),
    }).subscribe({
      next: (settings) => {
        this.timingSaving = false;
        this.timingSettings = settings;
        this.showTimingModal = false;
        this.loadQueue();
        Swal.fire({
          icon: 'success',
          title: 'Tiempos guardados',
          text: 'Se aplican a los pedidos desde su próximo cambio de etapa.',
          timer: 2200,
          showConfirmButton: false,
        });
      },
      error: (err) => {
        this.timingSaving = false;
        Swal.fire({ icon: 'error', title: 'No se pudo guardar', text: err?.error?.message || 'Intenta de nuevo.' });
      },
    });
  }

  loadOrders(): void {
    this.loading = true;
    this.http.get<{ data: Order[] }>(this.baseUrl).subscribe({
      next: (res) => {
        this.orders = res.data || [];
        this.loading = false;
        this.loadQueue();
      },
      error: () => { this.loading = false; }
    });
  }

  loadStats(): void {
    this.http.get<OrderStats>(`${this.baseUrl}/stats`).subscribe({
      next: (stats) => { this.stats = stats; },
      error: () => {}
    });
  }

  get filteredOrders(): Order[] {
    if (this.filterStatus === 'all') return this.orders;
    return this.orders.filter(o => o.status === this.filterStatus);
  }

  getStatusLabel(status: string): string {
    const labels: Record<string, string> = {
      DRAFT: 'Borrador', CONFIRMED: 'Confirmado', IN_PRODUCTION: 'En Producción',
      READY: 'Listo', OUT_FOR_DELIVERY: 'En reparto', DELIVERED: 'Entregado', INVOICED: 'Facturado', CANCELLED: 'Cancelado'
    };
    return labels[status] || status;
  }

  getStatusColor(status: string): string {
    const colors: Record<string, string> = {
      DRAFT: '#6b7280', CONFIRMED: '#2563eb', IN_PRODUCTION: '#d97706',
      READY: '#16a34a', OUT_FOR_DELIVERY: '#0284c7', DELIVERED: '#0d9488', INVOICED: '#7c3aed', CANCELLED: '#dc2626'
    };
    return colors[status] || '#6b7280';
  }

  getNextStatus(status: string): string | null {
    const flow: Record<string, string> = {
      DRAFT: 'CONFIRMED', CONFIRMED: 'IN_PRODUCTION', IN_PRODUCTION: 'READY',
      READY: 'OUT_FOR_DELIVERY', OUT_FOR_DELIVERY: 'DELIVERED', DELIVERED: 'INVOICED'
    };
    return flow[status] || null;
  }

  /**
   * El pedido pasa por producción si algo se fabrica (bajo pedido, sin stock)
   * o es un material compuesto de reventa (se prepara). Reventa simple,
   * productos en stock y combos/kits armados solo se alistan.
   * Lo decide el servidor (needsProduction en la cola); sin ese dato, por las líneas.
   */
  needsProduction(order: Order): boolean {
    const q = this.queueInfo.get(order.id);
    if (typeof q?.needsProduction === 'boolean') return q.needsProduction;
    // Material compuesto de reventa: se prepara para el pedido (En producción)
    return ((order.items as any) || []).some((i: any) => Number(i?.toManufacture) > 0 || i?.itemType === 'material_t')
      || Number((order as any).productionLeadMinutes ?? (order as any).productionLeadHours) > 0;
  }

  /** Recoge en la tienda: de Listo pasa directo a Entregado (no hay reparto). */
  nextStatusFor(order: Order): string | null {
    if ((order.fulfillment === 'PICKUP' || order.fulfillment === 'DINE_IN') && order.status === 'READY') return 'DELIVERED';
    // Solo bonos de regalo: no hay nada que preparar ni repartir
    if (this.isGiftOnly(order) && order.status === 'CONFIRMED') return 'DELIVERED';
    // Nada por fabricar: de Confirmado (alistando) directo a Listo
    if (order.status === 'CONFIRMED' && !this.needsProduction(order)) return 'READY';
    return this.getNextStatus(order.status);
  }

  hasGiftCards(order: Order): boolean {
    return ((order.items as any) || []).some((i: any) => i?.itemType === 'gift_card');
  }

  /** Pedido solo de bonos de regalo (se activan al quedar pagado o facturado). */
  isGiftOnly(order: Order): boolean {
    const items: any[] = (order.items as any) || [];
    return items.length > 0 && items.every((i) => i?.itemType === 'gift_card');
  }

  advanceStatus(order: Order): void {
    const next = this.nextStatusFor(order);
    if (!next) return;
    if (this.isShotraManaged(order)) {
      Swal.fire('Entrega con Shotra', 'Este pedido pasa a En reparto y a Entregado automáticamente según el contrato del domiciliario en Shotra.', 'info');
      return;
    }

    // Al salir a reparto, sugerir contratar el domicilio con la extensión de
    // Shotra (configurable en Configuración).
    if (next === 'OUT_FOR_DELIVERY' && this.uiPrefs.getSuggestDeliveryOnDeliver() && this.modules.isOn('delivery')) {
      this.suggestShotraDelivery(order, next);
      return;
    }
    // Facturar: elegir forma de pago (contado o crédito)
    if (next === 'INVOICED') {
      this.askInvoicePayment(order, next);
      return;
    }
    this.applyStatus(order, next);
  }

  paymentLabel(order: Order): string {
    if (!order.paymentType) return '';
    return order.paymentType === 'CREDITO' ? 'Crédito' : `Contado · ${paymentMethodLabel(order.paymentMethod)}`;
  }

  /** Forma de pago al facturar. A crédito valida cupo y mora en el backend. */
  private askInvoicePayment(order: Order, next: string): void {
    const open = (credit: CreditEligibility | null) => {
      const money = (v: number) => this.formatCurrency(v);
      const total = Number(order.total) || 0;
      const creditOk = !!credit?.eligible && total <= (credit?.available || 0) + 0.005;
      // El cliente lo pidió a crédito en el MarketPlace: se preselecciona
      const preferCredit = creditOk && order.requestedPaymentType === 'CREDITO';
      const creditReason = !order.customerId
        ? 'El pedido no tiene un cliente registrado (compra de invitado).'
        : !credit ? 'No se pudo consultar el crédito del cliente.'
        : !credit.eligible ? credit.reason
        : total > credit.available ? `Cupo insuficiente: disponible ${money(credit.available)}.` : '';
      const methods = PAYMENT_METHODS.map((m) => `<option value="${m.value}">${m.label}</option>`).join('');
      Swal.fire({
        title: `Facturar ${order.orderCode}`,
        width: 520,
        html: `
          <div class="invoice-pay">
            <p class="ip-total">Total a facturar <strong>${money(total)}</strong></p>
            ${order.requestedPaymentType === 'CREDITO' ? '<p class="ip-requested">El cliente pidió este pedido <strong>a crédito</strong> desde el MarketPlace.</p>' : ''}
            <label class="ip-option"><input type="radio" name="ip-type" value="CONTADO" ${preferCredit ? '' : 'checked'}> <span><strong>Contado</strong> — medio de pago:
              <select id="ip-method" class="swal2-select ip-select">${methods}</select></span></label>
            <label class="ip-option ${creditOk ? '' : 'disabled'}"><input type="radio" name="ip-type" value="CREDITO" ${creditOk ? '' : 'disabled'} ${preferCredit ? 'checked' : ''}> <span><strong>Crédito</strong>${
              credit && credit.approvedLimit > 0
                ? ` — ${credit.termDays} días · disponible ${money(credit.available)}`
                : ''
            }${creditOk ? '' : `<small>${creditReason}</small>`}</span></label>
          </div>`,
        showCancelButton: true,
        confirmButtonText: 'Facturar',
        cancelButtonText: 'Cancelar',
        confirmButtonColor: '#0066CC',
        preConfirm: () => {
          const type = (document.querySelector('input[name="ip-type"]:checked') as HTMLInputElement)?.value || 'CONTADO';
          const method = (document.getElementById('ip-method') as HTMLSelectElement)?.value || 'EFECTIVO';
          return { paymentType: type, paymentMethod: type === 'CONTADO' ? method : undefined };
        },
      }).then((res) => {
        if (res.isConfirmed && res.value) this.applyStatus(order, next, res.value);
      });
    };

    if (!order.customerId) {
      open(null);
      return;
    }
    this.creditService.eligibility(order.customerId).subscribe({
      next: (info) => open(info),
      error: () => open(null),
    });
  }

  /** Sugerencia de Shotra con instrucciones y "No volver a mostrar". */
  private suggestShotraDelivery(order: Order, next: string): void {
    let dontShowAgain = false;
    const esc = (v: any) => String(v ?? '').replace(/[&<>"']/g, (c) => (
      { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' } as Record<string, string>
    )[c]);
    const icon = (name: string) =>
      `<svg viewBox="0 0 16 16" width="18" height="18" aria-hidden="true"><use xlink:href="./assets/icons/bootstrap-icons.svg#${name}"></use></svg>`;
    const itemsCount = (order.items || []).reduce((n, i) => n + Number(i.quantity || 0), 0);
    const steps = [
      { icon: 'truck', title: 'Pide el domicilio', text: 'Se abre Shotra con la solicitud ya diligenciada con los datos de este pedido.' },
      { icon: 'geo-alt-fill', title: 'Marca la recogida', text: 'Elige el tipo de entrega y marca 📍 tu ubicación como punto de recogida.' },
      { icon: 'megaphone', title: 'Publica', text: 'Los domiciliarios cercanos te envían sus ofertas.' },
      { icon: 'chat-dots', title: 'Acepta y coordina', text: 'Acepta la oferta que prefieras y coordina por el chat.' },
      { icon: 'check2-circle', title: 'Cierra la entrega', text: 'Cierra el trabajo en Shotra y marca aquí el pedido como Entregado.' },
    ];

    Swal.fire({
      width: 620,
      showCloseButton: true,
      customClass: {
        popup: 'shotra-suggest-popup',
        actions: 'shotra-suggest-actions',
        confirmButton: 'shotra-btn shotra-btn-primary',
        denyButton: 'shotra-btn shotra-btn-secondary',
        cancelButton: 'shotra-btn shotra-btn-ghost',
      },
      buttonsStyling: false,
      html: `
        <div class="shotra-suggest">
          <div class="ss-header">
            <img src="assets/img/logo_shotra.png" alt="Shotra" class="ss-logo">
            <div>
              <h3 class="ss-title">¿Necesitas un domiciliario?</h3>
              <p class="ss-subtitle">Contrata la entrega con <strong>Domicilios (Shotra)</strong> sin salir de InOut.</p>
            </div>
          </div>

          <div class="ss-order">
            <div class="ss-order-code">${icon('box-seam')} <span>${esc(order.orderCode)}</span></div>
            <div class="ss-order-grid">
              <div><span class="ss-label">${icon('person-fill')} Cliente</span><span class="ss-value">${esc(order.customerName || 'Sin nombre')}</span></div>
              <div><span class="ss-label">${icon('cash-coin')} Valor</span><span class="ss-value">${esc(this.formatCurrency(order.total))}</span></div>
              <div><span class="ss-label">${icon('tag-fill')} Productos</span><span class="ss-value">${itemsCount} und.</span></div>
              <div class="ss-wide"><span class="ss-label">${icon('geo-alt-fill')} Entrega</span><span class="ss-value">${order.customerAddress ? esc(order.customerAddress) : '<em>Sin dirección: el domiciliario la coordina con el cliente</em>'}</span></div>
            </div>
          </div>

          <p class="ss-section">Cómo funciona</p>
          <ol class="ss-steps">
            ${steps.map((st, i) => `
              <li class="ss-step">
                <span class="ss-step-num">${i + 1}</span>
                <span class="ss-step-icon">${icon(st.icon)}</span>
                <span class="ss-step-text"><strong>${st.title}</strong>${st.text}</span>
              </li>`).join('')}
          </ol>

          <p class="ss-tip">${icon('truck')}<span>También puedes abrir Shotra cuando quieras con el botón <strong>Domicilios</strong>, abajo a la derecha.</span></p>

          <label class="ss-dont-show">
            <input type="checkbox" id="swal-dont-show-delivery">
            <span>No volver a mostrar esta sugerencia <em>(se reactiva en Configuración)</em></span>
          </label>
        </div>`,
      showCancelButton: true,
      showDenyButton: true,
      confirmButtonText: '🛵 Pedir domicilio con Shotra',
      denyButtonText: '✓ Ya se entregó',
      cancelButtonText: 'Cancelar',
      willClose: () => {
        const box = document.getElementById('swal-dont-show-delivery') as HTMLInputElement | null;
        dontShowAgain = !!box?.checked;
      },
    }).then((result) => {
      if (dontShowAgain) this.uiPrefs.setSuggestDeliveryOnDeliver(false);

      if (result.isConfirmed) {
        // El pedido sigue en Listo hasta que realmente se entregue.
        this.selectedOrder = null;
        this.deliveryLauncher.openNewRequest(this.buildDeliveryPrefill(order));
      } else if (result.isDenied) {
        this.applyStatus(order, next);
      }
    });
  }

  /** Solicitud de domicilio precargada con los datos del pedido. */
  private buildDeliveryPrefill(order: Order) {
    const items = (order.items || []).map((i) => `${i.quantity} x ${i.productName}`).join(', ');
    const map = this.deliveryMapsLink(order);
    const fee = Number(order.deliveryFee) || 0;
    const zone = order.fulfillment === 'DELIVERY' ? order.deliveryZone || '' : '';
    const lines = [
      `Entrega del pedido ${order.orderCode}${zone ? ` · Zona: ${zone}` : ''}.`,
      `Cliente: ${order.customerName || 'Sin nombre'}${order.customerPhone ? ` · Tel. ${order.customerPhone}` : ''}.`,
      items ? `Productos: ${items}.` : '',
      fee > 0
        ? `Valor del pedido: ${this.formatCurrency(order.total)}, incluye el domicilio de ${this.formatCurrency(fee)} (valor mínimo del domicilio).`
        : `Valor del pedido: ${this.formatCurrency(order.total)} (pago contra entrega).`,
      order.customerAddress ? `Dirección: ${order.customerAddress}.` : '',
      map ? `Ubicación exacta del cliente: ${map}` : '',
      order.notes ? `Notas del cliente: ${order.notes}` : '',
    ].filter(Boolean);
    const lat = Number(order.deliveryLatitude);
    const lng = Number(order.deliveryLongitude);
    const hasGps = order.deliveryLatitude != null && order.deliveryLongitude != null && Number.isFinite(lat) && Number.isFinite(lng);
    return {
      title: `Entregar pedido ${order.orderCode}${zone ? ` · ${zone}` : ''}`,
      description: lines.join('\n'),
      address: [order.customerAddress, zone && zone !== 'Otra zona' ? zone : ''].filter(Boolean).join(', ') || undefined,
      orderId: order.id,
      // El valor que pagó el cliente es el mínimo con el que se publica el domicilio
      ...(fee > 0 ? { budget: fee } : {}),
      // La ubicación exacta del cliente (si la compartió) es el destino en el mapa
      ...(hasGps ? { latitude: lat, longitude: lng } : {}),
    };
  }

  private applyStatus(order: Order, next: string, extra: Record<string, any> = {}): void {
    this.http.patch<any>(`${this.baseUrl}/${order.id}/status`, { status: next, ...extra }).subscribe({
      next: (res) => {
        Swal.fire({ icon: 'success', title: 'Estado actualizado', text: `Pedido avanzó a: ${this.getStatusLabel(next)}`, timer: 1500, showConfirmButton: false });
        // Facturado: burbuja con la ganancia del pedido (con sonido)
        if (next === 'INVOICED') this.profitBubble.show(res?.profit, `el pedido ${order.orderCode}`);
        this.loadOrders();
        this.loadStats();
        // Entregar un pedido descuenta stock real del producto: refrescar
        // el badge de alertas (sidebar) sin esperar a recargar la página.
        this.stockAlertsService.refreshAlerts();
      },
      error: (err) => {
        const msg = err.error?.message || 'No se pudo actualizar el estado';
        // Al confirmar, el backend rechaza si no hay stock disponible y lista
        // cada producto con su disponible/solicitado.
        const sinStock = msg.includes('insuficiente');
        Swal.fire({
          icon: sinStock ? 'warning' : 'error',
          title: sinStock ? 'No se puede confirmar: stock insuficiente' : 'Error',
          text: msg,
        });
      }
    });
  }

  /** Enlace a Google Maps con la ubicación exacta que capturó el comprador. */
  deliveryMapsLink(order: Order): string | null {
    const lat = Number(order.deliveryLatitude);
    const lng = Number(order.deliveryLongitude);
    if (order.deliveryLatitude == null || order.deliveryLongitude == null || !Number.isFinite(lat) || !Number.isFinite(lng)) return null;
    return `https://www.google.com/maps?q=${lat},${lng}`;
  }

  canCancel(order: Order): boolean {
    return order.status !== 'INVOICED' && order.status !== 'CANCELLED';
  }

  /** Cancela con confirmación y motivo obligatorio (queda guardado en el pedido). */
  cancelOrder(order: Order): void {
    const stockNote = order.status === 'DELIVERED'
      ? 'El stock entregado se devolverá al inventario.'
      : order.status !== 'DRAFT'
        ? 'Se liberará el stock reservado por este pedido.'
        : '';

    Swal.fire({
      title: `¿Cancelar pedido ${order.orderCode}?`,
      html: `Cliente: <b>${order.customerName || 'Sin cliente'}</b><br>Esta acción no se puede deshacer.` +
        (stockNote ? `<br><small>${stockNote}</small>` : ''),
      icon: 'warning',
      input: 'textarea',
      inputLabel: 'Motivo de la cancelación',
      inputPlaceholder: 'Ej.: el cliente desistió de la compra',
      inputAttributes: { maxlength: '500' },
      showCancelButton: true,
      confirmButtonText: 'Sí, cancelar pedido',
      cancelButtonText: 'No, volver',
      confirmButtonColor: '#dc3545',
      inputValidator: (value) => {
        const reason = (value || '').trim();
        if (reason.length < 5) return 'Escribe el motivo de la cancelación (mínimo 5 caracteres)';
        return null;
      }
    }).then((result) => {
      if (!result.isConfirmed) return;
      const reason = String(result.value || '').trim();
      this.http.patch<any>(`${this.baseUrl}/${order.id}/status`, { status: 'CANCELLED', reason }).subscribe({
        next: () => {
          Swal.fire({ icon: 'success', title: 'Pedido cancelado', text: `${order.orderCode} fue cancelado.`, timer: 1500, showConfirmButton: false });
          if (this.selectedOrder?.id === order.id) this.selectedOrder = null;
          this.loadOrders();
          this.loadStats();
          this.stockAlertsService.refreshAlerts();
        },
        error: (err) => { Swal.fire('Error', err.error?.message || 'No se pudo cancelar', 'error'); }
      });
    });
  }

  deleteOrder(order: Order): void {
    Swal.fire({
      title: '¿Eliminar pedido?',
      text: 'Esta acción no se puede deshacer',
      icon: 'warning',
      showCancelButton: true,
      confirmButtonText: 'Eliminar',
      confirmButtonColor: '#dc2626'
    }).then((result) => {
      if (result.isConfirmed) {
        this.http.delete(`${this.baseUrl}/${order.id}`).subscribe({
          next: () => { this.loadOrders(); this.loadStats(); },
          error: (err) => { Swal.fire('Error', err.error?.message || 'No se pudo eliminar', 'error'); }
        });
      }
    });
  }

  selectOrder(order: Order): void {
    this.selectedOrder = order;
  }

  viewOrder(order: Order): void {
    this.selectedOrder = order;
  }

  closeOrderDetail(): void {
    this.selectedOrder = null;
  }

  /** Formato de pesos de los pedidos: "$2.362.200". */
  /** Ítems para mostrar: cada combo en una sola línea con lo que incluye. */
  displayLines(order: Order): DisplayLine[] {
    return groupComboLines(order?.items);
  }

  /** «IVA (19%)» con el porcentaje que quedó guardado en el pedido. */
  readonly taxLabelFor = taxLabelFor;

  formatCurrency(value: number): string {
    return formatCop(value);
  }

  formatDate(date: string): string {
    if (!date) return '-';
    return new Date(date).toLocaleDateString('es-CO', { day: '2-digit', month: 'short', year: 'numeric' });
  }

  // Kanban helpers
  getOrdersByStatus(status: string): Order[] {
    return this.orders.filter(o => o.status === status);
  }

  getCompletedOrders(): Order[] {
    return this.orders.filter(o => o.status === 'INVOICED' || o.status === 'CANCELLED');
  }

  kanbanStatuses = ['DRAFT', 'CONFIRMED', 'IN_PRODUCTION', 'READY', 'OUT_FOR_DELIVERY', 'DELIVERED'];

  /** Pedido que el cliente recoge: de Listo a Entregado sin pasar por reparto. */
  deliverWithoutShipping(order: Order): void {
    Swal.fire({
      icon: 'question',
      title: 'Entregar sin reparto',
      text: `¿El cliente recogió el pedido ${order.orderCode}? Se marcará como Entregado.`,
      showCancelButton: true,
      confirmButtonText: 'Sí, entregado',
      cancelButtonText: 'Cancelar',
    }).then((r) => r.isConfirmed && this.applyStatus(order, 'DELIVERED'));
  }
  showHistory = true;
  showKanban = true;

  // Modal methods
  openCreateModal(): void {
    this.showCreateModal = true;
  }

  onOrderCreated(): void {
    this.showCreateModal = false;
    this.loadOrders();
    this.loadStats();
    Swal.fire({ icon: 'success', title: 'Pedido creado', text: 'El pedido se ha creado exitosamente', timer: 1500, showConfirmButton: false });
  }

  onFormCancelled(): void {
    this.showCreateModal = false;
  }

  // PDF Invoice generation
  generateInvoicePdf(order: Order): void {
    if (!order.items || order.items.length === 0) {
      Swal.fire({ icon: 'warning', title: 'Sin items', text: 'El pedido no tiene items para facturar' });
      return;
    }
    this.invoiceService.generateOrderInvoice(order);
    Swal.fire({ icon: 'success', title: 'PDF Generado', text: `Factura del pedido ${order.orderCode} descargada`, timer: 1500, showConfirmButton: false });
  }

  // Comanda / Orden de pedido para producción
  generateOrderTicket(order: Order): void {
    this.documentsService.generateOrderTicket({
      orderCode: order.orderCode,
      customerName: order.customerName || 'Sin cliente',
      date: order.createdAt,
      deliveryDate: order.deliveryDate,
      items: documentLines(order.items).map(item => ({ productName: item.productName, quantity: item.quantity })),
      notes: order.notes,
      status: this.getStatusLabel(order.status)
    });
  }

  // Remisión / Nota de entrega
  generateDeliveryNote(order: Order): void {
    this.documentsService.generateDeliveryNote({
      orderCode: order.orderCode,
      customerName: order.customerName || 'Sin cliente',
      date: new Date().toISOString(),
      items: documentLines(order.items),
      subtotal: order.subtotal,
      tax: order.tax,
      total: order.total
    });
  }

  // Cotización (pedido en borrador)
  generateQuote(order: Order): void {
    // Obtener días de vigencia del parámetro configurado
    this.http.get<any>(`${environment.apiUrl}/business-params`).subscribe({
      next: (params) => {
        const days = params.DIAS_VIGENCIA_COTIZACION || 15;
        this.buildAndGenerateQuote(order, days);
      },
      error: () => {
        this.buildAndGenerateQuote(order, 15);
      }
    });
  }

  private buildAndGenerateQuote(order: Order, validityDays: number): void {
    const validUntil = new Date();
    validUntil.setDate(validUntil.getDate() + validityDays);
    this.documentsService.generateQuote({
      quoteNumber: order.orderCode,
      customerName: order.customerName || 'Sin cliente',
      date: order.createdAt,
      validUntil: validUntil.toISOString(),
      items: documentLines(order.items),
      subtotal: order.subtotal,
      tax: order.tax,
      discount: order.discount,
      total: order.total,
      notes: order.notes || undefined
    });
  }
}
