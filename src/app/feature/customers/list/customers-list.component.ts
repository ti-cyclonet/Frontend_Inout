import { PointsPipe } from '../../../shared/pipes/points.pipe';
import { AfterViewChecked, Component, ElementRef, OnInit, OnDestroy, Output, EventEmitter, Input, NgZone, OnChanges, inject } from '@angular/core';
import { FitRows } from '../../../shared/utils/fit-rows';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { CustomersService } from '../../../shared/services/customers.service';
import { Customer } from '../../../shared/model/customer.model';
import { LoyaltyService } from '../../../shared/services/loyalty.service';
import { PermissionsService } from '../../../shared/services/permissions.service';
import { CustomerPointsComponent } from '../points/customer-points.component';

interface CustomerFilters {
  search: string;
  status: 'all' | 'ACTIVE' | 'INACTIVE';
  documentType: string;
}

@Component({
  selector: 'app-customers-list',
  standalone: true,
  imports: [PointsPipe, CommonModule, FormsModule, CustomerPointsComponent],
  templateUrl: './customers-list.component.html',
  styleUrls: ['./customers-list.component.css']
})
export class CustomersListComponent implements OnInit, OnChanges, AfterViewChecked, OnDestroy {
  @Input() refreshTrigger = 0;
  @Output() openCreateModal = new EventEmitter<void>();
  
  customers: Customer[] = [];
  loading = false;
  selectedCustomers: Set<string> = new Set();
  
  // Pagination
  currentPage = 1;
  pageSize = 6;
  totalItems = 0;
  totalPages = 0;
  pageSizeOptions = [6, 12, 18, 30];

  // Filters
  filters: CustomerFilters = {
    search: '',
    status: 'all',
    documentType: ''
  };

  // Sorting
  sortField = 'businessName';
  sortDirection: 'asc' | 'desc' = 'asc';

  // UI State
  showFilters = false;
  viewMode: 'table' | 'cards' = 'table';

  private readonly VIEW_MODE_KEY = 'customers_view_mode';

  constructor(
    private router: Router,
    private customersService: CustomersService
  ) {}

  // ── Puntos de fidelización ──
  readonly permissions = inject(PermissionsService);
  private readonly loyalty = inject(LoyaltyService);
  pointsOn = false;
  pointsById: Record<string, { balance: number; value: number }> = {};
  pointsFor: Customer | null = null;

  private loadPoints(): void {
    const ids = this.customers.map((c) => c.id!).filter(Boolean);
    if (!this.pointsOn || !ids.length) return;
    this.loyalty.balances(ids).subscribe({ next: (b) => (this.pointsById = { ...this.pointsById, ...b }), error: () => {} });
  }

  pointsOf(c: Customer): number {
    return this.pointsById[c.id!]?.balance || 0;
  }

  ngOnInit(): void {
    this.loadViewMode();
    this.loadCustomers();
    this.loyalty.settings().subscribe((s) => { this.pointsOn = !!s?.enabled; this.loadPoints(); });
  }

  loadViewMode(): void {
    const savedMode = localStorage.getItem(this.VIEW_MODE_KEY);
    if (savedMode === 'table' || savedMode === 'cards') {
      this.viewMode = savedMode;
    }
  }

  setViewMode(mode: 'table' | 'cards'): void {
    this.viewMode = mode;
    localStorage.setItem(this.VIEW_MODE_KEY, mode);
  }

  ngOnChanges(): void {
    if (this.refreshTrigger > 0) {
      this.loadCustomers();
    }
  }

  loadCustomers(): void {
    this.loading = true;
    
    this.customersService.getCustomers().subscribe({
      next: (customers: Customer[]) => {
        let filteredCustomers = [...customers];
        
        // Apply filters
        if (this.filters.search) {
          filteredCustomers = filteredCustomers.filter(customer => {
            const displayName = this.getCustomerDisplayName(customer).toLowerCase();
            const searchTerm = this.filters.search.toLowerCase();
            
            return displayName.includes(searchTerm) ||
                   customer.contactPerson?.toLowerCase().includes(searchTerm) ||
                   customer.email?.toLowerCase().includes(searchTerm) ||
                   customer.documentNumber?.toLowerCase().includes(searchTerm);
          });
        }
        
        if (this.filters.status !== 'all') {
          filteredCustomers = filteredCustomers.filter(customer => customer.status === this.filters.status);
        }
        
        if (this.filters.documentType) {
          filteredCustomers = filteredCustomers.filter(customer => customer.documentType === this.filters.documentType);
        }
        
        this.filteredAll = filteredCustomers;
        this.applyPage();

        this.loading = false;
      },
      error: (error: any) => {
        console.error('Error loading customers:', error);
        this.loading = false;
      }
    });
  }

  /** Página actual de la lista ya filtrada (sin volver a pedirla al servidor). */
  private applyPage(): void {
    this.totalItems = this.filteredAll.length;
    this.totalPages = Math.ceil(this.totalItems / this.pageSize);
    if (this.totalPages && this.currentPage > this.totalPages) this.currentPage = this.totalPages;
    const startIndex = (this.currentPage - 1) * this.pageSize;
    this.customers = this.filteredAll.slice(startIndex, startIndex + this.pageSize);
    this.loadPoints();
  }

  // ── Filas por página según el alto de la pantalla ───────────────────
  private filteredAll: Customer[] = [];
  /** "Automático": las filas/tarjetas que caben sin scroll. */
  autoPageSize = true;
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly fitRows = new FitRows(inject(NgZone), {
    frame: () => this.host.nativeElement.querySelector<HTMLElement>('.customers-list-container'),
    area: () => this.host.nativeElement.querySelector<HTMLElement>(this.viewMode === 'table' ? '.table-container' : '.cards-container'),
    item: '.customers-table tbody tr, .customer-card',
    header: 'thead',
    paused: () => this.loading,
    onChange: (count) => {
      if (!this.autoPageSize) return;
      const firstIndex = (this.currentPage - 1) * this.pageSize; // conserva la primera visible
      this.pageSize = count;
      this.currentPage = Math.floor(firstIndex / count) + 1;
      this.applyPage();
    },
  });

  ngAfterViewChecked(): void {
    this.fitRows.refresh();
  }

  ngOnDestroy(): void {
    this.fitRows.destroy();
  }

  /** Selector "por página": 0 = Automático. */
  onPageSizeChoice(size: number): void {
    this.autoPageSize = !+size;
    this.currentPage = 1;
    if (this.autoPageSize) {
      this.fitRows.reset();
    } else {
      this.pageSize = +size;
      this.applyPage();
    }
  }

  onFilterChange(): void {
    this.currentPage = 1;
    this.loadCustomers();
  }

  onPageChange(page: number): void {
    this.currentPage = page;
    this.loadCustomers();
  }

  onPageSizeChange(): void {
    this.currentPage = 1;
    this.loadCustomers();
  }

  onSort(field: string): void {
    if (this.sortField === field) {
      this.sortDirection = this.sortDirection === 'asc' ? 'desc' : 'asc';
    } else {
      this.sortField = field;
      this.sortDirection = 'asc';
    }
    this.loadCustomers();
  }

  toggleCustomerSelection(customerId: string): void {
    if (this.selectedCustomers.has(customerId)) {
      this.selectedCustomers.delete(customerId);
    } else {
      this.selectedCustomers.add(customerId);
    }
  }

  selectAllCustomers(): void {
    if (this.selectedCustomers.size === this.customers.length) {
      this.selectedCustomers.clear();
    } else {
      this.customers.forEach(customer => this.selectedCustomers.add(customer.id!));
    }
  }

  clearFilters(): void {
    this.filters = {
      search: '',
      status: 'all',
      documentType: ''
    };
    this.onFilterChange();
  }

  exportSelected(): void {
    console.log('Export selected customers:', Array.from(this.selectedCustomers));
  }

  deleteSelected(): void {
    console.log('Delete selected customers:', Array.from(this.selectedCustomers));
  }

  editCustomer(customer: Customer): void {
    console.log('Edit customer:', customer);
  }

  deleteCustomer(customer: Customer): void {
    if (customer.id) {
      this.customersService.removeCustomer(customer.id).subscribe({
        next: () => {
          this.loadCustomers();
        },
        error: (error: any) => {
          console.error('Error deleting customer:', error);
        }
      });
    }
  }

  /** Ver: los puntos del cliente (saldo, historial y ajuste). */
  viewCustomer(customer: Customer): void {
    this.pointsFor = customer;
  }

  trackById(index: number, customer: Customer): string {
    return customer.id!;
  }

  get Math() {
    return Math;
  }

  getCustomerDisplayName(customer: Customer): string {
    // Si es persona jurídica, mostrar businessName
    if (customer.personType === 'J' && customer.businessName) {
      return customer.businessName;
    }
    
    // Si es persona natural o no está definido el tipo, intentar construir el nombre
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
    
    // Fallback: usar contactPerson, businessName o email
    return customer.contactPerson || customer.businessName || customer.email || 'Sin nombre';
  }

  getDocumentTypeLabel(customer: Customer): string {
    return customer.documentType || 'N/A';
  }

  getDocumentNumber(customer: Customer): string {
    if (!customer.documentNumber) return 'N/A';
    
    // Si es persona jurídica y tiene DV, mostrar número-dv
    if (customer.personType === 'J' && customer.documentDv) {
      return `${customer.documentNumber}-${customer.documentDv}`;
    }
    
    return customer.documentNumber;
  }
}