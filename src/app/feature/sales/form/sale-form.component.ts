import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { PointsPipe } from '../../../shared/pipes/points.pipe';
import { Component, ElementRef, EventEmitter, HostListener, Input, Output, OnDestroy, OnInit, ViewChild, inject } from '@angular/core';
import { Seller, SellersService } from '../../../shared/services/sellers.service';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { CustomersService } from '../../../shared/services/customers.service';
import { TaxService, taxOn } from '../../../shared/services/tax.service';
import { ProductsService, SellableItem } from '../../../shared/services/products.service';
import { SalesService, CreateSaleDto } from '../../../shared/services/sales.service';
import { StockService } from '../../../shared/services/stock.service';
import { StockAlertsService } from '../../../shared/services/stock-alerts.service';
import { CompositionService } from '../../../shared/services/composition.service';
import { Customer } from '../../../shared/model/customer.model';
import { CreditService, CreditEligibility, PaymentType } from '../../../shared/services/credit.service';
import { CustomerPoints, LoyaltyService, LoyaltySettings, previewEarned } from '../../../shared/services/loyalty.service';
import { WithholdingConcept, WithholdingsService, previewWithholdings } from '../../../shared/services/withholdings.service';
import { PromotionsService } from '../../../shared/services/promotions.service';
import { ProfitBubbleService } from '../../../shared/services/profit-bubble.service';
import { forkJoin, of } from 'rxjs';
import { catchError, switchMap } from 'rxjs/operators';
import { customerHint, leadToCustomer, mergeCustomers, promptQuickCustomer } from '../../../shared/utils/quick-customer';
import { localDay } from '../../../shared/utils/daily-sales-xlsx';
import Swal from 'sweetalert2';
import { BarcodeRow, BarcodesService, normalizeBarcode } from '../../../shared/services/barcodes.service';
import { BarcodeScanner } from '../../../shared/utils/barcode-scanner';
import { ReceiptService } from '../../../shared/services/receipt.service';
import { BusinessModulesService } from '../../../shared/services/business-modules.service';
import { amountMatches, readPaymentProof } from '../../../shared/utils/payment-proof-ocr';
import { PaymentReferencesService } from '../../../shared/services/payment-references.service';
import { firstValueFrom } from 'rxjs';
import { CashService, MethodOption, methodOptions } from '../../../shared/services/cash.service';
import { LotOptions, LotsService, MaterialLot, formatLotDate, lotLabel } from '../../../shared/services/lots.service';

interface OrderItem {
  id: string;
  productId: string;
  itemType: SellableItem['itemType'];
  product: string;
  quantity: number;
  unitPrice: number;
  total: number;
  /** Precio normal, si se aplicó una promoción o la lista del cliente. */
  listPrice?: number;
  promotionName?: string;
  /** Lista de precios o descuento del cliente con que se cotizó (ej. «Mayoristas · desde 12»). */
  priceListLabel?: string;
  /** Precio que sugirió InOut; si el usuario escribió otro, no se vuelve a cotizar. */
  suggestedPrice?: number;
  /** Lote elegido a mano (material de reventa); null = el que vence primero. */
  lotId?: string | null;
}

interface OrderForm {
  customerName: string;
  /** userId del cliente en Authoriza (necesario para crédito). */
  customerId: string;
  items: OrderItem[];
  subtotal: number;
  tax: number;
  total: number;
}

type Product = SellableItem;

@Component({
  selector: 'app-sale-form',
  standalone: true,
  imports: [PointsPipe, CommonModule, FormsModule],
  templateUrl: './sale-form.component.html',
  styleUrls: ['./sale-form.component.css']
})
export class SaleFormComponent implements OnInit, OnDestroy {
  @Input() isModal = false;
  @Output() saleCreated = new EventEmitter<void>();
  @Output() formCancelled = new EventEmitter<void>();
  
  loading = false;
  showCustomerDropdown = false;

  /** Días hacia atrás que se puede fechar una venta (el backend valida lo mismo). */
  static readonly MAX_BACKDATE_DAYS = 60;
  /** Fecha de la venta (AAAA-MM-DD, día local): hoy, o un día anterior si se registra tarde. */
  saleDate = localDay(new Date());
  /** Hora que muestra la etiqueta de la fecha (la venta queda con la hora en que se registra). */
  now = new Date();
  private clock = setInterval(() => (this.now = new Date()), 30000);

  /** Etiqueta junto al cliente: «Hoy, 6 nov · 3:45 p. m.» o el día escogido. */
  get saleWhenLabel(): string {
    if (!this.saleDate) return 'Sin fecha';
    const [y, m, d] = this.saleDate.split('-').map(Number);
    const day = new Date(y, m - 1, d);
    const short = day.toLocaleDateString('es-CO', { day: 'numeric', month: 'short' }).replace('.', '');
    if (!this.isBackdated) return `Hoy, ${short} · ${this.now.toLocaleTimeString('es-CO', { hour: 'numeric', minute: '2-digit' })}`;
    return day.toLocaleDateString('es-CO', { weekday: 'short', day: 'numeric', month: 'short', year: y === new Date().getFullYear() ? undefined : 'numeric' }).replace(/\./g, '');
  }

  /** Abre el calendario del campo de fecha (oculto detrás de la etiqueta). */
  openDatePicker(input: HTMLInputElement): void {
    try {
      (input as any).showPicker();
    } catch {
      input.focus();
      input.click();
    }
  }

  ngOnDestroy(): void {
    clearInterval(this.clock);
  }
  get maxSaleDate(): string { return localDay(new Date()); }
  get minSaleDate(): string {
    const d = new Date();
    d.setDate(d.getDate() - SaleFormComponent.MAX_BACKDATE_DAYS);
    return localDay(d);
  }
  /** La venta no es de hoy (se muestra un aviso). */
  get isBackdated(): boolean { return !!this.saleDate && this.saleDate < this.maxSaleDate; }
  get saleDateValid(): boolean { return !!this.saleDate && this.saleDate >= this.minSaleDate && this.saleDate <= this.maxSaleDate; }
  showProductDropdown = false;
  /** Tabla de búsqueda de artículos (F12): todos los resultados del buscador. */
  showProductPicker = false;
  /** Fila resaltada en la tabla (teclado / mouse). */
  pickerIndex = 0;
  @ViewChild('productInput') private productInput?: ElementRef<HTMLInputElement>;
  @ViewChild('quantityInput') private quantityInput?: ElementRef<HTMLInputElement>;
  @ViewChild('pickerSearch') private pickerSearch?: ElementRef<HTMLInputElement>;
  @ViewChild('pickerWrap') private pickerWrap?: ElementRef<HTMLElement>;
  customerSearchTerm = '';
  productSearchTerm = '';
  
  // Forma de pago
  /** Medios configurados en Configuración → Medios de pago (o los tipos base). */
  paymentMethods: MethodOption[] = methodOptions(null);
  /** Medio elegido (id configurado o tipo base); paymentMethod guarda su tipo. */
  paymentKey = 'EFECTIVO';
  private readonly cash = inject(CashService);
  /** null: aún no se sabe; false: no hay caja abierta (la venta no queda en ningún cierre). */
  cashOpen: boolean | null = null;

  selectMethod(m: MethodOption): void {
    this.paymentKey = m.key;
    this.paymentMethod = m.kind;
  }

  private option(key: string): MethodOption | undefined {
    return this.paymentMethods.find((m) => m.key === key);
  }

  /** Algún medio elegido pide el n° de aprobación (y aún no está escrito). */
  get referenceRequired(): boolean {
    if (this.paymentType !== 'CONTADO') return false;
    const keys = this.splitOn ? this.splitParts.map((p) => p.key) : [this.paymentKey];
    return keys.some((k) => this.option(k)?.requiresReference);
  }

  /** Medios de pago activos y si hay caja abierta. El formulario vive montado: se vuelve a pedir al abrir cada venta. */
  loadPaymentSetup(): void {
    this.cash.listMethods().subscribe({
      next: (list) => {
        this.paymentMethods = methodOptions(list);
        // El medio por defecto: el primer efectivo activo, o el primero de la lista
        const first = this.paymentMethods.find((m) => m.kind === 'EFECTIVO') || this.paymentMethods[0];
        if (first && !this.option(this.paymentKey)) this.selectMethod(first);
      },
      error: () => (this.paymentMethods = methodOptions(null)),
    });
    this.cash.current().subscribe({ next: (c) => (this.cashOpen = !!c.session), error: () => (this.cashOpen = null) });
  }
  /** Volante del datáfono / comprobante (opcional) de un pago de contado no en efectivo. */
  proofFile: File | null = null;
  proofReference = '';
  get needsProof(): boolean {
    if (this.paymentType !== 'CONTADO' || this.payTotal <= 0) return false;
    return this.splitOn ? this.splitParts.some((p) => p.method !== 'EFECTIVO') : this.paymentMethod !== 'EFECTIVO';
  }

  // ── Puntos de fidelización del cliente ──
  private readonly loyalty = inject(LoyaltyService);
  private readonly lotsService = inject(LotsService);

  /** Lotes de cada línea de material (por id de la línea). */
  lotInfo: Record<string, { key: string; data?: LotOptions }> = {};

  /** Consulta los lotes de las líneas de material nuevas o con otra cantidad. */
  private refreshLots(): void {
    if (!this.lotsOn) { this.lotInfo = {}; return; }
    const ids = new Set(this.orderData.items.map((i) => i.id));
    for (const id of Object.keys(this.lotInfo)) if (!ids.has(id)) delete this.lotInfo[id];
    for (const item of this.orderData.items) {
      if (item.itemType !== 'material') continue;
      if (item.lotId === undefined) item.lotId = null;
      const key = `${item.productId}:${item.quantity}`;
      const cur = this.lotInfo[item.id];
      if (cur?.key === key) continue;
      this.lotInfo[item.id] = { key, data: cur?.data };
      this.lotsService.options(item.productId, Number(item.quantity) || 1).subscribe({
        next: (d) => {
          if (this.lotInfo[item.id]?.key !== key) return;
          this.lotInfo[item.id] = { key, data: d };
          if (item.lotId && !d.lots.some((l) => l.id === item.lotId && !l.expired)) item.lotId = null;
        },
        error: () => { if (this.lotInfo[item.id]?.key === key) this.lotInfo[item.id] = { key }; },
      });
    }
  }

  /** Lo que tomaría la venta sin elegir lote. */
  fefoText(item: OrderItem): string {
    const picks = this.lotInfo[item.id]?.data?.fefo || [];
    const lots = picks.filter((p) => p.lotId);
    if (!lots.length) return 'sin lote';
    const first = lots[0];
    const text = lotLabel(first) + (first.code && first.expiration ? ` · vence ${formatLotDate(first.expiration)}` : '');
    return lots.length > 1 ? `${text} y ${lots.length - 1} lote(s) más` : text;
  }

  lotOptionText(l: MaterialLot): string {
    return `${lotLabel(l)}${l.code && l.expiration ? ` · vence ${formatLotDate(l.expiration)}` : ''} · quedan ${l.remaining}${l.expired ? ' · VENCIDO' : ''}`;
  }
  loyaltySettings: LoyaltySettings | null = null;
  points: CustomerPoints | null = null;
  redeemOn = false;
  redeemPoints: number | null = null;

  /** Máximo de puntos que se pueden usar en esta venta. */
  get maxRedeem(): number {
    const p = this.points;
    if (!p?.enabled || !p.canRedeem) return 0;
    return Math.max(0, Math.min(p.balance, Math.floor((Number(this.orderData.total) || 0) / p.pointValue)));
  }

  get redeemActive(): boolean {
    return this.paymentType === 'CONTADO' && this.redeemOn && Number(this.redeemPoints) > 0;
  }

  get redeemValue(): number {
    return this.redeemActive && this.points ? Math.round(Number(this.redeemPoints) * this.points.pointValue * 100) / 100 : 0;
  }

  /** Error de los puntos a redimir, o null. */
  get redeemError(): string | null {
    if (!this.redeemOn || this.paymentType !== 'CONTADO' || !this.points) return null;
    const n = Number(this.redeemPoints);
    if (!Number.isInteger(n) || n <= 0) return 'Escribe cuántos puntos usa.';
    if (n < this.points.minRedeem) return `Se pueden redimir desde ${this.points.minRedeem} puntos.`;
    if (n > this.maxRedeem) return `El máximo en esta venta es ${this.maxRedeem} puntos.`;
    return null;
  }

  /** Lo que se paga con dinero (el total menos lo pagado con puntos y lo que retiene el cliente). */
  get payTotal(): number {
    return Math.max(0, Math.round(((Number(this.orderData.total) || 0) - this.redeemValue - this.withheld) * 100) / 100);
  }

  // --- Retenciones que practica el cliente (solo de contado) ---
  private readonly withholdingsApi = inject(WithholdingsService);
  whConcepts: WithholdingConcept[] = [];
  whSelected = new Set<string>();
  get withholdingsOn(): boolean { return this.bm.isOn('withholdings'); }

  private loadWithholdings(): void {
    this.withholdingsApi.list().subscribe({
      next: (r) => { this.whConcepts = r.concepts.filter((c) => c.active && c.appliesTo !== 'COMPRAS' && !c.problem); },
      error: () => undefined,
    });
  }

  get whPreview() {
    if (!this.withholdingsOn || this.paymentType !== 'CONTADO' || !this.whSelected.size) return [];
    const tax = Number(this.orderData.tax) || 0;
    return previewWithholdings(this.whConcepts.filter((c) => this.whSelected.has(c.id)), { taxable: (Number(this.orderData.total) || 0) - tax, tax });
  }

  get withheld(): number { return Math.round(this.whPreview.reduce((s, w) => s + w.amount, 0) * 100) / 100; }
  whAmount(id: string): number | null { return this.whPreview.find((w) => w.conceptId === id)?.amount ?? null; }

  toggleWithholding(c: WithholdingConcept): void {
    if (this.whSelected.has(c.id)) this.whSelected.delete(c.id);
    else {
      this.whConcepts.filter((x) => x.type === c.type).forEach((x) => this.whSelected.delete(x.id));
      this.whSelected.add(c.id);
    }
    this.whSelected = new Set(this.whSelected);
  }

  /** Puntos que ganaría el cliente con esta venta. */
  get earnPreview(): number {
    return this.orderData.customerId ? previewEarned(this.payTotal, this.loyaltySettings) : 0;
  }

  private loadPoints(): void {
    this.points = null;
    this.redeemOn = false;
    this.redeemPoints = null;
    const id = this.orderData.customerId;
    if (!id || !this.loyaltySettings?.enabled) return;
    this.loyalty.customer(id).subscribe({
      next: (p) => { if (this.orderData.customerId === id) this.points = p; },
      error: () => (this.points = null),
    });
  }

  toggleRedeem(on: boolean): void {
    this.redeemOn = on;
    this.redeemPoints = on ? this.maxRedeem || null : null;
    if (this.splitOn) this.stopSplit();
  }

  useMaxPoints(): void {
    this.redeemPoints = this.maxRedeem || null;
    if (this.splitOn) this.stopSplit();
  }

  // ── Pago dividido (ej. una parte en efectivo y otra por transferencia) ──
  splitOn = false;
  splitParts: { key: string; method: string; amount: number | null }[] = [];

  startSplit(): void {
    const total = this.payTotal;
    const cash = this.paymentMethods.find((m) => m.kind === 'EFECTIVO') || this.paymentMethods[0];
    const current = this.option(this.paymentKey);
    const other = current && current.key !== cash.key ? current : this.paymentMethods.find((m) => m.key !== cash.key) || cash;
    this.splitParts = [{ key: cash.key, method: cash.kind, amount: null }, { key: other.key, method: other.kind, amount: total || null }];
    this.splitOn = true;
  }

  setPartMethod(part: { key: string; method: string }, key: string): void {
    part.key = key;
    part.method = this.option(key)?.kind || key;
  }

  stopSplit(): void {
    this.splitOn = false;
    this.splitParts = [];
  }

  addSplit(): void {
    const used = new Set(this.splitParts.map((p) => p.key));
    const next = this.paymentMethods.find((m) => !used.has(m.key)) || this.paymentMethods[this.paymentMethods.length - 1];
    this.splitParts.push({ key: next.key, method: next.kind, amount: this.splitDiff > 0 ? this.splitDiff : null });
  }

  removeSplit(i: number): void {
    this.splitParts.splice(i, 1);
  }

  /** Al escribir un valor, el último medio se completa con lo que falta. */
  onSplitAmount(i: number): void {
    const last = this.splitParts.length - 1;
    if (i === last) return;
    const others = this.splitParts.slice(0, last).reduce((s, p) => s + (Number(p.amount) || 0), 0);
    const rest = Math.round((this.payTotal - others) * 100) / 100;
    this.splitParts[last].amount = rest > 0 ? rest : null;
  }

  /** Lo que falta (+) o sobra (−) para el total. */
  get splitDiff(): number {
    const sum = this.splitParts.reduce((s, p) => s + (Number(p.amount) || 0), 0);
    const d = Math.round((this.payTotal - sum) * 100) / 100;
    return Math.abs(d) < 1 ? 0 : d;
  }

  get splitValid(): boolean {
    return this.splitParts.length >= 2 && this.splitParts.every((p) => Number(p.amount) > 0)
      && new Set(this.splitParts.map((p) => p.key)).size === this.splitParts.length && this.splitDiff === 0;
  }

  onProofFile(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0] || null;
    input.value = '';
    if (!file) return;
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 5 * 1024 * 1024) {
      Swal.fire('Foto no válida', 'El volante debe ser una foto JPG, PNG o WEBP de máximo 5 MB.', 'warning');
      return;
    }
    this.proofFile = file;
    this.readProof(file);
  }

  /** Lectura del comprobante (OCR): estado y aviso para mostrar. */
  proofReading = false;
  proofNote = '';
  /** Valores en pesos que leyó el OCR en el volante. */
  proofAmounts: number[] = [];

  /**
   * Valores que puede tener el volante: el total de la venta o, con pago
   * dividido, el de cada parte que no es en efectivo (o la suma de ellas).
   */
  get proofExpected(): number[] {
    const total = this.payTotal;
    if (!this.splitOn) return [total];
    const parts = this.splitParts.filter((p) => p.method !== 'EFECTIVO').map((p) => Number(p.amount) || 0);
    return [...parts, parts.reduce((s, a) => s + a, 0)];
  }

  /** El volante dice otro valor: "dice $X y el pago es de $Y", o null si coincide. */
  get proofAmountMismatch(): string | null {
    if (!this.proofFile || amountMatches(this.proofAmounts, this.proofExpected)) return null;
    const expected = this.proofExpected[this.proofExpected.length - 1];
    return `El volante dice ${this.formatCurrency(Math.max(...this.proofAmounts))} y el pago ${this.splitOn ? 'que no es en efectivo ' : ''}es de ${this.formatCurrency(expected)}.`;
  }
  /** La referencia ya se usó en otra transacción: no se puede confirmar. */
  proofDuplicate: string | null = null;
  private readonly references = inject(PaymentReferencesService);

  /** Revisa que la referencia no esté ya usada (al leerla de la foto o al escribirla). */
  checkProofReference(): void {
    const ref = this.proofReference.trim();
    this.proofDuplicate = null;
    if (!ref) return;
    this.references.check(ref).subscribe((r) => {
      if (this.proofReference.trim() === ref) this.proofDuplicate = r.used ? r.message : null;
    });
  }

  /**
   * Lee la foto en el navegador (Tesseract, sin enviarla a ningún servicio)
   * y pone la referencia si el campo está vacío. Si el valor del comprobante
   * no coincide con el total de la venta, lo avisa.
   */
  private async readProof(file: File): Promise<void> {
    this.proofNote = '';
    this.proofAmounts = [];
    this.proofReading = true;
    try {
      const { reference: ref, amounts } = await readPaymentProof(file);
      if (this.proofFile !== file) return; // cambiaron la foto mientras se leía
      const notes: string[] = [];
      if (ref && !this.proofReference.trim()) {
        this.proofReference = ref;
        notes.push('Referencia leída del comprobante: revísala.');
        this.checkProofReference();
      } else if (!ref) {
        notes.push('No se pudo leer la referencia; escríbela si la necesitas.');
      }
      // Si el valor no coincide, el aviso en rojo (proofAmountMismatch) lo muestra
      this.proofAmounts = amounts;
      this.proofNote = notes.join(' ');
    } catch (err) {
      console.warn('No se pudo leer el comprobante', err);
      if (this.proofFile === file) this.proofNote = 'No se pudo leer el comprobante; escribe la referencia si la necesitas.';
    } finally {
      if (this.proofFile === file) this.proofReading = false;
    }
  }
  paymentType: PaymentType = 'CONTADO';
  paymentMethod = 'EFECTIVO';
  creditInfo: CreditEligibility | null = null;
  loadingCredit = false;

  orderData: OrderForm = {
    customerId: '',
    customerName: '',
    items: [],
    subtotal: 0,
    tax: 0,
    total: 0
  };
  
  currentItem = {
    productId: '',
    product: '',
    quantity: 1,
    unitPrice: 0,
    listPrice: 0,
    promotionName: '',
    priceListLabel: '',
    suggestedPrice: 0
  };

  customers: Customer[] = [];
  products: Product[] = [];
  filteredCustomers: Customer[] = [];
  filteredProducts: Product[] = [];

  constructor(private customersService: CustomersService, private productsService: ProductsService, private salesService: SalesService, private stockService: StockService, private compositionService: CompositionService, private stockAlertsService: StockAlertsService, private creditService: CreditService, private promotionsService: PromotionsService, private profitBubble: ProfitBubbleService, private taxService: TaxService, private barcodesService: BarcodesService, private host: ElementRef<HTMLElement>, public receipts: ReceiptService) {}

  /** Ventas a crédito, si el negocio las usa (Configuración › Funciones de mi negocio). */
  readonly creditModule$ = inject(BusinessModulesService).on$('credit');

  /** Funciones de mi negocio que cambian el formulario (vendedor, lotes). */
  private readonly bm = inject(BusinessModulesService);
  private readonly bmSub = this.bm.modules$.pipe(takeUntilDestroyed()).subscribe(() => this.refreshLots());
  get sellersOn(): boolean { return this.bm.isOn('sellers'); }
  get lotsOn(): boolean { return this.bm.isOn('lots'); }

  /** Vendedor de la venta: el último elegido en este turno o quien registra. */
  private readonly sellersService = inject(SellersService);
  sellers: Seller[] = [];
  sellerId = '';
  get seller(): Seller | undefined { return this.sellers.find((s) => s.id === this.sellerId); }

  loadSellers(): void {
    this.sellersService.list().subscribe((list) => {
      this.sellers = list;
      const last = this.sellersService.lastPick;
      this.sellerId = list.some((s) => s.id === this.sellerId) ? this.sellerId
        : last && list.some((s) => s.id === last) ? last : list[0]?.id || '';
    });
  }

  pickSeller(id: string): void {
    this.sellerId = id;
    this.sellersService.lastPick = id;
  }

  /** IVA o INC del período activo del negocio; 0 si no está configurado. */
  taxLabel: 'IVA' | 'INC' = 'IVA';
  taxPercent = 0;

  /** Códigos de barras del negocio (código → ítem), para vender leyendo con el lector. */
  private barcodes = new Map<string, BarcodeRow>();
  private readonly scanner = new BarcodeScanner((code) => this.onScan(code));

  @HostListener('document:keydown', ['$event'])
  onDocumentKeydown(event: KeyboardEvent): void {
    // Solo con el formulario a la vista (en Comercial vive dentro de un modal
    // oculto) y sin otra ventana encima (los avisos tipo toast no cuentan)
    if (!this.host.nativeElement.getClientRects().length) return;
    if (document.querySelector('.swal2-popup:not(.swal2-toast):not(.swal2-hide)')) return;
    // F12: abre la tabla de búsqueda de artículos (en vez de las herramientas del navegador)
    if (event.key === 'F12') {
      event.preventDefault();
      if (!this.showProductPicker) this.openProductPicker();
      return;
    }
    if (this.showProductPicker) return; // la tabla maneja su propio teclado
    this.scanner.handle(event);
  }

  // ── Tabla de búsqueda de artículos (F12) ────────────────────────────

  /** Abre la tabla con el mismo filtro del buscador (lo escrito se conserva). */
  openProductPicker(): void {
    this.showProductDropdown = false;
    this.filterProducts();
    this.pickerIndex = 0;
    this.showProductPicker = true;
    setTimeout(() => this.pickerSearch?.nativeElement.focus());
  }

  closeProductPicker(): void {
    this.showProductPicker = false;
    setTimeout(() => this.productInput?.nativeElement.focus());
  }

  /** Clic o Enter en una fila: carga el artículo igual que una sugerencia del buscador. */
  pickProduct(product: Product): void {
    if (product.stock <= 0) {
      this.selectProduct(product); // avisa que no tiene stock; la tabla sigue abierta
      return;
    }
    this.showProductPicker = false;
    this.selectProduct(product);
    setTimeout(() => this.quantityInput?.nativeElement.select());
  }

  onPickerKeydown(event: KeyboardEvent): void {
    const count = this.filteredProducts.length;
    switch (event.key) {
      case 'ArrowDown':
      case 'ArrowUp':
      case 'PageDown':
      case 'PageUp': {
        event.preventDefault();
        if (!count) return;
        const step = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : event.key === 'PageDown' ? 10 : -10;
        this.pickerIndex = Math.min(count - 1, Math.max(0, this.pickerIndex + step));
        setTimeout(() => this.pickerWrap?.nativeElement.querySelector('tbody tr.active')?.scrollIntoView({ block: 'nearest' }));
        break;
      }
      case 'Enter': {
        event.preventDefault();
        const product = this.filteredProducts[this.pickerIndex];
        if (product) this.pickProduct(product);
        break;
      }
      case 'Escape':
        event.preventDefault();
        event.stopPropagation();
        this.closeProductPicker();
        break;
    }
  }

  pickerTypeLabel(product: Product): string {
    switch (product.itemType) {
      case 'material': return 'Material';
      case 'material_t': return 'Material compuesto';
      case 'kit': return 'Kit';
      case 'combo': return 'Combo';
      default: return 'Producto';
    }
  }

  ngOnInit(): void {
    this.loadCustomers();
    this.loadProducts();
    this.loadBarcodes();
    // Impuesto del período activo (sin parámetro, ninguno)
    this.taxService.info().subscribe((t) => { this.taxLabel = t.label; this.taxPercent = t.percent; this.updateTotals(); });
    this.loadPaymentSetup();
    this.loyalty.settings().subscribe((s) => (this.loyaltySettings = s));
    this.bm.on$('withholdings').subscribe((on) => { if (on && !this.whConcepts.length) this.loadWithholdings(); });
    this.loadSellers();
  }

  loadCustomers(): void {
    // Con cuenta (clienteInout) + clientes rápidos (clientes potenciales del negocio)
    forkJoin([
      this.customersService.getCustomers().pipe(catchError((error) => { console.error('Error loading customers:', error); return of([]); })),
      this.customersService.getPotentialCustomers().pipe(catchError(() => of([]))),
    ]).subscribe(([clients, leads]) => {
      this.customers = mergeCustomers(clients, leads);
      this.filterCustomers();
    });
  }

  customerHint = customerHint;

  /** Registra un cliente con solo el nombre (teléfono y correo opcionales) y lo deja seleccionado. */
  async createQuickCustomer(): Promise<void> {
    this.showCustomerDropdown = false;
    const data = await promptQuickCustomer(this.customerSearchTerm.trim());
    if (!data) return;
    this.customersService.createQuickCustomer(data).subscribe({
      next: (lead) => {
        const customer = leadToCustomer(lead);
        this.customers = [...this.customers.filter((c) => c.potentialUserId !== customer.potentialUserId || !!c.id), customer];
        this.selectCustomer(customer);
        Swal.fire({ icon: 'success', title: 'Cliente registrado', text: data.name, timer: 1300, showConfirmButton: false, toast: true, position: 'top-end' });
      },
      error: (err) => Swal.fire('No se pudo registrar el cliente', err?.error?.message || 'Intenta de nuevo.', 'error'),
    });
  }

  loadProducts(): void {
    // Productos + materiales de reventa, con stock DISPONIBLE (lo reservado
    // por pedidos confirmados no se puede vender; el backend valida igual).
    this.productsService.getSellableItems().subscribe({
      next: (items) => {
        this.products = items;
        this.filteredProducts = this.products;
      },
      error: (error) => {
        console.error('Error loading products:', error);
        this.products = [];
        this.filteredProducts = [];
      }
    });
  }

  getCustomerDisplayName(customer: Customer): string {
    if (customer.personType === 'J' && customer.businessName) {
      return customer.businessName;
    }
    
    if (customer.personType === 'N' || !customer.personType) {
      const names = [
        customer.firstName,
        customer.secondName,
        customer.firstSurname,
        customer.secondSurname
      ].filter(name => name && name.trim()).join(' ');
      
      if (names) {
        return names;
      }
    }
    
    return customer.contactPerson || customer.businessName || customer.email || 'Sin nombre';
  }

  filterCustomers(): void {
    if (this.orderData.customerId && this.customerSearchTerm !== this.orderData.customerName) {
      this.orderData.customerId = '';
      this.creditInfo = null;
      this.paymentType = 'CONTADO';
      this.points = null;
      this.redeemOn = false;
      this.redeemPoints = null;
      // Sin cliente: vuelven los precios normales (salvo los escritos a mano)
      this.requoteForCustomer();
    }
    const query = this.customerSearchTerm.toLowerCase();
    if (query) {
      this.filteredCustomers = this.customers.filter(customer => {
        const displayName = this.getCustomerDisplayName(customer).toLowerCase();
        return displayName.includes(query) || customer.email?.toLowerCase().includes(query) || (customer.phone || '').includes(query);
      });
    } else {
      this.filteredCustomers = this.customers;
    }
  }

  filterProducts(): void {
    const query = this.productSearchTerm.toLowerCase();
    if (query) {
      const byCode = this.barcodes.get(this.productSearchTerm.trim())?.itemId;
      this.filteredProducts = this.products.filter(product =>
        product.name.toLowerCase().includes(query) || !!product.brand?.toLowerCase().includes(query) || product.id === byCode
      );
    } else {
      this.filteredProducts = this.products;
    }
  }

  selectCustomer(customer: Customer): void {
    this.orderData.customerName = this.getCustomerDisplayName(customer);
    this.orderData.customerId = customer.id || '';
    this.customerSearchTerm = this.orderData.customerName;
    this.showCustomerDropdown = false;
    this.loadCreditInfo();
    this.loadPoints();
    this.requoteForCustomer();
  }

  /** Crédito del cliente seleccionado: cupo, disponible, plazo y si puede comprar a crédito. */
  private loadCreditInfo(): void {
    this.creditInfo = null;
    if (!this.orderData.customerId) {
      this.paymentType = 'CONTADO';
      return;
    }
    this.loadingCredit = true;
    this.creditService.eligibility(this.orderData.customerId).subscribe({
      next: (info) => {
        this.creditInfo = info;
        this.loadingCredit = false;
        if (!info.eligible && this.paymentType === 'CREDITO') this.paymentType = 'CONTADO';
      },
      error: () => {
        this.loadingCredit = false;
        this.paymentType = 'CONTADO';
      },
    });
  }

  setPaymentType(type: PaymentType): void {
    if (type === 'CREDITO' && !this.canUseCredit) return;
    this.paymentType = type;
    if (type === 'CREDITO') { this.redeemOn = false; this.redeemPoints = null; this.whSelected = new Set(); }
  }

  /** ¿El cliente seleccionado puede comprar a crédito (sin mirar el total)? */
  get canUseCredit(): boolean {
    return !!this.orderData.customerId && !!this.creditInfo?.eligible;
  }

  /** Motivo por el que no se puede vender a crédito (para mostrarlo). */
  get creditBlockReason(): string | null {
    if (!this.orderData.customerId) return 'Selecciona un cliente registrado para vender a crédito.';
    if (this.loadingCredit) return null;
    if (this.creditInfo && !this.creditInfo.eligible) return this.creditInfo.reason;
    return null;
  }

  /** A crédito, el total no puede superar el cupo disponible. */
  get exceedsCredit(): boolean {
    return this.paymentType === 'CREDITO' && !!this.creditInfo && this.orderData.total > this.creditInfo.available + 0.005;
  }

  /** Fecha de vencimiento según la condición de pago del cliente. */
  get creditDueDate(): Date | null {
    if (!this.creditInfo?.termDays) return null;
    // Desde la fecha de la venta (el backend calcula igual)
    const [y, m, day] = (this.saleDate || this.maxSaleDate).split('-').map(Number);
    const d = new Date(y, m - 1, day);
    d.setDate(d.getDate() + this.creditInfo.termDays);
    return d;
  }

  selectProduct(product: Product): void {
    if (product.stock <= 0) {
      this.showProductDropdown = false;
      Swal.fire({
        icon: 'warning',
        title: 'Producto sin stock',
        text: `"${product.name}" no tiene stock disponible. No se puede vender.`,
        confirmButtonText: 'Entendido'
      });
      return;
    }
    this.currentItem.productId = product.id;
    this.currentItem.product = product.name;
    this.currentItem.unitPrice = product.price || 0;
    this.productSearchTerm = product.name;
    this.showProductDropdown = false;
    this.applyPromotionPrice(product);
  }

  /**
   * Precio con la mejor promoción vigente en la tienda. Si el usuario cambia
   * el precio después, se respeta (y el backend no marca la promoción).
   */
  private applyPromotionPrice(product: Product): void {
    this.currentItem.listPrice = product.price || 0;
    this.currentItem.suggestedPrice = product.price || 0;
    this.currentItem.promotionName = '';
    this.currentItem.priceListLabel = '';
    this.quoteCurrent(product);
  }

  /**
   * Precio sugerido del ítem que se está agregando: mejor promoción vigente o,
   * con cliente, el de su lista de precios para la cantidad escrita. Si el
   * usuario ya escribió otro precio, se respeta.
   */
  private quoteCurrent(product: Product | undefined = this.products.find((p) => p.id === this.currentItem.productId)): void {
    if (!product) return;
    const requestedId = product.id;
    const quantity = Number(this.currentItem.quantity) > 0 ? Number(this.currentItem.quantity) : 1;
    this.promotionsService.quote([{ productId: product.id, itemType: product.itemType, quantity }], this.orderData.customerId).subscribe({
      next: (q) => {
        const line = q.items?.[0];
        // Solo si sigue seleccionado el mismo ítem
        if (!line || this.currentItem.productId !== requestedId) return;
        const untouched = Math.abs(Number(this.currentItem.unitPrice) - Number(this.currentItem.suggestedPrice)) < 0.5;
        this.currentItem.listPrice = line.listPrice;
        this.currentItem.suggestedPrice = line.unitPrice;
        this.currentItem.promotionName = line.promotion?.name || '';
        this.currentItem.priceListLabel = line.priceList?.label || '';
        if (untouched) this.currentItem.unitPrice = line.unitPrice;
      },
      error: () => { /* sin cotización: queda el precio normal */ },
    });
  }

  private quoteTimer: ReturnType<typeof setTimeout> | null = null;

  /** La escala de la lista depende de la cantidad: se recotiza al escribirla. */
  onQuantityChange(): void {
    if (!this.currentItem.productId || !this.orderData.customerId) return;
    if (this.quoteTimer) clearTimeout(this.quoteTimer);
    this.quoteTimer = setTimeout(() => this.quoteCurrent(), 350);
  }

  /**
   * Al elegir o quitar el cliente, las líneas con el precio que sugirió InOut
   * se recotizan con su lista; las que tienen un precio escrito a mano no.
   */
  private requoteForCustomer(lines: OrderItem[] = this.orderData.items): void {
    if (this.currentItem.productId) this.quoteCurrent();
    const auto = lines.filter((l) => l.suggestedPrice === undefined || Math.abs(l.unitPrice - l.suggestedPrice) < 0.5);
    if (!auto.length) return;
    const customerId = this.orderData.customerId;
    this.promotionsService.quote(auto.map((l) => ({ productId: l.productId, itemType: l.itemType, quantity: Number(l.quantity) || 1 })), customerId).subscribe({
      next: (q) => {
        if (this.orderData.customerId !== customerId) return;
        auto.forEach((l, i) => {
          const r = q.items?.[i];
          if (!r || !this.orderData.items.includes(l)) return;
          l.unitPrice = r.unitPrice;
          l.suggestedPrice = r.unitPrice;
          l.total = Number(l.quantity) * r.unitPrice;
          l.listPrice = r.listPrice;
          l.promotionName = r.promotion?.name || undefined;
          l.priceListLabel = r.priceList?.label || undefined;
        });
        this.updateTotals();
      },
      error: () => undefined,
    });
  }

  /** La promoción solo vale si se cobra su precio. */
  private promotionStillApplies(): boolean {
    return !!this.currentItem.promotionName && this.currentItem.unitPrice < this.currentItem.listPrice;
  }

  /** El precio de la lista del cliente solo vale si se cobra ese precio. */
  private priceListStillApplies(): boolean {
    return !!this.currentItem.priceListLabel && Math.abs(this.currentItem.unitPrice - this.currentItem.suggestedPrice) < 0.5;
  }

  itemTypeLabel(product: Product): string {
    return product.itemType === 'combo' ? 'Combo' : product.itemType === 'kit' ? 'Kit' : '';
  }

  canAddItem(): boolean {
    return !!(this.currentItem.product && 
              this.currentItem.quantity > 0 && 
              this.currentItem.unitPrice > 0);
  }

  /** Unidades de un producto que ya están en el carrito. */
  private quantityInCart(productId: string): number {
    return this.orderData.items
      .filter(i => i.productId === productId)
      .reduce((sum, i) => sum + Number(i.quantity || 0), 0);
  }

  addItem(): void {
    if (!this.canAddItem()) return;

    const product = this.products.find(p => p.id === this.currentItem.productId);
    if (!product) {
      Swal.fire({ icon: 'warning', title: 'Producto no válido', text: 'Selecciona un producto de la lista.', confirmButtonText: 'Entendido' });
      return;
    }
    const inCart = this.quantityInCart(product.id);
    const requested = inCart + Number(this.currentItem.quantity);
    if (requested > product.stock) {
      const remaining = Math.max(0, product.stock - inCart);
      Swal.fire({
        icon: 'error',
        title: 'Stock insuficiente',
        html: `<b>${product.name}</b><br>Disponible: ${product.stock}` +
          (inCart > 0 ? ` (ya tienes ${inCart} en la venta)` : '') +
          `<br>Solo puedes agregar ${remaining} unidad(es) más.`,
        confirmButtonText: 'Entendido'
      });
      return;
    }

    const item: OrderItem = {
      id: Date.now().toString(),
      productId: product.id,
      itemType: product.itemType,
      product: this.currentItem.product,
      quantity: this.currentItem.quantity,
      unitPrice: this.currentItem.unitPrice,
      total: this.currentItem.quantity * this.currentItem.unitPrice,
      suggestedPrice: this.currentItem.suggestedPrice,
      ...(this.promotionStillApplies() ? { listPrice: this.currentItem.listPrice, promotionName: this.currentItem.promotionName } : {}),
      ...(this.priceListStillApplies() ? { listPrice: this.currentItem.listPrice, priceListLabel: this.currentItem.priceListLabel } : {})
    };
    
    this.orderData.items.push(item);
    this.updateTotals();
    this.resetCurrentItem();
  }

  removeItem(index: number): void {
    this.orderData.items.splice(index, 1);
    this.updateTotals();
  }

  updateTotals(): void {
    this.orderData.subtotal = this.orderData.items.reduce((sum, item) => sum + item.total, 0);
    this.orderData.tax = taxOn(this.orderData.subtotal, this.taxPercent);
    this.orderData.total = this.orderData.subtotal + this.orderData.tax;
    this.refreshLots();
  }

  /** Sube el volante (si hay) y luego hace lo de la barra del comprobante. */
  private afterSale(sale: any, contact: { phone: string | null; email: string | null }, proof: { file: File | null; reference: string } | null): void {
    if (!proof || !sale?.strId) { this.sendReceipt(sale, contact); return; }
    this.salesService.attachPaymentProof(sale.strId, proof.file, proof.reference).subscribe({
      next: (saved) => this.sendReceipt({ ...sale, ...saved }, contact),
      error: () => {
        Swal.fire({ toast: true, position: 'top-end', icon: 'warning', timer: 5000, showConfirmButton: false,
          title: 'La venta quedó, pero no se subió el volante', text: 'Adjúntalo desde Ventas directas › Ver.' });
        this.sendReceipt(sale, contact);
      },
    });
  }

  /** Lo que la barra tenga activo, en orden: imprimir, WhatsApp, correo. */
  private async sendReceipt(sale: any, contact: { phone: string | null; email: string | null }): Promise<void> {
    const s = this.receipts.settings;
    try {
      if (s.autoPrint) await this.receipts.print(sale);
      if (s.autoWhatsapp) await this.receipts.shareWhatsapp(sale, contact.phone);
      if (s.autoEmail) await this.receipts.sendEmail(sale, contact.email);
    } catch { /* la venta ya quedó; el comprobante se puede reenviar desde Ver */ }
  }

  // ── Lector de códigos de barras ─────────────────────────────────────

  loadBarcodes(): void {
    this.barcodesService.getAll().subscribe({
      next: (rows) => (this.barcodes = new Map(rows.map((r) => [r.code, r]))),
      error: () => { /* sin códigos: se vende buscando por nombre */ },
    });
  }

  /** Enter en el buscador: si lo escrito es un código de barras, se agrega. */
  onProductSearchEnter(event: Event): void {
    const code = normalizeBarcode(this.productSearchTerm);
    if (!code || !/\d/.test(code)) return;
    if (!this.barcodes.has(code) && this.filteredProducts.length) return;
    event.preventDefault();
    this.productSearchTerm = '';
    this.filterProducts();
    this.onScan(code);
  }

  /** Lectura del lector: agrega el ítem a la venta (o suma uno si ya está). */
  onScan(raw: string): void {
    const code = normalizeBarcode(raw);
    if (!code || this.loading) return;
    const known = this.barcodes.get(code);
    if (known) {
      this.addScannedItem(known.itemId, code);
      return;
    }
    // Puede ser un código asignado después de abrir la venta
    this.barcodesService.lookup(code).subscribe({
      next: (row) => {
        this.barcodes.set(row.code, row);
        this.addScannedItem(row.itemId, code, row.itemName);
      },
      error: (err) => {
        if (err?.status === 404) this.offerAssign(code);
        else this.scanFeedback(false, 'No se pudo revisar el código', 'Revisa tu conexión e intenta de nuevo.');
      },
    });
  }

  private addScannedItem(itemId: string, code: string, itemName?: string): void {
    const product = this.products.find((p) => p.id === itemId);
    if (!product) {
      this.scanFeedback(false, 'No disponible para la venta', `${itemName ? `«${itemName}»` : `El código ${code}`} no está activo o no tiene precio de venta.`);
      return;
    }
    if (product.stock <= 0) {
      this.scanFeedback(false, 'Sin stock', `«${product.name}» no tiene stock disponible.`);
      return;
    }
    if (this.quantityInCart(product.id) + 1 > product.stock) {
      this.scanFeedback(false, 'Stock insuficiente', `De «${product.name}» solo hay ${product.stock} disponible(s) y ya están en la venta.`);
      return;
    }
    const line = this.orderData.items.find((i) => i.productId === product.id);
    if (line) {
      line.quantity = Number(line.quantity) + 1;
      line.total = line.quantity * line.unitPrice;
      this.updateTotals();
      this.scanFeedback(true, `${product.name} × ${line.quantity}`);
      // Con más unidades puede alcanzar otra escala de la lista del cliente
      if (this.orderData.customerId) this.requoteForCustomer([line]);
      return;
    }
    const push = (unitPrice: number, listPrice?: number, promotionName?: string, priceListLabel?: string) => {
      // Si mientras tanto llegó otra lectura del mismo ítem, se suma a esa línea
      const again = this.orderData.items.find((i) => i.productId === product.id);
      if (again) {
        if (this.quantityInCart(product.id) + 1 > product.stock) return;
        again.quantity = Number(again.quantity) + 1;
        again.total = again.quantity * again.unitPrice;
      } else {
        this.orderData.items.push({
          id: `${Date.now()}-${product.id}`,
          productId: product.id,
          itemType: product.itemType,
          product: product.name,
          quantity: 1,
          unitPrice,
          total: unitPrice,
          suggestedPrice: unitPrice,
          ...(promotionName && listPrice && unitPrice < listPrice ? { listPrice, promotionName } : {}),
          ...(priceListLabel ? { listPrice, priceListLabel } : {}),
        });
      }
      this.updateTotals();
      this.scanFeedback(true, product.name);
    };
    this.promotionsService.quote([{ productId: product.id, itemType: product.itemType, quantity: 1 }], this.orderData.customerId).subscribe({
      next: (q) => {
        const p = q.items?.[0];
        if (p?.promotion || p?.priceList) push(p.unitPrice, p.listPrice, p.promotion?.name, p.priceList?.label);
        else push(p?.unitPrice ?? product.price ?? 0);
      },
      error: () => push(product.price || 0),
    });
  }

  /** Código que no es de nadie: ofrece asignarlo a un ítem y lo agrega a la venta. */
  private async offerAssign(code: string): Promise<void> {
    this.beep(false);
    const options: Record<string, string> = {};
    [...this.products].sort((a, b) => a.name.localeCompare(b.name, 'es')).forEach((p) => (options[p.id] = p.name));
    const { value: itemId } = await Swal.fire({
      icon: 'question',
      title: 'Código sin asignar',
      html: `El código <b>${code}</b> no es de ningún producto. Si quieres, asígnalo ahora: la próxima vez se agrega solo.`,
      input: 'select',
      inputOptions: options,
      inputPlaceholder: 'Escoge el producto',
      showCancelButton: true,
      confirmButtonText: 'Asignar y agregar',
      cancelButtonText: 'Cancelar',
      inputValidator: (v) => (v ? null : 'Escoge el producto.'),
    });
    if (!itemId) return;
    const product = this.products.find((p) => p.id === itemId);
    if (!product) return;
    const itemType = product.itemType === 'kit' ? 'combo' : product.itemType;
    this.barcodesService.forItem(itemType, product.id).pipe(
      switchMap((codes) => this.barcodesService.set(itemType, product.id, [...codes, code])),
    ).subscribe({
      next: () => {
        this.barcodes.set(code, { code, itemType, itemId: product.id });
        this.addScannedItem(product.id, code);
      },
      error: (err) => Swal.fire('No se pudo asignar el código', typeof err?.error?.message === 'string' ? err.error.message : 'Intenta de nuevo.', 'error'),
    });
  }

  /** Aviso corto (sin interrumpir la caja) y un pitido distinto si algo falló. */
  private scanFeedback(ok: boolean, title: string, text?: string): void {
    this.beep(ok);
    Swal.fire({
      toast: true, position: 'top-end', showConfirmButton: false, timer: ok ? 1300 : 3500, timerProgressBar: !ok,
      icon: ok ? 'success' : 'warning', title, text,
    });
  }

  private audio?: AudioContext;
  private beep(ok: boolean): void {
    try {
      this.audio = this.audio || new AudioContext();
      const osc = this.audio.createOscillator(), gain = this.audio.createGain();
      osc.frequency.value = ok ? 1200 : 300;
      gain.gain.value = 0.08;
      osc.connect(gain).connect(this.audio.destination);
      osc.start();
      osc.stop(this.audio.currentTime + (ok ? 0.08 : 0.25));
    } catch { /* sin sonido */ }
  }

  resetCurrentItem(): void {
    this.currentItem = {
      productId: '',
      product: '',
      quantity: 1,
      unitPrice: 0,
      listPrice: 0,
      promotionName: '',
      priceListLabel: '',
      suggestedPrice: 0
    };
    // El buscador muestra el nombre del producto elegido: se limpia para el siguiente
    this.productSearchTerm = '';
    this.filteredProducts = this.products;
    this.showProductDropdown = false;
  }

  canSubmit(): boolean {
    if (!(this.orderData.customerName && this.orderData.items.length > 0)) return false;
    if (this.paymentType === 'CONTADO' && this.redeemOn && this.redeemError) return false;
    if (this.paymentType === 'CONTADO' && this.splitOn && this.payTotal > 0 && !this.splitValid) return false;
    if (!this.saleDateValid) return false;
    if (this.paymentType === 'CREDITO') return this.canUseCredit && !this.exceedsCredit;
    if (this.payTotal > 0 && this.referenceRequired && !this.proofReference.trim()) return false;
    return !!this.paymentMethod;
  }

  async onSubmit(): Promise<void> {
    if (!this.canSubmit() || this.loading) return;

    this.loading = true;
    // Un mismo volante no se usa en dos ventas: se revisa antes de crear la venta
    if (this.needsProof && this.proofReference.trim()) {
      const r = await firstValueFrom(this.references.check(this.proofReference));
      if (r.used) {
        this.loading = false;
        this.proofDuplicate = r.message;
        Swal.fire({ icon: 'warning', title: 'Soporte de pago ya usado', text: r.message || 'Esta referencia ya se usó en otra transacción.' });
        return;
      }
    }
    // El volante debe ser por el valor del pago (o de su parte, con pago dividido)
    const mismatch = this.needsProof ? this.proofAmountMismatch : null;
    if (mismatch) {
      const ok = await Swal.fire({
        icon: 'warning',
        title: 'El valor del volante no coincide',
        text: `${mismatch} Revisa el valor o el pago dividido antes de registrar la venta.`,
        showCancelButton: true,
        confirmButtonText: 'Registrar de todos modos',
        cancelButtonText: 'Revisar',
        confirmButtonColor: '#64748b',
        reverseButtons: true,
      });
      if (!ok.isConfirmed) { this.loading = false; return; }
    }
    
    const saleData: CreateSaleDto = {
      strTenantId: 'default-tenant',
      strProductId: this.orderData.items[0]?.productId,
      // Día local: toISOString() daba el día UTC (en la noche de Colombia, mañana)
      dtmDate: this.saleDate,
      fltQuantity: Number(this.orderData.items[0]?.quantity) || 0,
      fltUnitPrice: Number(this.orderData.items[0]?.unitPrice) || 0,
      customerName: this.orderData.customerName,
      customerId: this.orderData.customerId || undefined,
      paymentType: this.paymentType,
      paymentMethod: this.paymentType === 'CONTADO' ? this.paymentMethod : undefined,
      redeemPoints: this.redeemActive ? Number(this.redeemPoints) : undefined,
      withholdingConceptIds: this.whPreview.length ? [...this.whSelected] : undefined,
      paymentMethodId: this.paymentType === 'CONTADO' && !this.splitOn ? this.option(this.paymentKey)?.id || undefined : undefined,
      paymentReference: this.paymentType === 'CONTADO' && this.proofReference.trim() ? this.proofReference.trim() : undefined,
      payments: this.paymentType === 'CONTADO' && this.splitOn && this.payTotal > 0
        ? this.splitParts.map((p) => ({
            method: p.method,
            amount: Number(p.amount) || 0,
            methodId: this.option(p.key)?.id || undefined,
            // El n° de aprobación va con la parte que no es en efectivo
            reference: p.method !== 'EFECTIVO' && this.proofReference.trim() ? this.proofReference.trim() : undefined,
          })) : undefined,
      // productId por ítem: el backend valida y descuenta stock de TODOS
      items: this.orderData.items.map(i => ({ ...i, productName: i.product })),
      subtotal: Number(this.orderData.subtotal),
      tax: Number(this.orderData.tax),
      total: Number(this.orderData.total),
      sellerId: this.seller?.id,
      sellerName: this.seller?.name,
    };
    
    // Contacto del cliente (para WhatsApp y correo), antes de limpiar el formulario
    const buyer: any = this.customers.find((c) => c.id && c.id === this.orderData.customerId);
    const contact = { phone: buyer?.phone || null, email: buyer?.email || null };
    const proof = this.needsProof && (this.proofFile || this.proofReference.trim()) ? { file: this.proofFile, reference: this.proofReference } : null;
    this.salesService.createSale(saleData).subscribe({
      next: (response) => {
        console.log('Sale created:', response);
        // Volante del pago (opcional); luego el comprobante: imprimir / WhatsApp / correo
        const sale = (response as any)?.sale;
        // Saldo de puntos después de la venta (para el comprobante)
        const loyalty = (response as any)?.loyalty;
        if (sale && loyalty) sale.loyaltyBalance = loyalty.balance;
        if (sale) this.afterSale(sale, contact, proof);
        if (loyalty && (loyalty.earned || loyalty.redeemed)) {
          Swal.fire({ toast: true, position: 'top-end', icon: 'success', timer: 4500, showConfirmButton: false,
            title: [loyalty.redeemed ? `Usó ${loyalty.redeemed} puntos` : '', loyalty.earned ? `Ganó ${loyalty.earned} puntos` : ''].filter(Boolean).join(' · '),
            text: `Saldo: ${loyalty.balance} puntos` });
        }
        // Burbuja con la ganancia de esta venta (con sonido)
        this.profitBubble.show((response as any)?.profit, `la venta ${(response as any)?.sale?.strInvoiceCode || ''}`.trim());
        
        // La venta descuenta stock del producto: refrescar el badge de
        // alertas (sidebar) y el stock mostrado en el buscador.
        this.stockAlertsService.refreshAlerts();
        this.loadProducts();

        this.loading = false;
        this.saleCreated.emit();
        this.resetForm();
      },
      error: (error) => {
        this.loading = false;
        console.error('Error creating sale:', error);
        
        const errorMessage = error.error?.message || 'Error al crear la venta';

        if (errorMessage.includes('insuficiente')) {
          // El backend lista cada producto sin stock con disponible/solicitado
          Swal.fire({
            icon: 'error',
            title: 'Stock insuficiente',
            text: errorMessage,
            confirmButtonText: 'Entendido'
          });
          this.loadProducts();
        } else {
          Swal.fire({
            icon: 'error',
            title: 'Error',
            text: errorMessage,
            confirmButtonText: 'Cerrar'
          });
        }
      }
    });
  }

  onCancel(): void {
    this.resetForm();
    this.formCancelled.emit();
  }

  getProductIdByName(productName: string): string {
    const product = this.products.find(p => p.name === productName);
    // Si no encuentra el producto, generar un UUID válido
    return product?.id || crypto.randomUUID();
  }

  formatCurrency(amount: number): string {
    return new Intl.NumberFormat('es-CO', {
      style: 'currency',
      currency: 'COP',
      minimumFractionDigits: 2,
      maximumFractionDigits: 2
    }).format(amount);
  }

  resetForm(): void {
    this.paymentType = 'CONTADO';
    this.paymentMethod = 'EFECTIVO';
    const cashOpt = this.paymentMethods.find((m) => m.kind === 'EFECTIVO');
    if (cashOpt) this.selectMethod(cashOpt);
    this.creditInfo = null;
    this.saleDate = localDay(new Date());
    this.lotInfo = {};
    this.orderData = {
      customerId: '',
      customerName: '',
      items: [],
      subtotal: 0,
      tax: 0,
      total: 0
    };
    this.stopSplit();
    this.points = null;
    this.redeemOn = false;
    this.redeemPoints = null;
    this.proofFile = null;
    this.proofReference = '';
    this.proofDuplicate = null;
    this.proofAmounts = [];
    this.proofNote = '';
    this.proofReading = false;
    // Lo que se ve en el buscador de clientes (los datos de arriba no lo borran)
    this.customerSearchTerm = '';
    this.filteredCustomers = this.customers;
    this.showCustomerDropdown = false;
    this.resetCurrentItem();
  }

  getTotalQuantity(): number {
    return this.orderData.items.reduce((sum, item) => sum + item.quantity, 0);
  }
}
