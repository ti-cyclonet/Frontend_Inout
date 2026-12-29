import { UnitShortPipe } from '../../../shared/pipes/unit-short.pipe';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { BusinessModulesService } from '../../../shared/services/business-modules.service';
import { Component, ElementRef, HostListener, OnInit, ViewChild, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpClient } from '@angular/common/http';
import { map, switchMap } from 'rxjs/operators';
import { MaterialService } from '../../../shared/services/material.service';
import { SupplierService } from '../../../shared/services/supplier.service';
import { DocumentsService } from '../../../shared/services/documents.service';
import { CategoryService, Category } from '../../../shared/services/category/category.service';
import { WarehousesService } from '../../../shared/services/warehouses.service';
import { UNIT_OPTIONS } from '../../../shared/utils/unit-conversion.util';
import { decodeJwtPayload } from '../../../shared/utils/jwt.util';
import { Supplier } from '../../../shared/models/supplier.model';
import Swal from 'sweetalert2';
import { BarcodesService, normalizeBarcode } from '../../../shared/services/barcodes.service';
import { BarcodeScanner } from '../../../shared/utils/barcode-scanner';
import { environment } from '../../../../environments/environment';
import { PayablesService, dueDateOf } from '../../../shared/services/payables.service';
import { CashService } from '../../../shared/services/cash.service';
import { paySupplierInvoice } from '../../../shared/utils/supplier-payment-dialog';
import { todayLocal } from '../../../shared/utils/local-date';
import { AppliedWithholding, WITHHOLDING_TYPE_LABEL, WithholdingConcept, WithholdingsService, previewWithholdings } from '../../../shared/services/withholdings.service';

interface BulkItem {
  materialId: string;
  materialName: string;
  materialCode: string;
  quantity: number;
  unitPrice: number;
  total: number;
  expirationDate: string;
  /** N° de lote del proveedor (opcional). */
  lotCode?: string;
}

/** Compra a medio diligenciar guardada en este navegador. */
interface PurchaseDraft {
  savedAt: number;
  supplier: Supplier | null;
  documentNumber: string;
  purchaseDate: string;
  items: BulkItem[];
  paymentTermDays?: number;
  discount?: number;
  tax?: number;
  charges?: number;
  /** Retenciones elegidas (ids del maestro). */
  withholdingIds?: string[];
}

/** Un borrador más viejo que esto ya no se ofrece. */
const DRAFT_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

interface MaterialOption {
  id: string;
  code: string;
  name: string;
  unit: string;
  currentStock: number;
  price: number;
}

@Component({
  selector: 'app-bulk-entry',
  standalone: true,
  imports: [UnitShortPipe, CommonModule, FormsModule],
  templateUrl: './bulk-entry.component.html',
  styleUrls: ['./bulk-entry.component.css']
})
export class BulkEntryComponent implements OnInit {
  // Description toggle (hidden by default on mobile)
  showDescription = false;

  // Supplier
  suppliers: Supplier[] = [];
  filteredSuppliers: Supplier[] = [];
  supplierSearch = '';
  selectedSupplier: Supplier | null = null;
  showSupplierDropdown = false;
  showCreateSupplier = false;
  newSupplier = { name: '', contactName: '', contactEmail: '', contactPhone: '', address: '', documentType: '', documentNumber: '' };

  // Document info
  documentNumber = '';
  purchaseDate = todayLocal();

  // Materials
  materials: MaterialOption[] = [];
  filteredMaterials: MaterialOption[] = [];
  materialSearch = '';
  showMaterialDropdown = false;

  // Current item being added
  currentItem = {
    materialId: '',
    materialName: '',
    materialCode: '',
    quantity: 0,
    totalCost: 0,
    unitPrice: 0,
    expirationDate: '',
    lotCode: ''
  };

  // Items list
  items: BulkItem[] = [];
  submitting = false;

  // Encabezado de la factura del proveedor
  paymentTermDays = 0;
  discount = 0;
  tax = 0;
  charges = 0;

  private baseUrl = `${environment.apiUrl}/purchases`;

  // Borrador: se guarda en cada cambio y se ofrece al volver
  pendingDraft: PurchaseDraft | null = null;

  // Crear material sin salir de la compra
  showCreateMaterial = false;
  creatingMaterial = false;
  newMaterial = { name: '', barcode: '', unit: '', categoryId: '', location: '', stockMin: null as number | null, stockMax: null as number | null };
  unitOptions = UNIT_OPTIONS;
  categories: Category[] = [];
  locationOptions: { value: string; label: string }[] = [];

  @ViewChild('materialInput') materialInput?: ElementRef<HTMLInputElement>;
  @ViewChild('qtyInput') qtyInput?: ElementRef<HTMLInputElement>;

  /** Funciones de mi negocio: plazo (cuentas por pagar) y N° de lote. */
  private readonly bm = inject(BusinessModulesService);
  private readonly bmSub = this.bm.modules$.pipe(takeUntilDestroyed()).subscribe();
  get payablesOn(): boolean { return this.bm.isOn('payables'); }
  get lotsOn(): boolean { return this.bm.isOn('lots'); }
  get withholdingsOn(): boolean { return this.bm.isOn('withholdings'); }

  // --- Retenciones y documento soporte ---
  private readonly withholdingsApi = inject(WithholdingsService);
  /** Retenciones de compras del maestro (activas), con la tarifa y la base del período. */
  whConcepts: WithholdingConcept[] = [];
  whSelected = new Set<string>();
  private readonly whSub = this.bm.on$('withholdings').pipe(takeUntilDestroyed()).subscribe((on) => {
    if (!on || this.whConcepts.length) return;
    this.withholdingsApi.list().subscribe({
      next: (r) => { this.whConcepts = r.concepts.filter((c) => c.active && c.appliesTo !== 'VENTAS'); },
      error: () => undefined,
    });
  });

  /** El proveedor no factura: la compra lleva documento soporte y su número es opcional. */
  get supportDoc(): boolean { return this.withholdingsOn && !!this.selectedSupplier?.requiresSupportDoc; }

  /** Retenciones que aplican a esta compra (las que no llegan a la base mínima no salen). */
  get whPreview(): AppliedWithholding[] {
    if (!this.withholdingsOn) return [];
    const chosen = this.whConcepts.filter((c) => this.whSelected.has(c.id));
    return previewWithholdings(chosen, { taxable: Math.max(0, this.grandTotal - (+this.discount || 0)), tax: +this.tax || 0 });
  }

  get withheld(): number { return Math.round(this.whPreview.reduce((s, w) => s + w.amount, 0) * 100) / 100; }
  get netToPay(): number { return Math.round((this.invoiceTotal - this.withheld) * 100) / 100; }

  whTypeLabel(c: WithholdingConcept): string { return WITHHOLDING_TYPE_LABEL[c.type]; }
  whAmount(id: string): number | null { return this.whPreview.find((w) => w.conceptId === id)?.amount ?? null; }

  toggleWithholding(c: WithholdingConcept): void {
    if (this.whSelected.has(c.id)) this.whSelected.delete(c.id);
    else {
      // Una sola por tipo: la nueva reemplaza a la otra del mismo tipo
      this.whConcepts.filter((x) => x.type === c.type).forEach((x) => this.whSelected.delete(x.id));
      this.whSelected.add(c.id);
    }
    this.whSelected = new Set(this.whSelected);
    this.saveDraft();
  }

  constructor(
    private http: HttpClient,
    private materialService: MaterialService,
    private supplierService: SupplierService,
    private documentsService: DocumentsService,
    private categoryService: CategoryService,
    private warehousesService: WarehousesService,
    private barcodesService: BarcodesService,
    private payables: PayablesService,
    private cash: CashService,
    private host: ElementRef<HTMLElement>
  ) {}

  /** Código de barras → id del material (solo materiales). */
  private barcodes = new Map<string, string>();
  private readonly scanner = new BarcodeScanner((code) => this.onBarcode(code));

  /** Lector de códigos de barras: con la compra a la vista y sin otra ventana encima. */
  @HostListener('document:keydown', ['$event'])
  onDocumentKeydown(event: KeyboardEvent): void {
    if (!this.host.nativeElement.getClientRects().length || this.showCreateMaterial) return;
    if (document.querySelector('.swal2-popup:not(.swal2-toast):not(.swal2-hide)')) return;
    this.scanner.handle(event);
  }

  ngOnInit(): void {
    this.loadSuppliers();
    this.loadMaterials();
    this.loadBarcodes();
    this.pendingDraft = this.readDraft();
  }

  // --- Suppliers ---
  loadSuppliers(): void {
    this.supplierService.getSuppliers().subscribe({
      next: (data) => { this.suppliers = data; this.filteredSuppliers = data; },
      error: () => { this.suppliers = []; }
    });
  }

  filterSuppliers(): void {
    const q = this.supplierSearch.toLowerCase();
    this.filteredSuppliers = q
      ? this.suppliers.filter(s => s.name.toLowerCase().includes(q))
      : this.suppliers;
  }

  selectSupplier(supplier: Supplier): void {
    this.selectedSupplier = supplier;
    this.supplierSearch = supplier.name;
    this.paymentTermDays = supplier.paymentTermDays || 0;
    this.whSelected = new Set(supplier.withholdingConceptIds || []);
    this.showSupplierDropdown = false;
    this.saveDraft();
  }

  clearSupplier(): void {
    this.selectedSupplier = null;
    this.supplierSearch = '';
    this.whSelected = new Set();
    this.saveDraft();
  }

  toggleCreateSupplier(): void {
    this.showCreateSupplier = !this.showCreateSupplier;
  }

  createSupplier(): void {
    if (!this.newSupplier.name || !this.newSupplier.contactName) {
      Swal.fire('Error', 'Nombre y contacto son requeridos', 'error');
      return;
    }
    this.supplierService.createSupplier({ ...this.newSupplier, status: 'active' }).subscribe({
      next: (supplier) => {
        this.suppliers.push(supplier);
        this.filteredSuppliers = this.suppliers;
        this.selectSupplier(supplier);
        this.showCreateSupplier = false;
        this.newSupplier = { name: '', contactName: '', contactEmail: '', contactPhone: '', address: '', documentType: '', documentNumber: '' };
      },
      error: (err) => {
        Swal.fire('Error', err?.error?.message || 'No se pudo crear el proveedor', 'error');
      }
    });
  }

  // --- Materials ---
  loadMaterials(): void {
    this.materialService.getAllMaterials().subscribe({
      next: (response) => {
        this.materials = (response.data || []).map((m: any) => ({
          id: m.id,
          code: m.strCode || '-',
          name: m.name || '',
          unit: m.measurementUnit || 'und',
          currentStock: Number(m.currentStock) || 0,
          price: Number(m.price) || 0
        }));
        this.filteredMaterials = this.materials;
      },
      error: () => { this.materials = []; }
    });
  }

  filterMaterials(): void {
    const q = this.materialSearch.toLowerCase();
    const byBarcode = this.barcodes.get(this.materialSearch.trim());
    this.filteredMaterials = q
      ? this.materials.filter(m => m.name.toLowerCase().includes(q) || m.code.toLowerCase().includes(q) || m.id === byBarcode)
      : this.materials;
  }

  // --- Códigos de barras ---
  loadBarcodes(): void {
    this.barcodesService.getAll().subscribe({
      next: (rows) => (this.barcodes = new Map(rows.filter((r) => r.itemType === 'material').map((r) => [r.code, r.itemId]))),
      error: () => { /* sin códigos: se busca por nombre */ },
    });
  }

  /** Enter en el buscador: si lo escrito es un código de barras, se toma el material. */
  onMaterialEnter(event: Event): void {
    const code = normalizeBarcode(this.materialSearch);
    if (!code || this.currentItem.materialId) return;
    const exact = this.materials.find((m) => m.code.toLowerCase() === code.toLowerCase());
    if (exact) {
      event.preventDefault();
      this.selectMaterial(exact);
      setTimeout(() => this.qtyInput?.nativeElement.focus(), 0);
      return;
    }
    // Solo si parece un código de barras (tiene números) o ya está asignado
    if (!this.barcodes.has(code) && !/\d{4,}/.test(code)) return;
    event.preventDefault();
    this.onBarcode(code);
  }

  /** Lectura del lector (o Enter con un código): selecciona el material y pasa a la cantidad. */
  onBarcode(raw: string): void {
    const code = normalizeBarcode(raw);
    if (!code) return;
    const material = this.materials.find((m) => m.id === this.barcodes.get(code));
    if (material) {
      this.selectMaterial(material);
      setTimeout(() => this.qtyInput?.nativeElement.focus(), 0);
      return;
    }
    this.materialSearch = '';
    this.filterMaterials();
    this.offerBarcode(code);
  }

  /** Código que no es de ningún material: asignarlo a uno existente o crear el material con él. */
  private async offerBarcode(code: string): Promise<void> {
    const options: Record<string, string> = {};
    [...this.materials].sort((a, b) => a.name.localeCompare(b.name, 'es')).forEach((m) => (options[m.id] = `${m.code} — ${m.name}`));
    const r = await Swal.fire({
      icon: 'question',
      title: 'Código sin asignar',
      html: `El código <b>${code}</b> no es de ningún material. Asígnalo a uno que ya tienes o crea el material nuevo.`,
      input: 'select',
      inputOptions: options,
      inputPlaceholder: 'Escoge el material',
      showDenyButton: true,
      showCancelButton: true,
      confirmButtonText: 'Asignar',
      denyButtonText: 'Crear material nuevo',
      cancelButtonText: 'Cancelar',
      inputValidator: (v) => (v ? null : 'Escoge el material o crea uno nuevo.'),
      preDeny: () => true,
    });
    if (r.isDenied) {
      this.openCreateMaterial();
      this.newMaterial.name = '';
      this.newMaterial.barcode = code;
      return;
    }
    const material = r.isConfirmed ? this.materials.find((m) => m.id === r.value) : null;
    if (!material) return;
    this.barcodesService.forItem('material', material.id).pipe(
      switchMap((codes) => this.barcodesService.set('material', material.id, [...codes, code])),
    ).subscribe({
      next: () => {
        this.barcodes.set(code, material.id);
        this.selectMaterial(material);
        setTimeout(() => this.qtyInput?.nativeElement.focus(), 0);
      },
      error: (err) => Swal.fire('No se pudo asignar el código', typeof err?.error?.message === 'string' ? err.error.message : 'Intenta de nuevo.', 'error'),
    });
  }

  /** Lo buscado no coincide exactamente con ningún material: se ofrece crearlo. */
  get canOfferCreate(): boolean {
    const q = this.materialSearch.trim().toLowerCase();
    return q.length >= 2 && !this.currentItem.materialId && !this.materials.some(m => m.name.toLowerCase() === q);
  }

  selectMaterial(material: MaterialOption): void {
    this.currentItem.materialId = material.id;
    this.currentItem.materialName = material.name;
    this.currentItem.materialCode = material.code;
    this.materialSearch = `${material.code} - ${material.name}`;
    this.showMaterialDropdown = false;
  }

  recalcUnitPrice(): void {
    if (this.currentItem.quantity > 0 && this.currentItem.totalCost > 0) {
      this.currentItem.unitPrice = this.currentItem.totalCost / this.currentItem.quantity;
    } else {
      this.currentItem.unitPrice = 0;
    }
  }

  // --- Items ---
  canAddItem(): boolean {
    return !!(this.currentItem.materialId && this.currentItem.quantity > 0 && this.currentItem.totalCost > 0);
  }

  addItem(): void {
    if (!this.canAddItem()) return;
    const existing = this.items.find(i => i.materialId === this.currentItem.materialId);
    if (existing) {
      Swal.fire({ icon: 'warning', title: 'Duplicado', text: 'Este material ya está en la lista.' });
      return;
    }
    this.items.push({
      materialId: this.currentItem.materialId,
      materialName: this.currentItem.materialName,
      materialCode: this.currentItem.materialCode,
      quantity: this.currentItem.quantity,
      unitPrice: this.currentItem.unitPrice,
      total: this.currentItem.totalCost,
      expirationDate: this.currentItem.expirationDate,
      lotCode: (this.currentItem.lotCode || '').trim()
    });
    this.resetCurrentItem();
    this.saveDraft();
    // Listo para el siguiente material
    setTimeout(() => this.materialInput?.nativeElement.focus(), 0);
  }

  removeItem(index: number): void {
    this.items.splice(index, 1);
    this.saveDraft();
  }

  scrollToItems(): void {
    document.getElementById('bulk-items')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  // --- Crear material sin salir de la compra ---
  openCreateMaterial(): void {
    this.newMaterial = { name: this.materialSearch.trim(), barcode: '', unit: '', categoryId: '', location: this.locationOptions[0]?.value || '', stockMin: null, stockMax: null };
    this.showMaterialDropdown = false;
    this.showCreateMaterial = true;
    if (!this.categories.length) {
      this.categoryService.getAll().subscribe({ next: (c: any) => { this.categories = Array.isArray(c) ? c : (c?.data || []); }, error: () => {} });
    }
    if (!this.locationOptions.length) {
      this.warehousesService.getWarehouses().subscribe({
        next: (warehouses) => {
          const locations: { value: string; label: string }[] = [];
          for (const wh of warehouses) {
            for (const loc of wh.locations || []) locations.push({ value: loc.locationCode || loc.name, label: loc.name });
          }
          this.locationOptions = locations.length ? locations : [{ value: 'Bodega Principal', label: 'Bodega Principal' }];
          if (!this.newMaterial.location) this.newMaterial.location = this.locationOptions[0].value;
        },
        error: () => {
          this.locationOptions = [{ value: 'Bodega Principal', label: 'Bodega Principal' }];
          if (!this.newMaterial.location) this.newMaterial.location = this.locationOptions[0].value;
        }
      });
    }
  }

  closeCreateMaterial(): void {
    if (!this.creatingMaterial) this.showCreateMaterial = false;
  }

  get newMaterialError(): string {
    const m = this.newMaterial;
    if (m.name.trim().length < 2) return 'Escribe el nombre del material.';
    if (!m.unit) return 'Elige la unidad de medida.';
    if (!m.location) return 'Elige la ubicación.';
    if ((m.stockMin ?? 0) < 0 || (m.stockMax ?? 0) < 0) return 'El stock no puede ser negativo.';
    if (m.stockMax && (m.stockMin ?? 0) > m.stockMax) return 'El stock máximo debe ser mayor o igual al mínimo.';
    return '';
  }

  createMaterial(): void {
    if (this.newMaterialError || this.creatingMaterial) return;
    const m = this.newMaterial;
    const payload: any = {
      strName: m.name.trim(),
      strUnitMeasure: m.unit,
      strDischargeUnit: m.unit,
      // El costo sale de esta compra; el stock lo suma la entrada
      fltPrice: 0,
      ingQuantity: 0,
      ingMinStock: Math.round(m.stockMin || 0),
      ingMaxStock: Math.round(m.stockMax || 0),
      strLocation: m.location,
      strStatus: 'active'
    };
    if (m.categoryId) payload.categoryId = +m.categoryId;
    this.creatingMaterial = true;
    const barcode = normalizeBarcode(m.barcode);
    this.materialService.createMaterial(payload).pipe(
      switchMap((created: any) => this.barcodesService
        .saveAfter('material', created?.strId || created?.id, barcode ? [barcode] : null)
        .pipe(map((barcodeWarning) => ({ created, barcodeWarning }))))
    ).subscribe({
      next: ({ created, barcodeWarning }) => {
        this.creatingMaterial = false;
        this.showCreateMaterial = false;
        if (barcode && !barcodeWarning) this.barcodes.set(barcode, created?.strId || created?.id);
        if (barcodeWarning) Swal.fire('Material creado', `Pero no se guardó su código de barras: ${barcodeWarning}`, 'warning');
        const option: MaterialOption = {
          id: created?.strId || created?.id,
          code: created?.strCode || '-',
          name: created?.strName || payload.strName,
          unit: created?.strUnitMeasure || payload.strUnitMeasure,
          currentStock: 0,
          price: 0
        };
        this.materials = [...this.materials, option];
        this.filteredMaterials = this.materials;
        this.selectMaterial(option);
        setTimeout(() => this.qtyInput?.nativeElement.focus(), 0);
      },
      error: (err) => {
        this.creatingMaterial = false;
        // El límite del plan ya lo muestra el LimitErrorInterceptor
        if (err?.status === 403) return;
        Swal.fire({ icon: 'error', title: 'No se pudo crear el material', text: err?.error?.message || 'Intenta de nuevo.' });
      }
    });
  }

  // --- Borrador ---
  private draftKey(): string {
    const token = sessionStorage.getItem('token') || sessionStorage.getItem('authToken') || localStorage.getItem('token') || '';
    const tenant = (token && decodeJwtPayload(token)?.tenantId) || 'local';
    return `inout_purchase_draft_${tenant}`;
  }

  private readDraft(): PurchaseDraft | null {
    try {
      const raw = localStorage.getItem(this.draftKey());
      const d: PurchaseDraft | null = raw ? JSON.parse(raw) : null;
      if (!d || Date.now() - (d.savedAt || 0) > DRAFT_MAX_AGE_MS) { this.clearDraft(); return null; }
      return (d.items?.length || d.supplier || d.documentNumber) ? d : null;
    } catch {
      return null;
    }
  }

  /** Guarda la compra en curso; si queda vacía, borra el borrador. */
  saveDraft(): void {
    // Mientras se decide qué hacer con el borrador anterior, no se pisa
    if (this.pendingDraft) return;
    try {
      if (!this.items.length && !this.selectedSupplier && !this.documentNumber) { this.clearDraft(); return; }
      const draft: PurchaseDraft = {
        savedAt: Date.now(),
        supplier: this.selectedSupplier,
        documentNumber: this.documentNumber,
        purchaseDate: this.purchaseDate,
        items: this.items,
        paymentTermDays: this.paymentTermDays,
        discount: this.discount,
        tax: this.tax,
        charges: this.charges,
        withholdingIds: [...this.whSelected]
      };
      localStorage.setItem(this.draftKey(), JSON.stringify(draft));
    } catch { /* sin almacenamiento: la compra sigue en pantalla */ }
  }

  private clearDraft(): void {
    try { localStorage.removeItem(this.draftKey()); } catch { /* nada */ }
  }

  continueDraft(): void {
    const d = this.pendingDraft;
    this.pendingDraft = null;
    if (!d) return;
    // El proveedor con sus datos de hoy (documento soporte, retenciones), si sigue en la lista
    this.selectedSupplier = (d.supplier && this.suppliers.find((s) => s.id === d.supplier!.id)) || d.supplier;
    this.supplierSearch = d.supplier?.name || '';
    this.whSelected = new Set(d.withholdingIds ?? d.supplier?.withholdingConceptIds ?? []);
    this.documentNumber = d.documentNumber || '';
    this.purchaseDate = d.purchaseDate || this.purchaseDate;
    this.items = Array.isArray(d.items) ? d.items : [];
    this.paymentTermDays = d.paymentTermDays ?? d.supplier?.paymentTermDays ?? 0;
    this.discount = d.discount || 0;
    this.tax = d.tax || 0;
    this.charges = d.charges || 0;
    this.saveDraft();
  }

  discardDraft(): void {
    this.pendingDraft = null;
    this.clearDraft();
    this.saveDraft();
  }

  resetCurrentItem(): void {
    this.currentItem = { materialId: '', materialName: '', materialCode: '', quantity: 0, totalCost: 0, unitPrice: 0, expirationDate: '', lotCode: '' };
    this.materialSearch = '';
    this.filteredMaterials = this.materials;
    this.showMaterialDropdown = false;
  }

  get grandTotal(): number {
    return this.items.reduce((sum, item) => sum + item.total, 0);
  }

  /** Total de la factura: subtotal − descuento + IVA + otros cargos. */
  get invoiceTotal(): number {
    return Math.round((this.grandTotal - (+this.discount || 0) + (+this.tax || 0) + (+this.charges || 0)) * 100) / 100;
  }

  get dueDate(): string {
    return dueDateOf(this.purchaseDate, this.paymentTermDays);
  }

  /** Lo que impide registrar la factura, o '' si está lista. */
  get headerError(): string {
    if ([this.discount, this.tax, this.charges].some((v) => (+v || 0) < 0)) return 'Descuento, IVA y cargos no pueden ser negativos.';
    if ((+this.discount || 0) > this.grandTotal) return 'El descuento no puede pasar del subtotal.';
    if (this.netToPay < 0) return 'Las retenciones no pueden superar el total de la factura.';
    const t = +this.paymentTermDays;
    if (!Number.isInteger(t) || t < 0 || t > 365) return 'El plazo va de 0 a 365 días.';
    return '';
  }

  get totalQuantity(): number {
    return this.items.reduce((sum, item) => sum + item.quantity, 0);
  }

  // --- Submit ---
  canSubmit(): boolean {
    return !!(this.selectedSupplier && (this.documentNumber?.trim() || this.supportDoc) && this.purchaseDate && this.items.length > 0 && !this.headerError);
  }

  onSubmit(): void {
    if (!this.canSubmit() || this.submitting) return;
    this.submitting = true;

    this.payables.create({
      supplierId: this.selectedSupplier!.id,
      supplierInvoiceNumber: this.documentNumber.trim() || undefined,
      // Con la función activa se envían siempre (aunque sea []): lo que se ve es lo que se retiene
      ...(this.withholdingsOn ? { withholdingConceptIds: [...this.whSelected] } : {}),
      date: this.purchaseDate,
      paymentTermDays: +this.paymentTermDays || 0,
      discount: +this.discount || 0,
      tax: +this.tax || 0,
      charges: +this.charges || 0,
      items: this.items.map(item => ({
        materialId: item.materialId,
        quantity: item.quantity,
        unitPrice: item.unitPrice,
        expirationDate: item.expirationDate || undefined,
        lotCode: item.lotCode || undefined
      }))
    }).subscribe({
      next: (invoice) => {
        this.submitting = false;

        // Datos del comprobante antes de limpiar el formulario
        const supplier = this.selectedSupplier!;
        const lines = this.items.map((item) => ({ name: item.materialName, code: item.materialCode, quantity: item.quantity, unitPrice: item.unitPrice, total: item.total }));
        const receiptData = {
          document: invoice.supplierInvoiceNumber,
          date: this.purchaseDate,
          supplier: this.selectedSupplier!.name,
          items: this.items.map(item => ({
            materialName: item.materialName,
            materialCode: item.materialCode,
            quantity: item.quantity,
            unitPrice: item.unitPrice,
            total: item.total
          })),
          grandTotal: invoice.total
        };
        const count = this.items.length;

        this.resetForm();
        this.loadMaterials();

        const paid = invoice.status === 'PAGADA';
        const withheld = invoice.withheldTotal || 0;
        const whLine = withheld > 0 ? `<br>Retenciones: <strong>${this.formatCurrency(withheld)}</strong> (las declaras tú a la DIAN).` : '';
        const dsLine = invoice.supportDocCode ? `<br>Documento soporte <strong>${invoice.supportDocCode}</strong>.` : '';
        const due = paid ? 'Quedó pagada de contado.' : invoice.paymentTermDays
          ? `Vence el <strong>${invoice.dueDate.split('-').reverse().join('/')}</strong> (${invoice.paymentTermDays} días).`
          : 'De contado: vence hoy.';
        Swal.fire({
          icon: 'success',
          title: `Compra ${invoice.code} registrada`,
          html: `Entraron <strong>${count}</strong> material(es) de ${invoice.supportDocCode ? 'la compra' : 'la factura'} <strong>${invoice.supplierInvoiceNumber}</strong>.`
            + dsLine + whLine
            + `<br>${paid ? 'Pagado al proveedor' : 'Por pagar al proveedor'}: <strong>${this.formatCurrency(invoice.netTotal ?? invoice.total)}</strong>. ${due}`,
          confirmButtonColor: '#0066CC',
          showDenyButton: invoice.total > 0 && !paid,
          denyButtonColor: '#16a34a',
          showCancelButton: true,
          confirmButtonText: invoice.supportDocCode ? '📄 Documento soporte' : '📄 Comprobante',
          denyButtonText: '💵 Pagar ahora',
          cancelButtonText: 'Cerrar'
        }).then((result) => {
          if (result.isConfirmed && invoice.supportDocCode) this.documentsService.generateSupportDocument({ invoice, supplier, lines });
          else if (result.isConfirmed) this.documentsService.generatePurchaseReceipt(receiptData);
          if (result.isDenied) paySupplierInvoice(invoice, this.payables, this.cash);
        });
      },
      error: (err) => {
        this.submitting = false;
        const msg = err.error?.message;
        Swal.fire({ icon: 'error', title: 'No se registró la compra', text: (Array.isArray(msg) ? msg.join(' ') : msg) || 'No se pudo registrar la compra' });
      }
    });
  }

  resetForm(): void {
    this.clearDraft();
    this.items = [];
    this.selectedSupplier = null;
    this.supplierSearch = '';
    this.documentNumber = '';
    this.purchaseDate = todayLocal();
    this.paymentTermDays = 0;
    this.discount = 0;
    this.tax = 0;
    this.charges = 0;
    this.whSelected = new Set();
    this.resetCurrentItem();
  }

  formatCurrency(amount: number): string {
    return new Intl.NumberFormat('es-CO', { style: 'currency', currency: 'COP', minimumFractionDigits: 0 }).format(amount || 0);
  }

  formatNumber(n: number): string {
    return new Intl.NumberFormat('es-CO').format(n || 0);
  }
}
