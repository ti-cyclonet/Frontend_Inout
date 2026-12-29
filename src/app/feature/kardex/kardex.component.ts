import { UnitShortPipe } from '../../shared/pipes/unit-short.pipe';
import { BusinessModulesService } from '../../shared/services/business-modules.service';
import { AfterViewChecked, Component, ElementRef, NgZone, OnDestroy, OnInit, inject } from '@angular/core';
import { FitRows } from '../../shared/utils/fit-rows';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpClient } from '@angular/common/http';
import { ActivatedRoute, Router } from '@angular/router';
import { MaterialService } from '../../shared/services/material.service';
import { SupplierService } from '../../shared/services/supplier.service';
import { DocumentsService } from '../../shared/services/documents.service';
import { StockAlertsService } from '../../shared/services/stock-alerts.service';
import { PermissionsService } from '../../shared/services/permissions.service';
import { Material } from '../../shared/models/material.model';
import { Supplier } from '../../shared/models/supplier.model';
import Swal from 'sweetalert2';
import { InfoTipComponent } from '../../shared/components/info-tip/info-tip.component';
import * as ExcelJS from 'exceljs';
import { environment } from '../../../environments/environment';
import { convertUnits, isPackUnit, shortUnit } from '../../shared/utils/unit-conversion.util';
import { todayLocal } from '../../shared/utils/local-date';

@Component({
  selector: 'app-kardex',
  standalone: true,
  imports: [UnitShortPipe, CommonModule, FormsModule, InfoTipComponent],
  templateUrl: './kardex.component.html',
  styleUrls: ['./kardex.component.css']
})
export class KardexComponent implements OnInit, AfterViewChecked, OnDestroy {
  materials: any[] = [];
  selectedMaterial: any = null;
  movements: any[] = [];
  searchType = 'code';
  searchTerm = '';
  entityType: 'material' | 'composite' | 'product' = 'material';
  showDescription = false;
  showFilters = false;
  mobileTab: 'entries' | 'outputs' | 'balances' = 'entries';
  clientCode = 'CYN';

  // Sugerencias tipo "select con filtro" para la búsqueda por Nombre: en vez
  // de exigir coincidencia exacta con todo el nombre, se muestra una lista
  // desplegable con las coincidencias parciales para que el usuario elija.
  nameSuggestions: any[] = [];
  showNameSuggestions = false;

  page = 0;
  pageSize = 6;

  // Modal Nueva Entrada
  showEntryModal = false;
  showProductEntryModal = false;
  currentStep = 1;
  productStep = 1;
  suppliers: Supplier[] = [];
  filteredSuppliers: Supplier[] = [];
  supplierFilter = '';
  showCreateSupplier = false;
  
  entryData = {
    date: todayLocal(),
    quantity: 0,
    unitValue: 0,
    totalPurchaseValue: 0,
    supplierId: '',
    document: '',
    expirationDate: ''
  };
  
  productEntryData = {
    date: todayLocal(),
    quantity: 0,
    batchReference: '',
    unitCost: 0
  };
  
  productIngredients: any[] = [];
  /** Receta del material compuesto en producción (rendimiento y unidad). */
  compositeRecipe: { fltRecipeYield: number; strUnitMeasure: string; laborCost: number } | null = null;
  savingProduction = false;
  
  newSupplier = {
    name: '',
    contactName: '',
    address: '',
    documentType: '',
    documentNumber: '',
    contactEmail: '',
    contactPhone: ''
  };

  private baseUrl = environment.apiUrl;

  constructor(
    private http: HttpClient,
    private materialService: MaterialService,
    private supplierService: SupplierService,
    private documentsService: DocumentsService,
    private stockAlertsService: StockAlertsService,
    private route: ActivatedRoute,
    private router: Router,
    public permissions: PermissionsService
  ) {}

  /** El ítem seleccionado aún no tiene movimientos: admite saldo inicial. */
  openingEligible = false;

  ngOnInit(): void {
    // Obtener codePrefix desde sessionStorage
    this.clientCode = sessionStorage.getItem('codePrefix') || 'CYN';
    
    // Verificar si viene desde productos o materiales compuestos
    this.route.queryParams.subscribe(params => {
      if (params['type'] && params['code']) {
        this.entityType = params['type'];
        const fullCode = params['code'];
        
        // Si el código ya tiene el formato completo (JMY-T-00005)
        if (fullCode.includes('-')) {
          const codeParts = fullCode.split('-');
          if (codeParts.length >= 3) {
            this.clientCode = codeParts[0];
            this.searchTerm = codeParts[2];
          }
        } else {
          // Si solo viene el número
          this.searchTerm = fullCode;
        }
        
        this.searchType = 'code';
        setTimeout(() => this.search(), 100);
      }
    });
  }

  loadMaterials(): void {
    this.materialService.getAllMaterials().subscribe({
      next: (response) => {
        this.materials = response.data.map((m: Material) => ({
          id: m.id,
          code: m.strCode || 'N/A',
          name: m.name,
          supplier: 'N/A',
          location: m.location,
          stockMin: m.stockMin,
          stockMax: m.stockMax,
          balance: m.currentStock || 0,
          price: m.price,
          measureUnit: m.measurementUnit, dischargeUnit: m.dischargeUnit, packSize: m.packSize
        }));
        if (this.materials.length > 0) {
          this.selectedMaterial = this.materials[0];
        }
      },
      error: () => {
        // Using mock data
      }
    });
  }

  search(): void {
    if (!this.searchTerm) {
      Swal.fire('Advertencia', 'Por favor ingrese un término de búsqueda', 'warning');
      return;
    }

    // Cargar según el tipo de entidad
    if (this.entityType === 'material') {
      this.searchMaterials();
    } else if (this.entityType === 'composite') {
      this.searchCompositeMaterials();
    } else if (this.entityType === 'product') {
      this.searchProducts();
    }
  }

  searchMaterials(): void {
    if (this.materials.length === 0) {
      this.materialService.getAllMaterials().subscribe({
        next: (response) => {
          this.materials = response.data.map((m: Material) => ({
            id: m.id,
            code: m.strCode || 'N/A',
            name: m.name,
            supplier: 'N/A',
            location: m.location,
            stockMin: m.stockMin,
            stockMax: m.stockMax,
            balance: m.currentStock || 0,
            price: m.price,
            measureUnit: m.measurementUnit, dischargeUnit: m.dischargeUnit, packSize: m.packSize,
            entityType: 'material'
          }));
          this.performSearch();
        },
        error: () => {
          Swal.fire('Error', 'No se pudieron cargar los materiales', 'error');
        }
      });
    } else {
      this.performSearch();
    }
  }

  searchCompositeMaterials(): void {
    this.materialService.getTransformedMaterials().subscribe({
      next: (response) => {
        this.materials = response.map((m: any) => ({
          id: m.strId,
          code: m.strCode || 'N/A',
          name: m.strName,
          supplier: 'N/A',
          location: m.strLocation,
          stockMin: m.ingMinStock,
          stockMax: m.ingMaxStock,
          balance: m.ingQuantity || 0,
          price: m.fltPrice,
          measureUnit: m.strUnitMeasure, dischargeUnit: m.strDischargeUnit, packSize: m.intPackSize,
          entityType: 'composite'
        }));
        this.performSearch();
      },
      error: () => {
        Swal.fire('Error', 'No se pudieron cargar los materiales compuestos', 'error');
      }
    });
  }

  searchProducts(): void {
    this.http.get<any>(`${this.baseUrl}/products`, { params: { limit: '5000' } }).subscribe({
      next: (response) => {
        const products = response.data || response;
        this.materials = products.map((p: any) => ({
          id: p.strId,
          code: p.strCode || 'N/A',
          name: p.strName,
          supplier: 'N/A',
          location: p.strLocation,
          stockMin: p.ingStockMin,
          stockMax: p.ingStockMax,
          balance: p.ingQuantity || 0,
          price: p.fltPrice,
          measureUnit: p.strMeasurementUnit,
          entityType: 'product'
        }));
        this.performSearch();
      },
      error: () => {
        Swal.fire('Error', 'No se pudieron cargar los productos', 'error');
      }
    });
  }

  performSearch(): void {
    let searchValue = this.searchTerm;
    
    // Autocompletar con ceros si es búsqueda por código
    if (this.searchType === 'code' && searchValue) {
      // Verificar si el código ya tiene algún prefijo
      const hasPrefix = searchValue.includes('-M-') || searchValue.includes('-T-') || searchValue.includes('-P-');
      
      if (!hasPrefix) {
        searchValue = searchValue.padStart(5, '0');
        this.searchTerm = searchValue;
      }
    }
    
    const filtered = this.materials.filter(m => {
      if (this.searchType === 'code') {
        return m.code?.toLowerCase().includes(searchValue.toLowerCase());
      } else {
        // Coincidencia parcial, no exacta: complementa el select con filtro
        // (si el usuario escribe Enter en vez de elegir una sugerencia).
        return m.name?.toLowerCase().includes(searchValue.toLowerCase());
      }
    });

    if (filtered.length > 0) {
      this.selectedMaterial = filtered[0];
      this.loadMovements(filtered[0].id);
    } else {
      Swal.fire('No encontrado', 'No se encontró ningún registro con los criterios de búsqueda', 'info');
    }
  }

  clearSearch(): void {
    this.searchTerm = '';
    this.selectedMaterial = null;
    this.movements = [];
    this.materials = [];
    this.nameSuggestions = [];
    this.showNameSuggestions = false;
  }

  onSearchTypeChange(): void {
    this.searchTerm = '';
    this.nameSuggestions = [];
    this.showNameSuggestions = false;
  }

  onEntityTypeChange(): void {
    this.searchTerm = '';
    this.selectedMaterial = null;
    this.movements = [];
    this.materials = [];
    this.nameSuggestions = [];
    this.showNameSuggestions = false;
  }

  /** Se dispara al escribir en el campo de búsqueda por Nombre: filtra en vivo. */
  onNameInput(): void {
    if (this.searchType !== 'name') return;
    const term = this.searchTerm.trim();
    if (!term) {
      this.nameSuggestions = [];
      this.showNameSuggestions = false;
      return;
    }
    if (this.materials.length === 0) {
      this.loadMaterialsForSuggestions();
      return;
    }
    this.filterNameSuggestions();
  }

  onNameInputFocus(): void {
    if (this.searchType === 'name' && this.searchTerm.trim()) {
      this.onNameInput();
    }
  }

  /** Retraso corto para que el click sobre una sugerencia se registre antes de ocultar la lista. */
  onNameInputBlur(): void {
    setTimeout(() => (this.showNameSuggestions = false), 150);
  }

  private filterNameSuggestions(): void {
    const term = this.searchTerm.trim().toLowerCase();
    this.nameSuggestions = this.materials
      .filter(m => m.name?.toLowerCase().includes(term))
      .slice(0, 15);
    this.showNameSuggestions = this.nameSuggestions.length > 0;
  }

  /** Carga la lista del tipo de entidad activo (sin disparar la búsqueda/alerta) solo para armar las sugerencias. */
  private loadMaterialsForSuggestions(): void {
    if (this.entityType === 'material') {
      this.materialService.getAllMaterials().subscribe({
        next: (response) => {
          this.materials = response.data.map((m: Material) => ({
            id: m.id, code: m.strCode || 'N/A', name: m.name, supplier: 'N/A',
            location: m.location, stockMin: m.stockMin, stockMax: m.stockMax,
            balance: m.currentStock || 0, price: m.price, measureUnit: m.measurementUnit, dischargeUnit: m.dischargeUnit, packSize: m.packSize,
            entityType: 'material'
          }));
          this.filterNameSuggestions();
        },
        error: () => {}
      });
    } else if (this.entityType === 'composite') {
      this.materialService.getTransformedMaterials().subscribe({
        next: (response: any) => {
          this.materials = response.map((m: any) => ({
            id: m.strId, code: m.strCode || 'N/A', name: m.strName, supplier: 'N/A',
            location: m.strLocation, stockMin: m.ingMinStock, stockMax: m.ingMaxStock,
            balance: m.ingQuantity || 0, price: m.fltPrice, measureUnit: m.strUnitMeasure, dischargeUnit: m.strDischargeUnit, packSize: m.intPackSize,
            entityType: 'composite'
          }));
          this.filterNameSuggestions();
        },
        error: () => {}
      });
    } else if (this.entityType === 'product') {
      this.http.get<any>(`${this.baseUrl}/products`, { params: { limit: '5000' } }).subscribe({
        next: (response) => {
          const products = response.data || response;
          this.materials = products.map((p: any) => ({
            id: p.strId, code: p.strCode || 'N/A', name: p.strName, supplier: 'N/A',
            location: p.strLocation, stockMin: p.ingStockMin, stockMax: p.ingStockMax,
            balance: p.ingQuantity || 0, price: p.fltPrice, measureUnit: p.strMeasurementUnit,
            entityType: 'product'
          }));
          this.filterNameSuggestions();
        },
        error: () => {}
      });
    }
  }

  /** El usuario elige una sugerencia del select con filtro: selecciona directo, sin pasar por performSearch(). */
  selectNameSuggestion(material: any): void {
    this.searchTerm = material.name;
    this.showNameSuggestions = false;
    this.nameSuggestions = [];
    this.selectMaterial(material);
  }

  loadSuppliers(): void {
    this.supplierService.getSuppliers().subscribe({
      next: (data) => {
        this.suppliers = data;
        this.filteredSuppliers = data;
      },
      error: () => {
        this.suppliers = [];
        this.filteredSuppliers = [];
      }
    });
  }

  filterSuppliers(): void {
    this.filteredSuppliers = this.suppliers.filter(s =>
      s.name.toLowerCase().includes(this.supplierFilter.toLowerCase())
    );
  }

  toggleCreateSupplier(): void {
    this.showCreateSupplier = !this.showCreateSupplier;
  }

  createSupplier(): void {
    if (!this.newSupplier.name || !this.newSupplier.contactName) {
      Swal.fire('Error', 'Complete los campos obligatorios', 'error');
      return;
    }

    this.supplierService.createSupplier({
      ...this.newSupplier,
      status: 'active'
    }).subscribe({
      next: (supplier) => {
        this.suppliers.push(supplier);
        this.filteredSuppliers = this.suppliers;
        this.entryData.supplierId = supplier.id;
        this.showCreateSupplier = false;
        this.resetSupplierForm();
        Swal.fire('Éxito', 'Proveedor creado correctamente', 'success');
      },
      error: (err) => {
        if (err?.error?.error === 'LIMIT_REACHED') {
          Swal.fire({
            icon: 'warning',
            title: 'Límite de paquete alcanzado',
            html: `Has alcanzado el límite de <strong>${err.error.resource}</strong> permitidos en tu plan.<br><br>` +
                  `<span style="font-size:0.9em;">Límite: <strong>${err.error.limit}</strong> | Actual: <strong>${err.error.currentCount}</strong></span><br><br>` +
                  `Actualiza tu paquete para crear más proveedores.`,
            confirmButtonText: 'Entendido',
            confirmButtonColor: '#6600CC'
          });
        } else if (err?.error?.error === 'CONTRACT_INACTIVE') {
          Swal.fire({
            icon: 'warning',
            title: 'Contrato inactivo',
            text: 'No se encontró un contrato activo. Contacta al administrador.',
            confirmButtonText: 'Entendido'
          });
        } else {
          Swal.fire('Error', err?.error?.message || 'No se pudo crear el proveedor', 'error');
        }
      }
    });
  }

  resetSupplierForm(): void {
    this.newSupplier = {
      name: '',
      contactName: '',
      address: '',
      documentType: '',
      documentNumber: '',
      contactEmail: '',
      contactPhone: ''
    };
  }

  closeEntryModal(): void {
    this.showEntryModal = false;
    this.currentStep = 1;
    this.entryData = {
      date: todayLocal(),
      quantity: 0,
      unitValue: 0,
      totalPurchaseValue: 0,
      supplierId: '',
      document: '',
      expirationDate: ''
    };
    this.showCreateSupplier = false;
    this.resetSupplierForm();
  }

  nextStep(): void {
    if (this.currentStep < 3) {
      this.currentStep++;
    }
  }

  previousStep(): void {
    if (this.currentStep > 1) {
      this.currentStep--;
    }
  }

  canProceedToNextStep(): boolean {
    if (this.currentStep === 1) {
      return !!this.entryData.supplierId;
    }
    if (this.currentStep === 2) {
      return this.entryData.quantity > 0 && this.entryData.unitValue > 0 && !!this.entryData.document;
    }
    return false;
  }

  saveEntry(): void {
    // Verificar autenticación
    const token = sessionStorage.getItem('authToken');
    if (!token) {
      Swal.fire('Error', 'Sesión expirada. Por favor inicie sesión nuevamente.', 'error');
      return;
    }

    const purchaseData = {
      materialId: this.selectedMaterial.id,
      supplierId: this.entryData.supplierId,
      date: this.entryData.date,
      quantity: this.entryData.quantity,
      unitPrice: this.entryData.unitValue,
      document: this.entryData.document,
      expirationDate: this.entryData.expirationDate || null
    };

    this.http.post(`${this.baseUrl}/purchases`, purchaseData).subscribe({
      next: () => {
        this.closeEntryModal();
        Swal.fire('Éxito', 'Entrada registrada correctamente', 'success');
        // Recargar movimientos (esto actualizará automáticamente el balance y precio)
        this.loadMovements(this.selectedMaterial.id);
        // El stock cambió: refrescar el badge de alertas del sidebar (Materiales).
        this.stockAlertsService.refreshAlerts();
      },
      error: (error) => {
        console.error('Error al guardar entrada:', error);
        Swal.fire('Error', 'No se pudo registrar la entrada', 'error');
      }
    });
  }

  getSupplierName(): string {
    return this.suppliers.find(s => s.id === this.entryData.supplierId)?.name || 'N/A';
  }

  selectMaterial(material: any): void {
    this.selectedMaterial = material;
    this.loadMovements(material.id);
    this.checkOpening();
  }

  // ─── Saldo inicial (existencias sin documento al empezar a usar InOut) ───

  private get openingUrl(): string {
    return `${this.baseUrl}/inventory-movements/opening-balance`;
  }

  /** ¿El ítem seleccionado admite saldo inicial? (solo administradores, sin movimientos) */
  checkOpening(): void {
    this.openingEligible = false;
    const item = this.selectedMaterial;
    if (!item || !this.permissions.isAdmin) return;
    this.http.get<{ eligible: boolean }>(`${this.openingUrl}/status/${item.entityType}/${item.id}`).subscribe({
      next: (r) => { if (this.selectedMaterial?.id === item.id) this.openingEligible = !!r?.eligible; },
      error: () => {},
    });
  }

  private todayIso(): string {
    return todayLocal();
  }

  registerOpening(): void {
    const item = this.selectedMaterial;
    if (!item) return;
    const unit = shortUnit(item.measureUnit) || 'unidades';
    const esc = (s: string) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c] as string));
    Swal.fire({
      title: 'Saldo inicial',
      html: `
        <div style="text-align:left;font-size:14px;">
          <p style="margin-bottom:6px"><strong>${esc(item.name)}</strong> (${esc(item.code)})</p>
          <p style="font-size:12px;color:#6b7280;margin-bottom:12px">Lo que tienes hoy en bodega y no tiene factura ni remisión. Se registra una sola vez; después las diferencias se corrigen con compras o con el conteo físico.</p>
          <label style="display:block;margin-bottom:4px;font-weight:600;font-size:12px;">Cantidad en existencia (${esc(unit)})</label>
          <input id="ob-qty" type="number" min="0.01" step="0.01" class="swal2-input" style="margin:0 0 12px;width:100%;">
          <label style="display:block;margin-bottom:4px;font-weight:600;font-size:12px;">Costo unitario estimado (por ${esc(unit)})</label>
          <input id="ob-cost" type="number" min="0" step="0.01" class="swal2-input" style="margin:0 0 4px;width:100%;">
          <small style="display:block;color:#6b7280;font-size:11px;margin-bottom:12px">Sin factura: usa lo que costaría comprarlo hoy o la última compra conocida. Con este costo se calculan la producción y los márgenes.</small>
          <label style="display:block;margin-bottom:4px;font-weight:600;font-size:12px;">Fecha de corte</label>
          <input id="ob-date" type="date" class="swal2-input" value="${this.todayIso()}" max="${this.todayIso()}" style="margin:0 0 12px;width:100%;">
          <label style="display:block;margin-bottom:4px;font-weight:600;font-size:12px;">Observaciones (opcional)</label>
          <input id="ob-notes" type="text" maxlength="120" class="swal2-input" placeholder="Ej: conteo del 1 de octubre" style="margin:0;width:100%;">
        </div>`,
      showCancelButton: true,
      confirmButtonText: 'Registrar saldo inicial',
      cancelButtonText: 'Cancelar',
      confirmButtonColor: '#0d6efd',
      preConfirm: () => {
        const quantity = parseFloat((document.getElementById('ob-qty') as HTMLInputElement).value);
        const costRaw = (document.getElementById('ob-cost') as HTMLInputElement).value;
        const unitCost = parseFloat(costRaw);
        const date = (document.getElementById('ob-date') as HTMLInputElement).value;
        const notes = (document.getElementById('ob-notes') as HTMLInputElement).value;
        if (!quantity || quantity <= 0) { Swal.showValidationMessage('Ingresa una cantidad mayor que cero'); return false; }
        if (costRaw === '' || isNaN(unitCost) || unitCost < 0) { Swal.showValidationMessage('Ingresa el costo unitario (estimado si no hay factura)'); return false; }
        if (date && date > this.todayIso()) { Swal.showValidationMessage('La fecha de corte no puede ser futura'); return false; }
        return { quantity, unitCost, date, notes };
      },
    }).then((result) => {
      if (!result.isConfirmed || !result.value) return;
      const v = result.value;
      this.http.post<any>(this.openingUrl, { items: [{ type: item.entityType, id: item.id, ...v }] }).subscribe({
        next: (r) => {
          const res = r?.results?.[0];
          if (!res?.ok) {
            Swal.fire('No se registró', res?.error || 'Intenta de nuevo.', 'error');
            return;
          }
          this.openingEligible = false;
          item.balance = v.quantity;
          item.price = v.unitCost;
          this.loadMovements(item.id);
          this.stockAlertsService.refreshAlerts();
          Swal.fire({ icon: 'success', title: 'Saldo inicial registrado', html: `Existencia: <strong>${this.formatNumber(v.quantity)} ${esc(unit)}</strong> a <strong>$${this.formatNumber(v.unitCost)}</strong> c/u (costo estimado).` });
        },
        error: (err) => Swal.fire('Error', err?.error?.message || 'No se pudo registrar el saldo inicial', 'error'),
      });
    });
  }

  /** Saldos iniciales por Excel: plantilla con los ítems sin movimientos y carga del archivo. */
  openBulkOpening(): void {
    Swal.fire({
      title: 'Saldos iniciales',
      html: `
        <div style="text-align:left;font-size:14px;line-height:1.5">
          <p>Para lo que ya tienes en bodega al empezar a usar InOut y <strong>no tiene documentos</strong> (factura, remisión).</p>
          <ol style="padding-left:18px;margin:0">
            <li>Descarga la plantilla: trae listados los materiales, materiales compuestos y productos <strong>sin movimientos</strong>.</li>
            <li>Llena <strong>Cantidad</strong> y <strong>Costo unitario</strong> (estimado si no hay factura). Deja en blanco lo que no tengas.</li>
            <li>Súbela aquí. Cada ítem recibe su saldo inicial una sola vez.</li>
          </ol>
        </div>`,
      showDenyButton: true,
      showCancelButton: true,
      confirmButtonText: '⬇ Descargar plantilla',
      denyButtonText: '⬆ Subir archivo',
      cancelButtonText: 'Cerrar',
      confirmButtonColor: '#198754',
      denyButtonColor: '#0d6efd',
    }).then((r) => {
      if (r.isConfirmed) this.downloadOpeningTemplate();
      else if (r.isDenied) this.uploadOpeningFile();
    });
  }

  private downloadOpeningTemplate(): void {
    this.http.get(`${this.openingUrl}/template`, { responseType: 'blob' }).subscribe({
      next: (blob) => {
        const url = window.URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `saldos_iniciales_${this.todayIso()}.xlsx`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        window.URL.revokeObjectURL(url);
      },
      error: () => Swal.fire('Error', 'No se pudo descargar la plantilla', 'error'),
    });
  }

  private uploadOpeningFile(): void {
    Swal.fire({
      title: 'Subir saldos iniciales',
      input: 'file',
      inputAttributes: { accept: '.xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' },
      showCancelButton: true,
      confirmButtonText: 'Registrar',
      cancelButtonText: 'Cancelar',
      inputValidator: (file) => (!file ? 'Selecciona el archivo de la plantilla' : null),
    }).then((r) => {
      if (!r.isConfirmed || !r.value) return;
      const form = new FormData();
      form.append('file', r.value as File);
      Swal.fire({ title: 'Registrando saldos…', allowEscapeKey: false, didOpen: () => Swal.showLoading() });
      this.http.post<any>(`${this.openingUrl}/upload`, form).subscribe({
        next: (res) => {
          const errors: any[] = res?.errors || [];
          const esc = (s: any) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c] as string));
          const list = errors.slice(0, 30).map((e) => `<li><strong>Fila ${e.row ?? '?'}</strong> ${esc(e.code || '')} ${esc(e.name || '')}: ${esc(e.error)}</li>`).join('');
          Swal.fire({
            icon: errors.length ? (res?.applied ? 'warning' : 'error') : 'success',
            title: `${res?.applied || 0} saldo(s) inicial(es) registrado(s)`,
            html: `${res?.skipped ? `<p>${res.skipped} fila(s) sin cantidad se omitieron.</p>` : ''}`
              + (errors.length ? `<p style="text-align:left;margin-bottom:4px"><strong>${errors.length} fila(s) con error:</strong></p><ul style="text-align:left;font-size:12px;max-height:220px;overflow:auto;padding-left:18px">${list}</ul>${errors.length > 30 ? '<p style="font-size:12px">…y más. Corrige y vuelve a subir: los ya registrados no se duplican.</p>' : ''}` : ''),
          });
          if (this.selectedMaterial) { this.loadMovements(this.selectedMaterial.id); this.checkOpening(); }
          this.stockAlertsService.refreshAlerts();
        },
        error: (err) => Swal.fire('Error', err?.error?.message || 'No se pudo procesar el archivo', 'error'),
      });
    });
  }

  /** Movimiento de inventory_movements para el kardex (respeta si es entrada o salida). */
  private inventoryMovementRow(m: any, entrySupplier: string): any {
    const isIn = m.strType === 'IN';
    const opening = m.strReason === 'OPENING_BALANCE';
    return {
      date: m.dtmDate || m.dtmCreationDate,
      datetime: new Date(m.dtmCreationDate).getTime(),
      type: isIn ? 'entry' : 'output',
      quantity: m.fltQuantity,
      unitValue: m.fltUnitPrice,
      totalPrice: m.fltQuantity * m.fltUnitPrice,
      supplier: isIn ? (opening ? 'Saldo inicial (sin documento)' : m.strReason === 'ADJUSTMENT' ? 'Ajuste de inventario' : entrySupplier) : '',
      concept: m.strNotes || (isIn ? 'Entrada' : 'Salida'),
      opening,
      balanceQuantity: 0,
      balanceUnitValue: 0,
      balancePrice: 0,
    };
  }

  loadMovements(materialId: string): void {
    if (this.selectedMaterial.entityType === 'material') {
      this.loadMaterialMovements(materialId);
    } else if (this.selectedMaterial.entityType === 'composite') {
      this.loadCompositeMovements(materialId);
    } else if (this.selectedMaterial.entityType === 'product') {
      this.loadProductMovements(materialId);
    }
  }

  loadMaterialMovements(materialId: string): void {
    const purchases$ = this.http.get<any[]>(`${this.baseUrl}/purchases/material/${materialId}`);
    const inventoryMovements$ = this.http.get<any[]>(`${this.baseUrl}/inventory-movements/material/${materialId}`);

    Promise.all([purchases$.toPromise(), inventoryMovements$.toPromise()]).then(([purchases, inventoryMovements]) => {
      this.processMovements(purchases, inventoryMovements);
      // Actualizar balance y precio del material desde el último movimiento
      if (this.movements.length > 0) {
        const lastMovement = this.movements[0];
        this.selectedMaterial.balance = lastMovement.balanceQuantity;
        this.selectedMaterial.price = lastMovement.balanceUnitValue;
      }
    }).catch(() => {
      this.movements = [];
    });
  }

  loadCompositeMovements(materialId: string): void {
    // Cargar movimientos desde inventory_movements
    this.http.get<any[]>(`${this.baseUrl}/inventory-movements/transformed-material/${materialId}`).subscribe({
      next: (movements) => {
        const allMovements: any[] = [];
        
        if (movements && movements.length > 0) {
          movements.forEach(movement => {
            const row = this.inventoryMovementRow(movement, 'Producción Interna');
            if (row.type === 'entry' && !movement.strNotes && !row.opening) row.concept = 'Entrada por producción';
            allMovements.push(row);
          });
        }
        
        this.calculateBalances(allMovements);
      },
      error: () => {
        this.movements = [];
      }
    });
  }

  calculateBalances(allMovements: any[]): void {
    // Ordenar por fecha y hora ascendente para calcular saldos
    allMovements.sort((a, b) => a.datetime - b.datetime);

    // Calcular saldos con precio promedio ponderado
    let runningBalance = 0;
    let runningValue = 0;
    
    allMovements.forEach(mov => {
      if (mov.type === 'entry') {
        runningBalance += Number(mov.quantity) || 0;
        runningValue += Number(mov.totalPrice) || 0;
      } else if (mov.type === 'output') {
        const avgPrice = runningBalance > 0 ? runningValue / runningBalance : (Number(mov.unitValue) || 0);
        runningBalance -= Number(mov.quantity) || 0;
        runningValue -= (Number(mov.quantity) || 0) * avgPrice;
        // Kardex por promedio ponderado: la salida se valora a su costo, no al
        // precio de venta (fltUnitPrice de una venta es lo que pagó el cliente)
        mov.unitValue = avgPrice;
        mov.totalPrice = (Number(mov.quantity) || 0) * avgPrice;
      }
      
      mov.balanceQuantity = runningBalance;
      mov.balanceUnitValue = runningBalance > 0 ? runningValue / runningBalance : 0;
      mov.balancePrice = runningValue;
    });

    // Ordenar por fecha y hora descendente para mostrar
    allMovements.sort((a, b) => b.datetime - a.datetime);

    this.movements = allMovements;
    this.page = 0;
  }

  loadProductMovements(materialId: string): void {
    const entries$ = this.http.get<any[]>(`${this.baseUrl}/products/${materialId}/movements`);
    const outputs$ = this.http.get<any[]>(`${this.baseUrl}/inventory-movements/product/${materialId}`);

    Promise.all([entries$.toPromise(), outputs$.toPromise()]).then(([entries, outputs]) => {
      this.processMovements(entries, outputs);
    }).catch(() => {
      this.movements = [];
    });
  }

  processMovements(entries: any[] | undefined, outputs: any[] | undefined): void {
    const allMovements: any[] = [];

    // Agregar entradas
    if (entries) {
      entries.forEach(entry => {
        allMovements.push({
          date: entry.dtmDate || entry.dtmCreationDate,
          datetime: new Date(entry.dtmCreationDate).getTime(),
          type: 'entry',
          quantity: entry.fltQuantity || entry.ingQuantity,
          unitValue: entry.fltUnitPrice || entry.fltPrice,
          totalPrice: (entry.fltQuantity || entry.ingQuantity) * (entry.fltUnitPrice || entry.fltPrice),
          supplier: entry.supplier?.strName || 'Producción Interna',
          concept: entry.strNotes || 'Entrada por producción',
          expirationDate: entry.dtmExpirationDate || null,
          balanceQuantity: 0,
          balanceUnitValue: 0,
          balancePrice: 0
        });
      });
    }

    // Movimientos de inventario: salidas y también entradas (saldo inicial,
    // conteo físico, cancelaciones). Antes todos se mostraban como salidas.
    if (outputs) {
      outputs.forEach(output => allMovements.push(this.inventoryMovementRow(output, 'Entrada')));
    }

    // Ordenar por fecha y hora ascendente para calcular saldos
    allMovements.sort((a, b) => a.datetime - b.datetime);

    // Calcular saldos con precio promedio ponderado
    let runningBalance = 0;
    let runningValue = 0;
    
    allMovements.forEach(mov => {
      if (mov.type === 'entry') {
        runningBalance += Number(mov.quantity) || 0;
        runningValue += Number(mov.totalPrice) || 0;
      } else if (mov.type === 'output') {
        const avgPrice = runningBalance > 0 ? runningValue / runningBalance : (Number(mov.unitValue) || 0);
        runningBalance -= Number(mov.quantity) || 0;
        runningValue -= (Number(mov.quantity) || 0) * avgPrice;
        // Kardex por promedio ponderado: la salida se valora a su costo, no al
        // precio de venta (fltUnitPrice de una venta es lo que pagó el cliente)
        mov.unitValue = avgPrice;
        mov.totalPrice = (Number(mov.quantity) || 0) * avgPrice;
      }
      
      mov.balanceQuantity = runningBalance;
      mov.balanceUnitValue = runningBalance > 0 ? runningValue / runningBalance : 0;
      mov.balancePrice = runningValue;
    });

    // Ordenar por fecha y hora descendente para mostrar
    allMovements.sort((a, b) => b.datetime - a.datetime);

    this.movements = allMovements;
    this.page = 0;
  }

  /**
   * Unidades que trae cada paquete/caja del material (null si no se compra por
   * paquetes). El stock y el costo se llevan por paquete; esto es solo para
   * mostrar también el valor de cada unidad (2 paquetes de 6 por $14.400 =
   * $7.200 el paquete = $1.200 la unidad).
   */
  get entryUnitsPerPack(): number | null {
    const m = this.selectedMaterial;
    if (!m || !isPackUnit(m.measureUnit)) return null;
    const n = convertUnits(1, m.measureUnit, 'units', m.packSize);
    return Number.isFinite(n) && n > 1 ? n : null;
  }

  /** Valor de cada unidad del paquete en la entrada. */
  get entryValuePerUnit(): number {
    const n = this.entryUnitsPerPack;
    return n ? this.entryData.unitValue / n : 0;
  }

  /** "paquete" / "caja" según la unidad del material. */
  get entryPackName(): string {
    return this.selectedMaterial?.measureUnit === 'box' ? 'caja' : 'paquete';
  }

  calculateUnitValue(): void {
    if (this.entryData.quantity > 0 && this.entryData.totalPurchaseValue > 0) {
      this.entryData.unitValue = this.entryData.totalPurchaseValue / this.entryData.quantity;
    } else {
      this.entryData.unitValue = 0;
    }
  }

  newEntry(): void {
    if (!this.selectedMaterial) {
      Swal.fire('Advertencia', 'Por favor seleccione un registro primero', 'warning');
      return;
    }
    
    if (this.entityType === 'composite') {
      // Producir más con la receta: solo se indica la cantidad a producir
      this.loadCompositeRecipe();
    } else if (this.entityType === 'product') {
      this.loadProductIngredients();
      this.showProductEntryModal = true;
    } else {
      this.showEntryModal = true;
      this.currentStep = 1;
      this.loadSuppliers();
    }
  }

  loadProductIngredients(): void {
    const productId = this.selectedMaterial.id;
    
    this.http.get<any[]>(`${this.baseUrl}/products/${productId}/ingredients`).subscribe({
      next: (ingredients) => {
        this.productIngredients = ingredients.map(ing => ({
          name: ing.name,
          quantity: ing.quantity,
          unit: ing.unit,
          // quantityInStockUnit: la cantidad de receta (unidad de descarga)
          // ya convertida a la unidad de medida del stock (backend). Se usa
          // para costear y comparar contra el stock disponible; si el
          // backend no la trae (ambiente sin actualizar), se asume 1:1.
          quantityInStockUnit: ing.quantityInStockUnit ?? ing.quantity,
          stock: ing.stock,
          stockUnit: ing.stockUnit || ing.unit,
          unitPrice: ing.unitPrice,
          type: ing.type
        }));
        
        console.log('Ingredientes cargados:', this.productIngredients);
        this.calculateProductCost();
      },
      error: (err) => {
        console.error('Error cargando ingredientes:', err);
        this.productIngredients = [];
      }
    });
  }

  get isCompositeEntry(): boolean {
    return this.entityType === 'composite';
  }

  /** Unidad de lo que se produce: la del compuesto o "unidades" en productos. */
  get productionUnit(): string {
    if (!this.isCompositeEntry) return 'unidades';
    const u = this.compositeRecipe?.strUnitMeasure || '';
    return ({ units: 'und', pcs: 'pzs', doz: 'doc', pack: 'paq', box: 'cajas' } as Record<string, string>)[u] || u;
  }

  /**
   * Receta del compuesto: cuánto rinde y cuánto de cada material se usa por
   * unidad producida. Sin rendimiento (compuestos anteriores) hay que
   * completarla antes de producir.
   */
  loadCompositeRecipe(): void {
    const id = this.selectedMaterial.id;
    this.http.get<any>(`${this.baseUrl}/materials-t/${id}/recipe`).subscribe({
      next: (r) => {
        if (!r?.fltRecipeYield) {
          Swal.fire({
            icon: 'info',
            title: 'Completa la receta',
            text: 'Indica cuánto rinde la receta de este material compuesto. Después solo tendrás que escribir la cantidad a producir.',
            showCancelButton: true,
            confirmButtonText: 'Completar receta',
            cancelButtonText: 'Cancelar',
          }).then((res) => {
            if (res.isConfirmed) this.router.navigate(['/materials'], { queryParams: { edit: id, step: 3 } });
          });
          return;
        }
        this.compositeRecipe = { fltRecipeYield: Number(r.fltRecipeYield), strUnitMeasure: r.strUnitMeasure, laborCost: Number(r.fltRecipeLaborCost) || 0 };
        this.productIngredients = (r.components || []).map((c: any) => ({
          name: c.name,
          quantity: c.quantity,
          unit: c.unit,
          // Por cada unidad producida, en la unidad del stock del material
          quantityInStockUnit: Number(c.perUnitInStockUnit) || 0,
          stock: Number(c.stock) || 0,
          stockUnit: c.stockUnit || c.unit,
          unitPrice: Number(c.unitPrice) || 0,
          type: 'material',
        }));
        this.productEntryData.quantity = Number(r.fltRecipeYield);
        this.calculateProductCost();
        this.showProductEntryModal = true;
      },
      error: () => Swal.fire('Error', 'No se pudo cargar la receta', 'error'),
    });
  }

  /** Total a descontar de un ingrediente para la cantidad a producir. */
  ingredientNeed(ing: any): number {
    return Math.round(ing.quantityInStockUnit * this.productEntryData.quantity * 10000) / 10000;
  }

  closeProductEntryModal(): void {
    this.showProductEntryModal = false;
    this.productStep = 1;
    this.productEntryData = {
      date: todayLocal(),
      quantity: 0,
      batchReference: '',
      unitCost: 0
    };
    this.productIngredients = [];
    this.compositeRecipe = null;
  }

  calculateProductCost(): void {
    let totalCost = 0;
    this.productIngredients.forEach(ing => {
      // unitPrice está por unidad de MEDIDA (stock), no de descarga.
      const cost = ing.quantityInStockUnit * ing.unitPrice;
      console.log(`${ing.name}: ${ing.quantityInStockUnit} ${ing.stockUnit} × ${ing.unitPrice} = ${cost}`);
      totalCost += cost;
    });
    // Compuesto: la mano de obra de una tanda se reparte entre lo que rinde
    if (this.isCompositeEntry && this.compositeRecipe?.fltRecipeYield) {
      totalCost += this.compositeRecipe.laborCost / this.compositeRecipe.fltRecipeYield;
    }
    this.productEntryData.unitCost = totalCost;
    console.log('Costo unitario total:', totalCost);
  }

  canProceedProductStep(): boolean {
    if (this.productStep === 1) {
      const hasDate = !!this.productEntryData.date;
      const hasQuantity = this.productEntryData.quantity > 0;
      const hasStock = this.productIngredients.every(ing => ing.stock >= this.ingredientNeed(ing));
      return hasDate && hasQuantity && hasStock;
    }
    return false;
  }

  productNextStep(): void {
    if (this.productStep < 2) {
      this.productStep++;
    }
  }

  productPreviousStep(): void {
    if (this.productStep > 1) {
      this.productStep--;
    }
  }

  saveProductEntry(): void {
    if (this.productEntryData.quantity <= 0) {
      Swal.fire('Error', 'La cantidad debe ser mayor a 0', 'error');
      return;
    }

    if (this.isCompositeEntry) {
      this.saveCompositeProduction();
      return;
    }

    const productionData = {
      productId: this.selectedMaterial.id,
      date: this.productEntryData.date,
      quantity: this.productEntryData.quantity,
      batchReference: this.productEntryData.batchReference
    };

    this.http.post(`${this.baseUrl}/products/production`, productionData).subscribe({
      next: (response: any) => {
        // Actualizar el balance del producto
        if (response.product) {
          this.selectedMaterial.balance = parseFloat(response.product.ingQuantity.toString());
        }
        
        // Recargar movimientos
        this.loadMovements(this.selectedMaterial.id);
        // El stock cambió: refrescar el badge de alertas del sidebar (Productos/Materiales).
        this.stockAlertsService.refreshAlerts();

        Swal.fire('Éxito', 'Producción registrada correctamente', 'success');
        this.closeProductEntryModal();
      },
      error: () => {
        Swal.fire('Error', 'No se pudo registrar la producción', 'error');
      }
    });
  }

  /** Producir el compuesto: el servidor descuenta la receta escalada. */
  private saveCompositeProduction(): void {
    if (this.savingProduction) return;
    this.savingProduction = true;
    const id = this.selectedMaterial.id;
    this.http.post<any>(`${this.baseUrl}/materials-t/${id}/produce`, {
      quantity: Number(this.productEntryData.quantity),
      date: this.productEntryData.date,
    }).subscribe({
      next: (r) => {
        this.savingProduction = false;
        if (r?.ingQuantity !== undefined) this.selectedMaterial.balance = Number(r.ingQuantity);
        this.loadMovements(id);
        this.stockAlertsService.refreshAlerts();
        Swal.fire('Éxito', 'Producción registrada: se descontaron los materiales de la receta.', 'success');
        this.closeProductEntryModal();
      },
      error: (err) => {
        this.savingProduction = false;
        Swal.fire('Error', err?.error?.message || 'No se pudo registrar la producción', 'error');
      },
    });
  }

  private readonly bm = inject(BusinessModulesService);

  newOutput(): void {
    if (!this.selectedMaterial) {
      Swal.fire('Advertencia', 'Por favor seleccione un material primero', 'warning');
      return;
    }

    // Con documentos de inventario, la salida lleva consecutivo, motivo y lote
    if (this.bm.isOn('stockDocs')) {
      this.router.navigate(['/materials'], { queryParams: { tab: 'movimientos', type: 'OUT', itemType: this.selectedMaterial.entityType, item: this.selectedMaterial.id } });
      return;
    }

    Swal.fire({
      title: 'Ajuste / Salida de Inventario',
      html: `
        <div style="text-align:left;font-size:14px;">
          <p><strong>${this.selectedMaterial.name}</strong> (${this.selectedMaterial.code})</p>
          <p>Stock actual: <strong>${this.selectedMaterial.balance} ${shortUnit(this.selectedMaterial.measureUnit)}</strong></p>
          <hr>
          <label style="display:block;margin-bottom:4px;font-weight:600;font-size:12px;">Motivo</label>
          <select id="swal-reason" class="swal2-input" style="margin:0 0 12px;width:100%;font-size:13px;">
            <option value="ADJUSTMENT">Ajuste de inventario</option>
            <option value="DAMAGE">Merma / Daño</option>
            <option value="RETURN">Devolución a proveedor</option>
            <option value="INTERNAL_USE">Consumo interno</option>
            <option value="OTHER">Otro</option>
          </select>
          <label style="display:block;margin-bottom:4px;font-weight:600;font-size:12px;">Cantidad a descontar</label>
          <input id="swal-quantity" type="number" class="swal2-input" placeholder="0" min="0.01" step="0.01" style="margin:0 0 12px;width:100%;">
          <label style="display:block;margin-bottom:4px;font-weight:600;font-size:12px;">Observaciones</label>
          <textarea id="swal-notes" class="swal2-textarea" placeholder="Descripción del ajuste..." style="margin:0;width:100%;height:60px;font-size:13px;"></textarea>
        </div>
      `,
      showCancelButton: true,
      confirmButtonText: 'Registrar Salida',
      cancelButtonText: 'Cancelar',
      confirmButtonColor: '#dc2626',
      preConfirm: () => {
        const quantity = parseFloat((document.getElementById('swal-quantity') as HTMLInputElement).value);
        const reason = (document.getElementById('swal-reason') as HTMLSelectElement).value;
        const notes = (document.getElementById('swal-notes') as HTMLTextAreaElement).value;
        if (!quantity || quantity <= 0) {
          Swal.showValidationMessage('Ingrese una cantidad válida');
          return false;
        }
        if (quantity > this.selectedMaterial.balance) {
          Swal.showValidationMessage('La cantidad excede el stock disponible');
          return false;
        }
        return { quantity, reason, notes };
      }
    }).then((result) => {
      if (result.isConfirmed && result.value) {
        const { quantity, reason, notes } = result.value;
        const previousStock = this.selectedMaterial.balance;
        const newStock = previousStock - quantity;

        // Register inventory movement
        const idField = this.selectedMaterial.entityType === 'product' ? 'strProductId'
          : this.selectedMaterial.entityType === 'composite' ? 'strTransformedMaterialId' : 'strMaterialId';
        const movementData = {
          strTenantId: '',
          [idField]: this.selectedMaterial.id,
          strType: 'OUT',
          strReason: reason,
          fltQuantity: quantity,
          fltUnitPrice: this.selectedMaterial.price || 0,
          strNotes: notes || `Salida: ${reason}`,
          dtmDate: todayLocal()
        };

        this.http.post(`${this.baseUrl}/inventory-movements`, movementData).subscribe({
          next: () => {
            // Update local balance
            this.selectedMaterial.balance = newStock;
            this.loadMovements(this.selectedMaterial.id);
            // El stock cambió: refrescar el badge de alertas del sidebar (Materiales).
            this.stockAlertsService.refreshAlerts();

            Swal.fire({
              icon: 'success',
              title: 'Salida registrada',
              html: `<p>Se descontaron <strong>${quantity}</strong> unidades.</p><p>Nuevo stock: <strong>${newStock}</strong></p>`,
              showCancelButton: true,
              confirmButtonText: '📄 Nota de Ajuste',
              cancelButtonText: 'Cerrar',
              confirmButtonColor: '#0066CC'
            }).then((pdfResult) => {
              if (pdfResult.isConfirmed) {
                const adjustCode = `AJ-${Date.now().toString().slice(-6)}`;
                this.documentsService.generateAdjustmentNote({
                  adjustmentCode: adjustCode,
                  date: new Date().toISOString(),
                  reason: this.getReasonLabel(reason),
                  items: [{
                    code: this.selectedMaterial.code,
                    name: this.selectedMaterial.name,
                    previousStock: previousStock,
                    newStock: newStock,
                    difference: -quantity,
                    unit: shortUnit(this.selectedMaterial.measureUnit) || 'und'
                  }],
                  authorizedBy: sessionStorage.getItem('user_displayName') || sessionStorage.getItem('user_name') || 'Admin',
                  notes: notes || undefined
                });
              }
            });
          },
          error: (err) => {
            Swal.fire('Error', err.error?.message || 'No se pudo registrar la salida', 'error');
          }
        });
      }
    });
  }

  private getReasonLabel(reason: string): string {
    const labels: Record<string, string> = {
      'ADJUSTMENT': 'Ajuste de inventario',
      'OPENING_BALANCE': 'Saldo inicial',
      'PURCHASE_VOID': 'Compra anulada',
      'DAMAGE': 'Merma / Daño',
      'RETURN': 'Devolución a proveedor',
      'INTERNAL_USE': 'Consumo interno',
      'OTHER': 'Otro'
    };
    return labels[reason] || reason;
  }

  // ── Filas por página según el alto de la pantalla ───────────────────
  // La tabla de movimientos sigue el flujo de la página (debajo del material):
  // caben las filas que hay desde su borde hasta el final de la ventana.
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly fitRows = new FitRows(inject(NgZone), {
    area: () => this.host.nativeElement.querySelector<HTMLElement>('.movements-table-container'),
    item: '.movements-table tbody tr',
    header: 'thead',
    flow: { reserveBelow: 84 }, // paginación (~56 px) + padding inferior de la tarjeta (24 px)
    min: 6,
    onChange: (count) => {
      const firstIndex = this.page * this.pageSize; // conserva el primero visible
      this.pageSize = count;
      this.page = Math.min(Math.max(0, this.totalPages - 1), Math.floor(firstIndex / count));
    },
  });

  ngAfterViewChecked(): void {
    this.fitRows.refresh();
  }

  ngOnDestroy(): void {
    this.fitRows.destroy();
  }

  get paginatedMovements() {
    const start = this.page * this.pageSize;
    return this.movements.slice(start, start + this.pageSize);
  }

  get paginatedMaterials() {
    const start = this.page * this.pageSize;
    return this.materials.slice(start, start + this.pageSize);
  }

  get totalPages() {
    return Math.ceil(this.movements.length / this.pageSize);
  }

  nextPage() {
    if (this.page < this.totalPages - 1) {
      this.page++;
    }
  }

  prevPage() {
    if (this.page > 0) {
      this.page--;
    }
  }

  formatNumber(value: number): string {
    const num = Number(value);
    // Sin valor (ej. movimiento sin costo): guion en vez de "NaN"
    if (value === null || value === undefined || (value as any) === '' || !Number.isFinite(num)) return '—';
    return num.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }

  getMaxRecord(): number {
    return Math.min((this.page + 1) * this.pageSize, this.movements.length);
  }

  getEmptyRows(): number[] {
    const currentPageSize = this.paginatedMovements.length;
    const emptyCount = this.pageSize - currentPageSize;
    return emptyCount > 0 ? Array(emptyCount).fill(0) : [];
  }

  getFilteredMovements(type: string): any[] {
    return this.paginatedMovements.filter(m => m.type === type);
  }

  async exportToExcel(): Promise<void> {
    if (!this.selectedMaterial || this.movements.length === 0) {
      Swal.fire('Advertencia', 'No hay datos para exportar', 'warning');
      return;
    }

    const workbook = new ExcelJS.Workbook();
    const worksheet = workbook.addWorksheet('Kardex');

    // Encabezado del material
    worksheet.mergeCells('A1:L1');
    worksheet.getCell('A1').value = `KARDEX - ${this.selectedMaterial.name}`;
    worksheet.getCell('A1').font = { bold: true, size: 14 };
    worksheet.getCell('A1').alignment = { horizontal: 'center' };

    worksheet.getCell('A2').value = `Código: ${this.selectedMaterial.code}`;
    worksheet.getCell('A3').value = `Ubicación: ${this.selectedMaterial.location}`;
    worksheet.getCell('A4').value = `Stock Actual: ${this.formatNumber(this.selectedMaterial.balance)}`;

    // Encabezados de tabla - Fila 1
    const headerRow1 = worksheet.getRow(6);
    headerRow1.values = ['Fecha', 'ENTRADAS', '', '', '', 'SALIDAS', '', '', '', 'SALDOS', '', ''];
    headerRow1.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    headerRow1.alignment = { horizontal: 'center', vertical: 'middle' };
    headerRow1.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0d6efd' } };
    headerRow1.height = 25;

    // Merge cells para encabezados principales
    worksheet.mergeCells('B6:E6'); // ENTRADAS
    worksheet.mergeCells('F6:I6'); // SALIDAS
    worksheet.mergeCells('J6:L6'); // SALDOS

    // Encabezados de tabla - Fila 2
    const headerRow2 = worksheet.getRow(7);
    headerRow2.values = ['', 'Cantidad', 'Valor unitario', 'Precio', 'Proveedor', 'Cantidad', 'Valor unitario', 'Precio', 'Concepto', 'Cantidad', 'Valor unitario', 'Precio'];
    headerRow2.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    headerRow2.alignment = { horizontal: 'center', vertical: 'middle' };
    headerRow2.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0d6efd' } };
    headerRow2.height = 25;

    // Datos
    let rowIndex = 8;
    this.movements.forEach(mov => {
      const row = worksheet.getRow(rowIndex);
      row.values = [
        new Date(mov.date).toLocaleDateString('es-CO'),
        mov.type === 'entry' ? mov.quantity : '',
        mov.type === 'entry' ? mov.unitValue : '',
        mov.type === 'entry' ? mov.totalPrice : '',
        mov.type === 'entry' ? mov.supplier : '',
        mov.type === 'output' ? mov.quantity : '',
        mov.type === 'output' ? mov.unitValue : '',
        mov.type === 'output' ? mov.totalPrice : '',
        mov.type === 'output' ? mov.concept : '',
        mov.balanceQuantity,
        mov.balanceUnitValue,
        mov.balancePrice
      ];

      // Aplicar colores de fondo
      row.getCell(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFFFFF' } };
      for (let i = 2; i <= 5; i++) {
        row.getCell(i).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE8F4F8' } };
      }
      for (let i = 6; i <= 9; i++) {
        row.getCell(i).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFF4E6' } };
      }
      for (let i = 10; i <= 12; i++) {
        row.getCell(i).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF0F0F0' } };
      }

      // Alineación y bordes
      row.eachCell((cell) => {
        cell.alignment = { horizontal: 'center', vertical: 'middle' };
        cell.border = {
          top: { style: 'thin', color: { argb: 'FFD3D3D3' } },
          left: { style: 'thin', color: { argb: 'FFD3D3D3' } },
          bottom: { style: 'thin', color: { argb: 'FFD3D3D3' } },
          right: { style: 'thin', color: { argb: 'FFD3D3D3' } }
        };
      });

      rowIndex++;
    });

    // Aplicar bordes a encabezados
    [6, 7].forEach(rowNum => {
      const row = worksheet.getRow(rowNum);
      row.eachCell((cell) => {
        cell.border = {
          top: { style: 'thin', color: { argb: 'FFFFFFFF' } },
          left: { style: 'thin', color: { argb: 'FFFFFFFF' } },
          bottom: { style: 'thin', color: { argb: 'FFFFFFFF' } },
          right: { style: 'thin', color: { argb: 'FFFFFFFF' } }
        };
      });
    });

    // Ajustar anchos de columna
    worksheet.columns = [
      { width: 12 }, { width: 12 }, { width: 15 }, { width: 15 }, { width: 20 },
      { width: 12 }, { width: 15 }, { width: 15 }, { width: 40 },
      { width: 12 }, { width: 15 }, { width: 15 }
    ];

    // Generar y descargar archivo
    const buffer = await workbook.xlsx.writeBuffer();
    const blob = new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
    const url = window.URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `Kardex_${this.selectedMaterial.code}_${todayLocal()}.xlsx`;
    a.click();
    window.URL.revokeObjectURL(url);
  }
}
