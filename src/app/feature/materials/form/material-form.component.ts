import { UnitShortPipe } from '../../../shared/pipes/unit-short.pipe';
import { BusinessModulesService } from '../../../shared/services/business-modules.service';
import { VideoUrlFieldComponent, videoUrlPayload } from '../../../shared/components/video-url-field/video-url-field.component';
import { Component, OnInit, Input, Output, EventEmitter, OnChanges, SimpleChanges, ViewChild, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { ReactiveFormsModule, FormBuilder, FormGroup, Validators, FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { map, switchMap } from 'rxjs/operators';
import { MaterialService } from '../../../shared/services/material.service';
import { NotificationService } from '../../../shared/services/notification.service';
import { CategoryService, Category } from '../../../shared/services/category/category.service';
import { WarehousesService, Warehouse } from '../../../shared/services/warehouses.service';
import { Material, MaterialImage } from '../../../shared/models/material.model';
import { ImageManagerComponent } from '../../../shared/components/image-manager/image-manager.component';
import { UNIT_OPTIONS, getDischargeUnitOptions, isPackUnit, normalizePackSize } from '../../../shared/utils/unit-conversion.util';
import { ResalePricingComponent, ResaleConfig, resaleConfigFrom, resaleConfigPayload } from '../../../shared/components/resale-pricing/resale-pricing.component';
import { MaterialLotsComponent } from './material-lots.component';
import { BarcodeFieldComponent } from '../../../shared/components/barcode-field/barcode-field.component';
import { BarcodesService } from '../../../shared/services/barcodes.service';

@Component({
  selector: 'app-material-form',
  standalone: true,
  imports: [UnitShortPipe, CommonModule, ReactiveFormsModule, FormsModule, ImageManagerComponent, ResalePricingComponent, MaterialLotsComponent, BarcodeFieldComponent, VideoUrlFieldComponent],
  templateUrl: './material-form.component.html',
  styleUrls: ['./material-form.component.css']
})
export class MaterialFormComponent implements OnInit, OnChanges {
  @Input() materialId?: number;
  @Input() isModal = false;
  @Output() materialCreated = new EventEmitter<void>();
  @Output() formCancelled = new EventEmitter<void>();

  materialForm: FormGroup;
  loading = false;
  saving = false;
  currentStep = 1;
  totalSteps = 5;
  isEditMode = false;
  unitOptions = UNIT_OPTIONS;
  /** Solo unidades de la misma familia que la de medida, sin incluirla. */
  dischargeUnitOptions: { value: string; label: string }[] = [];
  /** Reventa (presentación + precio). Vive en el paso 2; ver isStepValid(2). */
  resaleConfig: ResaleConfig = resaleConfigFrom();
  @ViewChild(ResalePricingComponent) resalePricing?: ResalePricingComponent;
  materialImages: MaterialImage[] = [];
  /** Códigos de barras; null mientras se cargan los del material que se edita. */
  barcodeCodes: string[] | null = [];
  barcodesFailed = false;
  categories: Category[] = [];
  locationOptions: { value: string; label: string }[] = [];
  showCategoryForm = false;
  useDifferentDischargeUnit = false;
  categorySearchText = '';
  showCategoryDropdown = false;
  newCategory = {
    name: '',
    code: '',
    description: ''
  };

  /** Lotes y vencimientos (FEFO): si está apagada, solo se corrige el vencimiento. */
  readonly lotsOn$ = inject(BusinessModulesService).on$('lots');

  constructor(
    private fb: FormBuilder,
    private materialService: MaterialService,
    private categoryService: CategoryService,
    private warehousesService: WarehousesService,
    private notificationService: NotificationService,
    private router: Router,
    private barcodesService: BarcodesService
  ) {
    this.materialForm = this.createForm();
    // Al cambiar la unidad de medida, la de descarga se limita a sus
    // relacionadas (ej. m -> km, cm, mm…); si la elegida deja de ser válida, se limpia.
    this.materialForm.get('measurementUnit')?.valueChanges.subscribe((unit: string) => {
      this.dischargeUnitOptions = getDischargeUnitOptions(unit);
      const discharge = this.materialForm.get('dischargeUnit');
      if (discharge?.value && !this.dischargeUnitOptions.some(o => o.value === discharge.value)) {
        discharge.setValue('', { emitEvent: false });
      }
    });
  }

  ngOnInit(): void {
    this.loadCategories();
    // Cargar ubicaciones ANTES de parchar el material: si loadMaterial() setea
    // ubicacion antes de que existan las <option> del select, el navegador no
    // preselecciona nada (el <select> nativo ignora un value sin match previo).
    this.loadLocations(() => {
      if (this.materialId) {
        this.isEditMode = true;
        this.loadMaterial();
      }
    });
  }

  ngOnChanges(changes: SimpleChanges): void {
    if (changes['materialId'] && !changes['materialId'].firstChange) {
      if (this.materialId) {
        this.isEditMode = true;
        this.loadMaterial();
      } else {
        this.isEditMode = false;
        this.resaleConfig = resaleConfigFrom();
        this.materialForm.reset({
          price: 0,
          stockMin: 0,
          stockMax: 0,
          currentStock: 0,
          status: 'active'
        });
        this.currentStep = 1;
      }
    }
  }

  /** Se mide o se descarga en paquetes/cajas: hay que decir cuántas unidades trae cada uno. */
  get usesPack(): boolean {
    const v = this.materialForm?.value || {};
    return isPackUnit(v.measurementUnit) || (this.useDifferentDischargeUnit && isPackUnit(v.dischargeUnit));
  }

  get packUnitName(): string {
    const v = this.materialForm?.value || {};
    return (isPackUnit(v.measurementUnit) ? v.measurementUnit : v.dischargeUnit) === 'box' ? 'caja' : 'paquete';
  }

  /** Falta el tamaño cuando el paquete/caja se descarga en unidades (o al revés). */
  get packSizeMissing(): boolean {
    const v = this.materialForm?.value || {};
    const converts = this.useDifferentDischargeUnit && !!v.dischargeUnit && v.dischargeUnit !== v.measurementUnit;
    return this.usesPack && converts && !normalizePackSize(v.packSize);
  }

  /** Ej.: "1 paquete = 28 unidades". */
  get packSizeHint(): string {
    const size = normalizePackSize(this.materialForm?.value?.packSize);
    return size ? `1 ${this.packUnitName} = ${size} unidades` : '';
  }

  createForm(): FormGroup {
    return this.fb.group({
      // Step 1: Basic Information
      name: ['', [Validators.required, Validators.minLength(2)]],
      brand: ['', [Validators.maxLength(100)]],
      description: ['', [Validators.required, Validators.minLength(5)]],
      measurementUnit: ['', Validators.required],
      dischargeUnit: [''],
      packSize: [null],
      categoryId: [null],
      
      // Step 2: Inventory
      price: [0, [Validators.required, Validators.min(0)]],
      stockMin: [0, [Validators.required, Validators.min(0)]],
      stockMax: [0, [Validators.required, Validators.min(1)]],
      currentStock: [0, [Validators.min(0)]],
      ubicacion: ['', Validators.required],
      marketplaceVisible: [true],
      // Video del material: enlace de YouTube, Vimeo, TikTok o Instagram
      videoUrl: [''],

      // Step 3: Status
      status: ['active', Validators.required]
    });
  }

  loadCategories(): void {
    this.categoryService.getAll().subscribe({
      next: (categories) => {
        this.categories = categories;
      },
      error: (error) => {
        console.error('Error loading categories:', error);
      }
    });
  }

  loadLocations(onLoaded?: () => void): void {
    this.warehousesService.getWarehouses().subscribe({
      next: (warehouses) => {
        // El material guarda el locationCode corto (p. ej. "Z-15-10"), no el
        // nombre descriptivo de la ubicacion ("ZONA-15 - Estante a - Pos 10").
        // El value del option debe ser ese mismo codigo para que el select
        // quede pre-seleccionado correctamente al editar.
        const locations: { value: string; label: string }[] = [];
        for (const wh of warehouses) {
          if (wh.locations && wh.locations.length > 0) {
            for (const loc of wh.locations) {
              locations.push({ value: loc.locationCode || loc.name, label: loc.name });
            }
          } else {
            // If warehouse has no locations, use warehouse name as location
            locations.push({ value: wh.name, label: wh.name });
          }
        }
        this.locationOptions = locations.length > 0 ? locations : [{ value: 'Bodega Principal', label: 'Bodega Principal' }];
        onLoaded?.();
      },
      error: () => {
        this.locationOptions = [{ value: 'Bodega Principal', label: 'Bodega Principal' }];
        onLoaded?.();
      }
    });
  }

  get filteredCategories() {
    if (!this.categorySearchText) {
      return this.categories;
    }
    const search = this.categorySearchText.toLowerCase();
    return this.categories.filter(cat => 
      cat.name.toLowerCase().includes(search) || 
      cat.code.toLowerCase().includes(search)
    );
  }

  selectCategory(category: any): void {
    if (category) {
      this.materialForm.patchValue({ categoryId: category.id });
      this.categorySearchText = `${category.name} (${category.code})`;
    } else {
      this.materialForm.patchValue({ categoryId: null });
      this.categorySearchText = 'Sin categoría';
    }
    this.showCategoryDropdown = false;
  }

  onCategoryBlur(): void {
    setTimeout(() => {
      this.showCategoryDropdown = false;
    }, 200);
  }

  loadMaterial(): void {
    if (!this.materialId) return;
    
    this.barcodeCodes = null;
    this.barcodesFailed = false;
    this.barcodesService.forItem('material', String(this.materialId)).subscribe({
      next: (codes) => (this.barcodeCodes = codes),
      error: () => (this.barcodesFailed = true),
    });
    this.loading = true;
    this.materialService.getMaterialById(this.materialId).subscribe({
      next: (material: any) => {
        if (material) {
          this.materialForm.patchValue({
            name: material.strName || material.name,
            brand: material.strBrand || '',
            description: material.strDescription || material.description,
            measurementUnit: material.strUnitMeasure || material.measurementUnit,
            dischargeUnit: material.strDischargeUnit || material.dischargeUnit,
            packSize: material.intPackSize ?? material.packSize ?? null,
            categoryId: material.categoryId,
            price: material.fltPrice || material.price,
            stockMin: material.ingMinStock || material.stockMin,
            stockMax: material.ingMaxStock || material.stockMax,
            currentStock: material.ingQuantity || material.currentStock,
            ubicacion: material.strLocation || material.ubicacion,
            status: material.strStatus || material.status,
            marketplaceVisible: material.blnMarketplaceVisible !== false,
            videoUrl: material.strVideoUrl || ''
          });
          this.resaleConfig = resaleConfigFrom(material);
          
          if (material.images) {
            this.materialImages = material.images.map((img: any) => ({
              ...img,
              url: img.url || img.strImageUrl
            }));
          }
          
          if (material.strDischargeUnit && material.strDischargeUnit !== material.strUnitMeasure) {
            this.useDifferentDischargeUnit = true;
          }
          
          // Cargar el texto de la categoría seleccionada después de que las categorías estén cargadas
          if (material.categoryId) {
            if (this.categories.length > 0) {
              const category = this.categories.find(c => c.id === material.categoryId);
              if (category) {
                this.categorySearchText = `${category.name} (${category.code})`;
              }
            } else {
              // Si las categorías aún no están cargadas, esperar un momento
              setTimeout(() => {
                const category = this.categories.find(c => c.id === material.categoryId);
                if (category) {
                  this.categorySearchText = `${category.name} (${category.code})`;
                }
              }, 500);
            }
          }
        }
        this.loading = false;
      },
      error: (error) => {
        console.error('Error loading material:', error);
        this.loading = false;
      }
    });
  }

  nextStep(): void {
    if (this.currentStep < this.totalSteps) {
      this.currentStep++;
    }
  }

  previousStep(): void {
    if (this.currentStep > 1) {
      this.currentStep--;
    }
  }

  isStepValid(step: number): boolean {
    switch (step) {
      case 1:
        return this.materialForm.get('name')?.valid && 
               this.materialForm.get('description')?.valid && 
               this.materialForm.get('measurementUnit')?.valid &&
               !this.packSizeMissing || false;
      case 2:
        return this.materialForm.get('price')?.valid && 
               this.materialForm.get('stockMin')?.valid && 
               this.materialForm.get('stockMax')?.valid && 
               this.materialForm.get('ubicacion')?.valid &&
               // La sección de reventa (si está activa) debe estar completa y
               // con precio >= sugerido; está montada mientras se ve el paso 2.
               !this.resalePricing?.validationError() || false;
      case 3:
        return true; // Category is optional
      case 4:
        return true; // Images are optional
      case 5:
        return true; // Review step, always valid
      default:
        return false;
    }
  }

  onSubmit(): void {
    if (this.materialForm.valid && !this.packSizeMissing) {
      this.saving = true;
      const formData = this.materialForm.value;

      // Preparar imágenes: solo enviar url (base64 para nuevas, URL para existentes)
      const imagesToSend = this.materialImages.map(img => ({
        url: img.url || img.strImageUrl
      }));

      // Mapear campos del frontend al backend
      const materialData: any = {
        strName: formData.name,
        strBrand: (formData.brand || '').trim() || null,
        strDescription: formData.description,
        strUnitMeasure: formData.measurementUnit,
        strDischargeUnit: this.useDifferentDischargeUnit && formData.dischargeUnit ? formData.dischargeUnit : formData.measurementUnit,
        intPackSize: this.usesPack ? normalizePackSize(formData.packSize) : null,
        fltPrice: parseFloat(formData.price) || 0,
        ingMinStock: parseInt(formData.stockMin) || 0,
        ingMaxStock: parseInt(formData.stockMax) || 0,
        ingQuantity: parseInt(formData.currentStock) || 0,
        strLocation: formData.ubicacion,
        strStatus: formData.status,
        // Reventa: incluye blnMarketplaceVisible (solo aplica a materiales de reventa)
        ...resaleConfigPayload(this.resaleConfig),
        strVideoUrl: videoUrlPayload(formData.videoUrl),
        images: imagesToSend
      };

      // Solo agregar categoryId si hay una categoría seleccionada
      if (formData.categoryId) {
        materialData.categoryId = +formData.categoryId;
      }

      const operation = this.isEditMode 
        ? this.materialService.updateMaterial(this.materialId!, materialData as any)
        : this.materialService.createMaterial(materialData as any);

      operation.pipe(
        switchMap((material: any) => this.barcodesService
          .saveAfter('material', material?.strId || (this.isEditMode ? String(this.materialId) : null), this.barcodeCodes)
          .pipe(map((barcodeWarning) => ({ material, barcodeWarning }))))
      ).subscribe({
        next: ({ barcodeWarning }) => {
          const done = barcodeWarning
            ? this.notificationService.warning('Material guardado', `Pero no se guardaron los códigos de barras: ${barcodeWarning}`)
            : this.notificationService.success('¡Éxito!', 'Material guardado correctamente');
          done.then(() => {
            // Limpiar formulario después de crear exitosamente
            this.materialForm.reset({
              price: 0,
              stockMin: 0,
              stockMax: 0,
              currentStock: 0,
              status: 'active'
            });
            this.materialImages = [];
            this.barcodeCodes = [];
            this.resaleConfig = resaleConfigFrom();
            this.currentStep = 1;
            this.useDifferentDischargeUnit = false;
            
            if (this.isModal) {
              this.materialCreated.emit();
            } else {
              this.router.navigate(['/materials']);
            }
          });
          this.saving = false;
        },
        error: (error) => {
          // Si es error de límite (403 LIMIT_REACHED o CONTRACT_INACTIVE),
          // el LimitErrorInterceptor ya mostró el Swal — no mostrar mensaje genérico
          const isLimitError = error?.status === 403 &&
            (error?.error?.error === 'LIMIT_REACHED' || error?.error?.error === 'CONTRACT_INACTIVE');

          if (!isLimitError) {
            this.notificationService.error('Error', 'No se pudo guardar el material');
          }
          console.error('Error saving material:', error);
          this.saving = false;
        }
      });
    } else {
      this.markFormGroupTouched();
    }
  }

  markFormGroupTouched(): void {
    Object.keys(this.materialForm.controls).forEach(key => {
      const control = this.materialForm.get(key);
      control?.markAsTouched();
    });
  }

  getFieldError(fieldName: string): string {
    const field = this.materialForm.get(fieldName);
    if (field?.errors && field.touched) {
      if (field.errors['required']) return `${fieldName} is required`;
      if (field.errors['minlength']) return `${fieldName} is too short`;
      if (field.errors['min']) return `${fieldName} must be greater than or equal to ${field.errors['min'].min}`;
    }
    return '';
  }

  cancel(): void {
    if (this.isModal) {
      this.formCancelled.emit();
    } else {
      console.log('Form cancelled');
    }
  }

  onImagesChange(images: MaterialImage[]): void {
    this.materialImages = images;
  }

  createCategory(): void {
    if (!this.newCategory.name) return;
    
    const categoryData = {
      name: this.newCategory.name,
      description: this.newCategory.description
    };
    
    this.categoryService.create(categoryData).subscribe({
      next: (category) => {
        this.categories.push(category);
        this.materialForm.patchValue({ categoryId: category.id });
        this.notificationService.success('¡Éxito!', 'Categoría creada correctamente');
        this.cancelCategoryForm();
      },
      error: (error) => {
        this.notificationService.error('Error', 'No se pudo crear la categoría');
        console.error('Error creating category:', error);
      }
    });
  }

  cancelCategoryForm(): void {
    this.showCategoryForm = false;
    this.newCategory = {
      name: '',
      code: '',
      description: ''
    };
  }
}