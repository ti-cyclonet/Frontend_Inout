import { RouterLink } from '@angular/router';
import { EinvoicingSettingsComponent } from './einvoicing-settings.component';
import { BillingProfileSettingsComponent } from './billing-profile-settings.component';
import { SupplierLinkSettingsComponent } from './supplier-link-settings.component';
import { Component, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule, ReactiveFormsModule, FormBuilder, FormGroup, Validators } from '@angular/forms';
import { HttpClient } from '@angular/common/http';
import Swal from 'sweetalert2';
import { environment } from '../../../environments/environment';
import { UiPrefsService } from '../../shared/services/ui-prefs/ui-prefs.service';
import { ProductionPlanPanelComponent } from './production-plan/production-plan-panel.component';
import { TenantBranding, TenantBrandingService } from '../../shared/services/tenant-branding.service';
import { PermissionsService } from '../../shared/services/permissions.service';
import { InfoTipComponent } from '../../shared/components/info-tip/info-tip.component';
import { BusinessModule, BusinessModules, BusinessModulesService, ModuleKey } from '../../shared/services/business-modules.service';

import { PaymentMethodsSettingsComponent } from './payment-methods-settings.component';
import { LoyaltySettingsComponent } from './loyalty-settings.component';
import { WithholdingsSettingsComponent } from './withholdings-settings.component';
@Component({
  selector: 'app-setting',
  standalone: true,
  imports: [InfoTipComponent, CommonModule, RouterLink, FormsModule, ReactiveFormsModule, ProductionPlanPanelComponent, EinvoicingSettingsComponent, BillingProfileSettingsComponent, SupplierLinkSettingsComponent, PaymentMethodsSettingsComponent, LoyaltySettingsComponent, WithholdingsSettingsComponent],
  templateUrl: './setting.component.html',
  styleUrls: ['./setting.component.css']
})
export class SettingComponent implements OnInit {
  periodos: any[] = [];
  periodoActivo: any = null;
  periodoSeleccionado: any = null;
  parametros: any[] = [];
  parametrosDisponibles: any[] = [];
  parametrosDisponiblesFiltrados: any[] = [];
  loading = false;
  nuevoPeriodoForm: FormGroup;
  nuevoParametroForm: FormGroup;
  nuevoSubperiodoForm: FormGroup;
  editPeriodoForm: FormGroup;
  periodoEnEdicion: any = null;

  // Plan de producción: unidades planeadas por producto, asociadas al
  // período/subperíodo activo. Reemplaza el campo suelto "Unidades que
  // planeas producir al mes" que antes se re-adivinaba en cada creación de
  // producto — ahora es un valor único por producto+período, configurado
  // acá, y consultado desde el formulario de productos.
  
  filtroNombre: string = '';
  filtroTipo: string = '';
  
  // Filtros para períodos
  showPeriodFilters = false;
  filtroNombrePeriodo = '';
  filtroFecha = '';
  periodosFiltrados: any[] = [];
  
  // Paginación períodos
  periodosPage = 0;
  periodosPageSize = 8;
  
  // Paginación parámetros
  parametrosPage = 0;
  parametrosPageSize = 5;

  // Vista de parámetros por período
  periodoVistaParametros: any = null;
  periodoVistaParametrosId: string = '';
  parametrosVista: any[] = [];

  private baseUrl = environment.apiUrl;

  // Preferencia de UI: mostrar/ocultar el botón flotante de Domicilios (Shotra).
  showDeliveryFab = true;
  // Preferencia de UI: sugerir Shotra al pasar un pedido a Entregado.
  suggestDeliveryOnDeliver = true;

  // Identidad del negocio: logo usado en documentos PDF y MarketPlace
  branding: TenantBranding | null = null;
  /** Nota al pie del comprobante de venta. */
  receiptNote = '';
  savingNote = false;
  uploadingLogo = false;
  readonly logoAccept = 'image/png,image/jpeg,image/webp';

  /** Funciones de mi negocio (módulos por tipo de negocio). */
  modules: BusinessModules | null = null;
  savingModule: ModuleKey | null = null;

  // ── Acordeón: una sección abierta a la vez (la última se recuerda en la sesión) ──
  private static readonly OPEN_KEY = 'inout_settings_open';
  openSection: string | null = sessionStorage.getItem(SettingComponent.OPEN_KEY);
  private sectionTouched = !!this.openSection;

  isOpen(id: string): boolean {
    return this.openSection === id;
  }

  toggleSection(id: string): void {
    this.sectionTouched = true;
    this.openSection = this.openSection === id ? null : id;
    if (this.openSection) sessionStorage.setItem(SettingComponent.OPEN_KEY, this.openSection);
    else sessionStorage.removeItem(SettingComponent.OPEN_KEY);
  }

  /** El período llega como {nombre} (lista) o {name} (período activo de Authoriza). */
  private periodName(p: any): string {
    return p?.nombre || p?.name || '';
  }

  /** Lo que se ve a la derecha de cada título, con la sección cerrada. */
  sectionSummary(id: string): string {
    switch (id) {
      case 'identidad':
        return this.branding?.logoWebUrl ? 'Logo y nota del comprobante' : 'Sin logo · nota del comprobante';
      case 'funciones': {
        if (!this.modules) return 'Cargando…';
        const on = this.modules.modules.filter((m) => m.enabled && m.available).length;
        return `${this.modules.sectorLabel} · ${on} activa${on === 1 ? '' : 's'}`;
      }
      case 'taller': return 'Tienda ↔ taller que te fabrica';
      case 'facturacion': return 'Con estos datos te factura CycloNet';
      case 'einvoicing': return 'Factura electrónica DIAN';
      case 'mediospago': return 'Datáfonos, cuentas y billeteras con su comisión';
      case 'puntos': return 'Cuánto ganan tus clientes y cuánto vale cada punto';
      case 'retenciones': return 'Fuente, ReteIVA y ReteICA · base en UVT del período';
      case 'preferencias': return 'Domicilios con Shotra';
      case 'periodos': return this.periodoActivo ? `Activo: ${this.periodName(this.periodoActivo)}` : 'Sin período activo';
      case 'parametros': return this.periodName(this.periodoVistaParametros || this.periodoActivo);
      case 'produccion': return this.periodName(this.periodoActivo);
      default: return '';
    }
  }

  constructor(
    private fb: FormBuilder,
    private http: HttpClient,
    private uiPrefs: UiPrefsService,
    private brandingService: TenantBrandingService,
    public permissions: PermissionsService,
    private businessModules: BusinessModulesService,
  ) {
    this.showDeliveryFab = this.uiPrefs.getShowDeliveryFab();
    this.suggestDeliveryOnDeliver = this.uiPrefs.getSuggestDeliveryOnDeliver();
    this.nuevoPeriodoForm = this.fb.group({
      nombre: ['', [Validators.required, Validators.minLength(3)]],
      fechaInicio: ['', Validators.required],
      fechaFin: ['', Validators.required]
    });
    
    this.nuevoParametroForm = this.fb.group({
      name: ['', Validators.required],
      description: ['', Validators.required],
      dataType: ['', Validators.required]
    });
    
    this.nuevoSubperiodoForm = this.fb.group({
      nombre: ['', Validators.required],
      fechaInicio: ['', Validators.required],
      fechaFin: ['', Validators.required]
    });

    this.editPeriodoForm = this.fb.group({
      nombre: ['', [Validators.required, Validators.minLength(3)]],
      fechaInicio: ['', Validators.required],
      fechaFin: ['', Validators.required]
    });
  }

  ngOnInit(): void {
    this.brandingService.load(true).then((b) => { this.branding = b; this.receiptNote = b?.receiptNote || ''; });
    this.businessModules.modules$.subscribe((m) => { if (m) this.modules = m; });
    this.loadPeriodos();
    this.loadPeriodoActivo();
    this.loadParametrosDisponibles();
  }

  /** Sube o reemplaza el logo del negocio (solo admin; el backend también lo valida). */
  onLogoSelected(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = ''; // permite volver a elegir el mismo archivo
    if (!file) return;
    if (!this.logoAccept.split(',').includes(file.type)) {
      Swal.fire('Formato no válido', 'El logo debe ser PNG, JPG o WebP.', 'warning');
      return;
    }
    if (file.size > 2 * 1024 * 1024) {
      Swal.fire('Archivo muy pesado', 'El logo no puede pesar más de 2 MB.', 'warning');
      return;
    }
    this.uploadingLogo = true;
    this.brandingService.uploadLogo(file).subscribe({
      next: (b) => {
        this.branding = b;
        this.uploadingLogo = false;
        Swal.fire({ icon: 'success', title: 'Logo actualizado', text: 'Ya aparece en tus documentos y en tu MarketPlace.', timer: 2200, showConfirmButton: false });
      },
      error: (err) => {
        this.uploadingLogo = false;
        const msg = err?.status === 413
          ? 'El archivo es demasiado grande para el servidor. Prueba con una imagen más liviana.'
          : err?.error?.message || 'Intenta de nuevo.';
        Swal.fire('No se pudo subir el logo', msg, 'error');
      },
    });
  }

  /** ¿La función está activa en el negocio? (oculta su sección de configuración) */
  moduleOn(key: ModuleKey): boolean {
    return this.businessModules.isOn(key, this.modules);
  }

  /** Funciones agrupadas (Ventas, Clientes, …) en el orden del catálogo. */
  get moduleGroups(): { name: string; modules: BusinessModule[] }[] {
    const groups: { name: string; modules: BusinessModule[] }[] = [];
    for (const m of this.modules?.modules || []) {
      let g = groups.find((x) => x.name === m.group);
      if (!g) groups.push((g = { name: m.group || 'Otras', modules: [] }));
      g.modules.push(m);
    }
    return groups;
  }

  toggleModule(key: ModuleKey, enabled: boolean, event: Event): void {
    const input = event.target as HTMLInputElement;
    this.savingModule = key;
    this.businessModules.set(key, enabled).subscribe({
      next: (m) => {
        this.savingModule = null;
        this.modules = m;
        const name = m.modules.find((x) => x.key === key)?.name || 'La función';
        Swal.fire({ toast: true, position: 'top-end', icon: 'success', title: `${name}: ${enabled ? 'activada' : 'desactivada'}`, timer: 1800, showConfirmButton: false });
      },
      error: (err) => {
        this.savingModule = null;
        input.checked = !enabled;
        Swal.fire('No se pudo cambiar', err?.error?.message || 'Intenta de nuevo.', 'error');
      },
    });
  }

  saveReceiptNote(): void {
    if (this.savingNote) return;
    this.savingNote = true;
    this.brandingService.setReceiptNote(this.receiptNote.trim()).subscribe({
      next: (b) => {
        this.branding = b;
        this.receiptNote = b?.receiptNote || '';
        this.savingNote = false;
        Swal.fire({ toast: true, position: 'top-end', icon: 'success', title: this.receiptNote ? 'Nota guardada' : 'Nota quitada', timer: 1800, showConfirmButton: false });
      },
      error: (err) => {
        this.savingNote = false;
        Swal.fire('No se pudo guardar la nota', err?.error?.message || 'Intenta de nuevo.', 'error');
      },
    });
  }

  removeLogo(): void {
    Swal.fire({
      title: '¿Quitar el logo?',
      text: 'Tus documentos y tu MarketPlace se mostrarán sin logo.',
      icon: 'warning',
      showCancelButton: true,
      confirmButtonText: 'Quitar',
      cancelButtonText: 'Cancelar',
    }).then((r) => {
      if (!r.isConfirmed) return;
      this.brandingService.removeLogo().subscribe({
        next: (b) => (this.branding = b),
        error: (err) => Swal.fire('No se pudo quitar el logo', err?.error?.message || 'Intenta de nuevo.', 'error'),
      });
    });
  }

  /** Muestra/oculta el botón flotante de Domicilios (Shotra) en toda la app. */
  toggleDeliveryFab(): void {
    this.showDeliveryFab = !this.showDeliveryFab;
    this.uiPrefs.setShowDeliveryFab(this.showDeliveryFab);
  }

  /** Activa/desactiva la sugerencia de Shotra al marcar pedidos como Entregados. */
  toggleSuggestDelivery(): void {
    this.suggestDeliveryOnDeliver = !this.suggestDeliveryOnDeliver;
    this.uiPrefs.setSuggestDeliveryOnDeliver(this.suggestDeliveryOnDeliver);
  }

  loadPeriodos(): void {
    this.http.get<any[]>(`${this.baseUrl}/periods`).subscribe({
      next: (periodos) => {
        this.periodos = periodos.map(periodo => ({
          id: periodo.id,
          codigo: periodo.code,
          nombre: periodo.name || periodo.code || `Período ${periodo.id.substring(0, 8)}`,
          fechaInicio: periodo.startDate,
          fechaFin: periodo.endDate,
          activo: periodo.status === 'ACTIVE',
          parentPeriodId: periodo.parentPeriodId
        }));
        
        this.periodos.sort((a, b) => {
          if (a.activo !== b.activo) {
            return a.activo ? -1 : 1;
          }
          return new Date(b.fechaInicio).getTime() - new Date(a.fechaInicio).getTime();
        });
        
        this.periodoActivo = this.periodos.find(p => p.activo);
        this.aplicarFiltrosPeriodos();
        // Sin período activo no se puede trabajar: se abre Gestión de períodos
        if (!this.periodoActivo && !this.sectionTouched) this.openSection = 'periodos';

        // Auto-select active period for parameters view
        if (this.periodoActivo && !this.periodoVistaParametrosId) {
          this.periodoVistaParametrosId = this.periodoActivo.id;
          this.periodoVistaParametros = this.periodoActivo;
          this.loadParametrosVista(this.periodoActivo.id);
        }

      },
      error: () => {
        Swal.fire('Error', 'No se pudieron cargar los períodos', 'error');
      }
    });
  }

  loadPeriodoActivo(): void {
    this.http.get<any>(`${this.baseUrl}/periods/active/current`).subscribe({
      next: (periodo) => this.periodoActivo = periodo,
      error: () => {}
    });
  }

  configurarPeriodo(periodo: any): void {
    this.periodoSeleccionado = periodo;
    this.parametrosPage = 0;
    this.loadParametrosPorPeriodo(periodo.id);
  }

  loadParametrosPorPeriodo(periodoId: string): void {
    this.http.get<any[]>(`${this.baseUrl}/periods/${periodoId}/customer-parameters`).subscribe({
      next: (parametros) => {
        this.parametros = parametros.map(param => ({
          id: param.id,
          customerParameterId: param.customerParameter.id,
          nombre: param.customerParameter.name,
          valor: param.value,
          valorOriginal: param.value,
          descripcion: param.customerParameter.description,
          estado: (param.status || 'ACTIVE').toUpperCase(),
          dataType: param.customerParameter?.dataType || 'string',
          editando: false
        }));
        this.parametrosPage = 0;
      },
      error: () => {
        this.parametros = [];
      }
    });
  }

  crearPeriodo(): void {
    if (this.nuevoPeriodoForm.invalid) {
      this.nuevoPeriodoForm.markAllAsTouched();
      return;
    }

    const fechaInicio = new Date(this.nuevoPeriodoForm.value.fechaInicio);
    const fechaFin = new Date(this.nuevoPeriodoForm.value.fechaFin);
    
    if (fechaFin <= fechaInicio) {
      Swal.fire('Error de validación', 'La fecha de fin debe ser posterior a la fecha de inicio', 'error');
      return;
    }

    this.loading = true;
    const periodoData = {
      nombre: this.nuevoPeriodoForm.value.nombre,
      fechaInicio: this.nuevoPeriodoForm.value.fechaInicio,
      fechaFin: this.nuevoPeriodoForm.value.fechaFin
    };
    
    this.http.post(`${this.baseUrl}/periods`, periodoData).subscribe({
      next: () => {
        this.loading = false;
        this.nuevoPeriodoForm.reset();
        this.loadPeriodos();
        this.closeModal('createPeriodModal');
        Swal.fire('¡Éxito!', 'Período creado exitosamente', 'success');
      },
      error: () => {
        this.loading = false;
        Swal.fire('Error', 'No se pudo crear el período', 'error');
      }
    });
  }

  /** Convierte una fecha ISO al formato que espera un input datetime-local (YYYY-MM-DDTHH:mm), en hora local. */
  private toDatetimeLocalValue(fecha: string): string {
    const d = new Date(fecha);
    const pad = (n: number) => n.toString().padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }

  editarPeriodo(periodo: any): void {
    this.periodoEnEdicion = periodo;
    this.editPeriodoForm.setValue({
      nombre: periodo.nombre,
      fechaInicio: this.toDatetimeLocalValue(periodo.fechaInicio),
      fechaFin: this.toDatetimeLocalValue(periodo.fechaFin)
    });
  }

  actualizarPeriodo(): void {
    if (this.editPeriodoForm.invalid || !this.periodoEnEdicion) {
      this.editPeriodoForm.markAllAsTouched();
      return;
    }

    const fechaInicio = new Date(this.editPeriodoForm.value.fechaInicio);
    const fechaFin = new Date(this.editPeriodoForm.value.fechaFin);

    if (fechaFin <= fechaInicio) {
      Swal.fire('Error de validación', 'La fecha de fin debe ser posterior a la fecha de inicio', 'error');
      return;
    }

    this.loading = true;
    const periodoData = {
      nombre: this.editPeriodoForm.value.nombre,
      fechaInicio: this.editPeriodoForm.value.fechaInicio,
      fechaFin: this.editPeriodoForm.value.fechaFin
    };

    this.http.patch(`${this.baseUrl}/periods/${this.periodoEnEdicion.id}`, periodoData).subscribe({
      next: () => {
        this.loading = false;
        this.periodoEnEdicion = null;
        this.loadPeriodos();
        this.closeModal('editPeriodModal');
        Swal.fire('¡Éxito!', 'Período actualizado exitosamente', 'success');
      },
      error: (error) => {
        this.loading = false;
        const mensaje = error?.error?.message || 'No se pudo actualizar el período';
        Swal.fire('Error', mensaje, 'error');
      }
    });
  }

  activarPeriodo(periodo: any): void {
    const fechaActual = new Date();
    const fechaInicio = new Date(periodo.fechaInicio);
    const fechaFin = new Date(periodo.fechaFin);
    
    if (!periodo.parentPeriodId) {
      if (fechaInicio > fechaActual) {
        Swal.fire('No se puede activar', 'No se puede activar un período futuro', 'warning');
        return;
      }
      
      if (fechaFin < fechaActual) {
        Swal.fire('No se puede activar', 'No se puede activar un período pasado', 'warning');
        return;
      }
    }

    Swal.fire({
      title: '¿Estás seguro?',
      text: `¿Deseas activar el período "${periodo.nombre}"?`,
      icon: 'question',
      showCancelButton: true,
      confirmButtonColor: '#28a745',
      cancelButtonColor: '#6c757d',
      confirmButtonText: 'Sí, activar',
      cancelButtonText: 'Cancelar'
    }).then((result: any) => {
      if (result.isConfirmed) {
        this.loading = true;
        this.http.patch(`${this.baseUrl}/periods/${periodo.id}/activate`, {}).subscribe({
          next: () => {
            this.loading = false;
            this.loadPeriodos();
            Swal.fire('¡Activado!', 'Período activado exitosamente', 'success');
          },
          error: (error) => {
            this.loading = false;
            const mensaje = error?.error?.message || 'No se pudo activar el período';
            Swal.fire('Error', mensaje, 'error');
          }
        });
      }
    });
  }

  eliminarPeriodo(periodo: any): void {
    if (periodo.activo) {
      Swal.fire('No se puede eliminar', 'No se puede eliminar un período activo', 'warning');
      return;
    }

    Swal.fire({
      title: '¿Estás seguro?',
      text: `¿Deseas eliminar el período "${periodo.nombre}"?`,
      icon: 'warning',
      showCancelButton: true,
      confirmButtonColor: '#d33',
      cancelButtonColor: '#3085d6',
      confirmButtonText: 'Sí, eliminar',
      cancelButtonText: 'Cancelar'
    }).then((result: any) => {
      if (result.isConfirmed) {
        this.loading = true;
        this.http.delete(`${this.baseUrl}/periods/${periodo.id}`).subscribe({
          next: () => {
            this.loading = false;
            this.loadPeriodos();
            Swal.fire('¡Eliminado!', 'Período eliminado exitosamente', 'success');
          },
          error: () => {
            this.loading = false;
            Swal.fire('Error', 'No se pudo eliminar el período', 'error');
          }
        });
      }
    });
  }

  configurarSubperiodo(periodo: any): void {
    this.periodoSeleccionado = periodo;
    const startDate = new Date(periodo.fechaInicio).toISOString().slice(0, 16);
    const endDate = new Date(periodo.fechaFin).toISOString().slice(0, 16);
    
    setTimeout(() => {
      const startInput = document.getElementById('subperiodStartDate') as HTMLInputElement;
      const endInput = document.getElementById('subperiodEndDate') as HTMLInputElement;
      if (startInput && endInput) {
        startInput.min = startDate;
        startInput.max = endDate;
        endInput.min = startDate;
        endInput.max = endDate;
      }
    }, 100);
  }

  crearSubperiodo(): void {
    if (this.nuevoSubperiodoForm.invalid) {
      this.nuevoSubperiodoForm.markAllAsTouched();
      return;
    }

    const fechaInicio = new Date(this.nuevoSubperiodoForm.value.fechaInicio);
    const fechaFin = new Date(this.nuevoSubperiodoForm.value.fechaFin);
    const periodoInicio = new Date(this.periodoSeleccionado.fechaInicio);
    const periodoFin = new Date(this.periodoSeleccionado.fechaFin);
    
    if (fechaFin <= fechaInicio) {
      Swal.fire('Error de validación', 'La fecha de fin debe ser posterior a la fecha de inicio', 'error');
      return;
    }
    
    if (fechaInicio < periodoInicio || fechaFin > periodoFin) {
      Swal.fire('Error de validación', 'El subperíodo debe estar dentro de las fechas del período padre', 'error');
      return;
    }

    this.loading = true;
    const subperiodoData = {
      nombre: this.nuevoSubperiodoForm.value.nombre,
      fechaInicio: this.nuevoSubperiodoForm.value.fechaInicio,
      fechaFin: this.nuevoSubperiodoForm.value.fechaFin,
      parentPeriodId: this.periodoSeleccionado.id
    };
    
    this.http.post(`${this.baseUrl}/periods/subperiods`, subperiodoData).subscribe({
      next: () => {
        this.loading = false;
        this.nuevoSubperiodoForm.reset();
        this.loadPeriodos();
        this.closeModal('createSubperiodModal');
        Swal.fire('¡Éxito!', 'Subperíodo creado exitosamente', 'success');
      },
      error: () => {
        this.loading = false;
        Swal.fire('Error', 'No se pudo crear el subperíodo', 'error');
      }
    });
  }

  closeModal(modalId: string): void {
    const modal = document.getElementById(modalId);
    if (modal) {
      const bootstrapModal = (window as any).bootstrap.Modal.getInstance(modal);
      if (bootstrapModal) bootstrapModal.hide();
    }
  }

  aplicarFiltrosPeriodos(): void {
    this.periodosFiltrados = this.periodos.filter(periodo => {
      const matchNombre = !this.filtroNombrePeriodo || 
        periodo.nombre.toLowerCase().includes(this.filtroNombrePeriodo.toLowerCase());
      
      const matchFecha = !this.filtroFecha || (
        new Date(periodo.fechaInicio) <= new Date(this.filtroFecha) &&
        new Date(periodo.fechaFin) >= new Date(this.filtroFecha)
      );
      
      return matchNombre && matchFecha;
    });
    this.periodosPage = 0;
  }

  limpiarFiltrosPeriodos() {
    this.filtroNombrePeriodo = '';
    this.filtroFecha = '';
    this.aplicarFiltrosPeriodos();
  }

  get periodosPaginados() {
    const start = this.periodosPage * this.periodosPageSize;
    return this.periodosFiltrados.slice(start, start + this.periodosPageSize);
  }
  
  get parametrosPaginados() {
    const start = this.parametrosPage * this.parametrosPageSize;
    return this.parametros.slice(start, start + this.parametrosPageSize);
  }
  
  get totalPeriodosPages() {
    return Math.ceil(this.periodosFiltrados.length / this.periodosPageSize);
  }
  
  get totalParametrosPages() {
    return Math.ceil(this.parametros.length / this.parametrosPageSize);
  }
  
  nextPeriodosPage() {
    if (this.periodosPage < this.totalPeriodosPages - 1) {
      this.periodosPage++;
    }
  }
  
  prevPeriodosPage() {
    if (this.periodosPage > 0) {
      this.periodosPage--;
    }
  }
  
  nextParametrosPage() {
    if (this.parametrosPage < this.totalParametrosPages - 1) {
      this.parametrosPage++;
    }
  }
  
  prevParametrosPage() {
    if (this.parametrosPage > 0) {
      this.parametrosPage--;
    }
  }

  getParentPeriodName(parentPeriodId: string): string {
    const parentPeriod = this.periodos.find(p => p.id === parentPeriodId);
    return parentPeriod ? parentPeriod.nombre : 'Desconocido';
  }

  /** Parámetro Sí/No (dataType 'boolean'): se guarda como "SI" / "NO". */
  isBool(param: any): boolean {
    return param?.dataType === 'boolean';
  }

  boolLabel(value: any): string {
    const v = String(value ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase();
    return ['si', 's', 'true', '1', 'yes', 'y'].includes(v) ? 'Sí' : 'No';
  }

  /** Etiqueta corta del tipo de dato. */
  typeLabel(dataType: string): string {
    return dataType === 'number' ? 'NUM' : dataType === 'boolean' ? 'SÍ/NO' : 'TXT';
  }

  editarParametro(param: any): void {
    param.valorOriginal = param.valor;
    param.editando = true;
  }

  guardarValor(param: any): void {
    param.editando = false;
    const valorSinFormato = param.valorSinFormato || param.valor.replace(/,/g, '');
    this.http.patch(`${environment.auth.authorizaUrl}/customer-parameters-periods/${param.id}/value`, { value: valorSinFormato }).subscribe({
      next: () => {
        param.valor = valorSinFormato;
        Swal.fire('¡Éxito!', 'Valor actualizado exitosamente', 'success');
      },
      error: () => {
        Swal.fire('Error', 'No se pudo actualizar el valor', 'error');
      }
    });
  }

  cancelarEdicion(param: any): void {
    param.valor = param.valorOriginal;
    param.editando = false;
  }

  cambiarEstadoParametro(param: any): void {
    const nuevoEstado = param.estado === 'ACTIVE' ? 'INACTIVE' : 'ACTIVE';
    param.estado = nuevoEstado;
    
    this.http.patch(`${environment.auth.authorizaUrl}/customer-parameters-periods/${param.id}/status`, { status: nuevoEstado }).subscribe({
      next: () => {
        Swal.fire('¡Éxito!', `Estado del parámetro actualizado a ${nuevoEstado}`, 'success');
      },
      error: () => {
        param.estado = nuevoEstado === 'ACTIVE' ? 'INACTIVE' : 'ACTIVE';
        Swal.fire('Error', 'No se pudo actualizar el estado del parámetro', 'error');
      }
    });
  }

  loadParametrosDisponibles(): void {
    this.http.get<any[]>(`${environment.auth.authorizaUrl}/customer-parameters`).subscribe({
      next: (params) => {
        this.parametrosDisponibles = params;
      },
      error: () => {}
    });
  }

  loadAvailableParameters(): void {
    this.http.get<any[]>(`${environment.auth.authorizaUrl}/customer-parameters`).subscribe({
      next: (params) => {
        const assignedIds = this.parametros.map(p => p.customerParameterId);
        this.parametrosDisponibles = params
          .filter(p => !assignedIds.includes(p.id))
          .map(p => ({ ...p, selected: false, value: '' }));
        this.aplicarFiltros();
      },
      error: () => {
        Swal.fire('Error', 'No se pudieron cargar los parámetros disponibles', 'error');
      }
    });
  }

  aplicarFiltros(): void {
    this.parametrosDisponiblesFiltrados = this.parametrosDisponibles.filter(param => {
      const matchNombre = !this.filtroNombre || 
        param.name.toLowerCase().includes(this.filtroNombre.toLowerCase());
      const matchTipo = !this.filtroTipo || param.dataType === this.filtroTipo;
      return matchNombre && matchTipo;
    });
  }

  agregarParametrosSeleccionados(): void {
    const seleccionados = this.parametrosDisponibles.filter(p => p.selected && p.value);
    
    if (seleccionados.length === 0) {
      Swal.fire('Advertencia', 'Por favor selecciona al menos un parámetro y proporciona un valor', 'warning');
      return;
    }

    this.loading = true;
    const requests = seleccionados.map(param => 
      this.http.post(`${this.baseUrl}/customer-parameters-periods`, {
        customerParameterId: param.id,
        periodId: this.periodoSeleccionado.id,
        value: param.value,
        status: 'ACTIVE'
      })
    );

    Promise.all(requests.map(req => req.toPromise())).then(() => {
      this.loading = false;
      this.loadParametrosPorPeriodo(this.periodoSeleccionado.id);
      if (this.periodoVistaParametrosId === this.periodoSeleccionado.id) {
        this.loadParametrosVista(this.periodoSeleccionado.id);
      }
      Swal.fire({
        icon: 'success',
        title: '¡Éxito!',
        text: 'Parámetros asignados exitosamente',
        timer: 1500,
        showConfirmButton: false
      });
    }).catch(() => {
      this.loading = false;
      Swal.fire('Error', 'No se pudieron asignar los parámetros', 'error');
    });
  }

  crearParametro(): void {
    if (this.nuevoParametroForm.invalid) {
      this.nuevoParametroForm.markAllAsTouched();
      return;
    }

    this.loading = true;
    const paramData = {
      code: this.nuevoParametroForm.value.name.toUpperCase().replace(/\s+/g, '_'),
      name: this.nuevoParametroForm.value.name,
      description: this.nuevoParametroForm.value.description,
      dataType: this.nuevoParametroForm.value.dataType
    };
    
    this.http.post(`${environment.auth.authorizaUrl}/customer-parameters`, paramData).subscribe({
      next: () => {
        this.loading = false;
        this.nuevoParametroForm.reset();
        this.closeModal('createParameterModal');
        this.loadAvailableParameters();
        Swal.fire('¡Éxito!', 'Parámetro creado exitosamente', 'success');
      },
      error: () => {
        this.loading = false;
        Swal.fire('Error', 'No se pudo crear el parámetro', 'error');
      }
    });
  }

  formatNumber(value: string): string {
    if (!value) return value;
    const num = parseFloat(value.replace(/,/g, ''));
    if (isNaN(num)) return value;
    return num.toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 2 });
  }

  formatInputNumber(event: any, param: any): void {
    let value = event.target.value.replace(/,/g, '');
    if (value && !isNaN(parseFloat(value))) {
      param.valorSinFormato = value;
    }
  }

  onPeriodoVistaChange(): void {
    const periodo = this.periodos.find(p => p.id === this.periodoVistaParametrosId);
    this.periodoVistaParametros = periodo || null;
    if (periodo) {
      this.loadParametrosVista(periodo.id);
    }
  }

  loadParametrosVista(periodoId: string): void {
    this.http.get<any[]>(`${this.baseUrl}/periods/${periodoId}/customer-parameters`).subscribe({
      next: (parametros) => {
        this.parametrosVista = parametros.map(p => ({
          nombre: p.name || p.customerParameter?.name || 'Sin nombre',
          valor: p.value || '',
          descripcion: p.customerParameter?.description || p.description || '',
          estado: (p.status || 'ACTIVE').toUpperCase(),
          dataType: p.customerParameter?.dataType || 'string',
        }));
      },
      error: () => {
        this.parametrosVista = [];
      }
    });
  }
}