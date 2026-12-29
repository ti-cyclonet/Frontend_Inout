import { AfterViewChecked, Component, ElementRef, Input, NgZone, OnDestroy, OnInit, OnChanges, Output, EventEmitter, inject } from '@angular/core';
import { FitRows } from '../../../shared/utils/fit-rows';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Observable, firstValueFrom } from 'rxjs';
import { CustomersService } from '../../../shared/services/customers.service';
import { decodeJwtPayload } from '../../../shared/utils/jwt.util';
import Swal from 'sweetalert2';
import { RoleQuotaSummaryComponent } from '../../../shared/components/role-quota-summary/role-quota-summary.component';
import { InfoTipComponent } from '../../../shared/components/info-tip/info-tip.component';
import { BusinessModules, BusinessModulesService } from '../../../shared/services/business-modules.service';
import { PREP_ROLE, prepRoleLabel, showStaffRole } from '../../../shared/utils/prep-role';

@Component({
  selector: 'app-users-list',
  standalone: true,
  imports: [InfoTipComponent, CommonModule, FormsModule, RoleQuotaSummaryComponent],
  templateUrl: './users-list.component.html',
  styleUrls: ['./users-list.component.css']
})
export class UsersListComponent implements OnInit, OnChanges, AfterViewChecked, OnDestroy {
  @Input() refreshTrigger = 0;
  @Output() openCreateModal = new EventEmitter<void>();

  users: any[] = [];
  filteredUsers: any[] = [];
  loading = false;
  showFilters = false;
  viewMode: 'table' | 'cards' = 'table';

  // Filters
  searchTerm = '';
  statusFilter: 'all' | 'active' | 'inactive' = 'all';
  personTypeFilter: 'all' | 'N' | 'J' = 'all';

  // Pagination
  currentPage = 1;
  pageSize = 6;
  totalItems = 0;
  totalPages = 0;
  pageSizeOptions = [6, 12, 18, 30];

  // Sorting
  sortField = 'name';
  sortDirection: 'asc' | 'desc' = 'asc';

  // Detail modal
  showDetailModal = false;
  selectedUser: any | null = null;
  /** Rol de staff (Administrador, Operador…). El de cliente va aparte. */
  selectedUserRole = '';
  originalUserRole = '';
  /** Además de su rol de staff, el usuario puede ser cliente del negocio (rol clienteInout). */
  selectedIsClient = false;
  originalIsClient = false;
  selectedUserSigner = false;
  originalUserSigner = false;
  savingRole = false;
  availableRoles: any[] = [];
  contractId: string | null = null;
  tenantId: string | null = null;
  private selectedDependencyId: string | null = null;
  private selectedUserAuthorizaId: string | null = null;

  Math = Math;

  /** Funciones del negocio: deciden si se ofrece el rol de preparación y cómo se llama. */
  private modules: BusinessModules | null = null;

  constructor(private customersService: CustomersService, private businessModules: BusinessModulesService) {
    this.businessModules.modules$.subscribe((m) => (this.modules = m));
  }

  ngOnInit(): void {
    this.resolveTenantAndContract(() => {
      this.loadUsers();
      this.loadRoles();
    });
  }

  /** Recarga el resumen de cupos por rol. */
  quotaRefresh = 0;

  ngOnChanges(): void {
    if (this.refreshTrigger > 0) {
      this.loadUsers();
      this.loadRoles();
      this.quotaRefresh++;
    }
  }

  private resolveTenantAndContract(onResolved: () => void): void {
    const token = sessionStorage.getItem('token') || sessionStorage.getItem('authToken');
    if (!token) return;

    const payload = decodeJwtPayload(token);
    this.tenantId = payload?.tenantId || payload?.basicDataId || null;
    if (!this.tenantId) return;

    this.customersService.getTenantContract(this.tenantId).subscribe({
      next: (data: any) => {
        this.contractId = data.contractId;
        onResolved();
      },
      error: () => onResolved(),
    });
  }

  loadRoles(): void {
    if (!this.contractId) return;
    this.customersService.getRoleAvailability(this.contractId).subscribe({
      next: (roles: any[]) => {
        // Show all roles with available slots
        this.availableRoles = roles;
      },
      error: () => {}
    });
  }

  openUserDetail(user: any): void {
    this.selectedUser = user;
    this.selectedUserAuthorizaId = user.userId || null;
    this.selectedDependencyId = user.dependencyId || null;
    this.selectedUserSigner = !!user.isAuthorizedSigner;
    this.originalUserSigner = this.selectedUserSigner;

    const roles: any[] = user.roles || [];
    const staffRole = roles.find((r) => !this.isClientRoleName(r.name));
    this.selectedUserRole = staffRole?.id || '';
    this.originalUserRole = this.selectedUserRole;
    this.selectedIsClient = roles.some((r) => this.isClientRoleName(r.name));
    this.originalIsClient = this.selectedIsClient;

    this.showDetailModal = true;
  }

  closeDetailModal(): void {
    this.showDetailModal = false;
    this.selectedUser = null;
  }

  /** Rol de cliente del MarketPlace (no es un rol de staff). */
  isClientRoleName(name?: string): boolean {
    return name === 'clienteInout';
  }

  /** Roles de staff disponibles para el selector (sin el de cliente). */
  get staffRoles(): any[] {
    return this.availableRoles.filter((item) =>
      !this.isClientRoleName(item.role?.strName)
      && showStaffRole(item.role?.strName, this.modules, item.role?.id === this.originalUserRole));
  }

  /** Nombre del rol en el selector (el de preparación, según el negocio). */
  roleLabel(item: any): string {
    if (item.role?.strName === PREP_ROLE) return prepRoleLabel(this.modules);
    return item.role?.strDescription1 || item.role?.strName;
  }

  /** Cupo del rol de cliente en el contrato (para el interruptor). */
  get clientRoleAvailability(): any | null {
    return this.availableRoles.find((item) => this.isClientRoleName(item.role?.strName)) || null;
  }

  async saveUserChanges(): Promise<void> {
    if (!this.selectedUserAuthorizaId || !this.contractId) {
      Swal.fire({ icon: 'warning', title: 'Sin datos', text: 'No se pudo identificar al usuario en el sistema.', confirmButtonColor: '#0066CC' });
      return;
    }

    const roleChanged = this.selectedUserRole !== this.originalUserRole;
    const clientChanged = this.selectedIsClient !== this.originalIsClient;
    const signerChanged = this.selectedUserSigner !== this.originalUserSigner;

    if (!roleChanged && !clientChanged && !signerChanged) {
      Swal.fire({ icon: 'info', title: 'Sin cambios', text: 'No se detectaron cambios.', timer: 1500, showConfirmButton: false });
      return;
    }

    const userId = this.selectedUserAuthorizaId;
    const contractId = this.contractId;
    const clientRoleId = this.clientRoleAvailability?.role?.id as string | undefined;
    if (clientChanged && !clientRoleId) {
      Swal.fire({ icon: 'warning', title: 'Rol de cliente no disponible', text: 'El paquete de este negocio no incluye el rol de cliente.', confirmButtonColor: '#0066CC' });
      return;
    }

    this.savingRole = true;
    try {
      // Asignar cualquier rol requiere que el usuario dependa del negocio
      if ((roleChanged && this.selectedUserRole) || (clientChanged && this.selectedIsClient)) {
        if (this.tenantId) {
          await firstValueFrom(this.customersService.createUserDependency(this.tenantId, userId)).catch(() => null); // puede existir ya
        }
      }

      // Rol de staff: se reemplaza el anterior (el de cliente no se toca)
      // Primero se asigna el nuevo (Authoriza valida el cupo del plan) y solo si
      // lo acepta se quita el anterior: antes se quitaba primero y, si el nuevo
      // rol no tenía cupo, el usuario quedaba sin ningún rol.
      if (roleChanged) {
        if (this.selectedUserRole) {
          await firstValueFrom(this.customersService.assignRole(userId, this.selectedUserRole, contractId));
        }
        if (this.originalUserRole) {
          await firstValueFrom(this.customersService.removeRole(userId, this.originalUserRole, contractId)).catch(() => null);
        }
        this.originalUserRole = this.selectedUserRole;
      }

      // Cliente del negocio: se agrega o se quita, independiente del rol de staff
      if (clientChanged && clientRoleId) {
        if (this.selectedIsClient) {
          await firstValueFrom(this.customersService.assignRole(userId, clientRoleId, contractId));
        } else {
          await firstValueFrom(this.customersService.removeRole(userId, clientRoleId, contractId));
        }
        this.originalIsClient = this.selectedIsClient;
      }

      if (signerChanged && this.selectedDependencyId) {
        await firstValueFrom(this.customersService.updateSigner(this.selectedDependencyId, this.selectedUserSigner)).catch(() => null);
      }

      this.finishSave();
    } catch (err: any) {
      this.savingRole = false;
      this.loadRoles();
      this.loadUsers();
      Swal.fire({ icon: 'error', title: 'Error', text: err?.error?.message || 'No se pudieron guardar los cambios', confirmButtonColor: '#0066CC' });
    }
  }

  private finishSave(): void {
    this.savingRole = false;
    this.originalUserSigner = this.selectedUserSigner;
    this.loadRoles();
    this.loadUsers();
    this.quotaRefresh++;
    Swal.fire({ icon: 'success', title: 'Cambios guardados', text: 'Los cambios se guardaron correctamente.', confirmButtonColor: '#0066CC', timer: 2000, showConfirmButton: false });
  }

  loadUsers(): void {
    if (!this.tenantId) return;
    this.loading = true;

    this.customersService.getDependentsWithRoles(this.tenantId, this.contractId || undefined).subscribe({
      next: (dependents: any[]) => {
        this.users = dependents.map(d => ({
          id: d.userId,
          userId: d.userId,
          dependencyId: d.dependencyId,
          email: d.email,
          customerCode: d.code,
          personType: d.personType,
          firstName: d.firstName,
          firstSurname: d.firstSurname,
          businessName: d.businessName,
          documentType: d.documentType,
          documentNumber: d.documentNumber,
          phone: d.phone,
          isActive: d.isActive,
          isAuthorizedSigner: d.isAuthorizedSigner,
          createdAt: d.createdAt,
          roles: d.roles,
        }));
        this.applyFilters();
        this.loading = false;
      },
      error: (error: unknown) => {
        console.error('Error loading users:', error);
        this.loading = false;
      }
    });
  }

  applyFilters(): void {
    let result = [...this.users];

    // Search
    if (this.searchTerm) {
      const term = this.searchTerm.toLowerCase();
      result = result.filter(user =>
        user.firstName?.toLowerCase().includes(term) ||
        user.firstSurname?.toLowerCase().includes(term) ||
        user.businessName?.toLowerCase().includes(term) ||
        user.email?.toLowerCase().includes(term) ||
        user.documentNumber?.toLowerCase().includes(term) ||
        user.customerCode?.toLowerCase().includes(term) ||
        user.phone?.toLowerCase().includes(term)
      );
    }

    // Status filter
    if (this.statusFilter === 'active') {
      result = result.filter(u => u.isActive);
    } else if (this.statusFilter === 'inactive') {
      result = result.filter(u => !u.isActive);
    }

    // Person type filter
    if (this.personTypeFilter !== 'all') {
      result = result.filter(u => u.personType === this.personTypeFilter);
    }

    // Sorting
    result.sort((a, b) => {
      let valA = '';
      let valB = '';
      if (this.sortField === 'name') {
        valA = (a.personType === 'J' ? a.businessName : `${a.firstName} ${a.firstSurname}`) || '';
        valB = (b.personType === 'J' ? b.businessName : `${b.firstName} ${b.firstSurname}`) || '';
      } else if (this.sortField === 'email') {
        valA = a.email || '';
        valB = b.email || '';
      } else if (this.sortField === 'date') {
        valA = a.createdAt?.toString() || '';
        valB = b.createdAt?.toString() || '';
      }
      const cmp = valA.localeCompare(valB);
      return this.sortDirection === 'asc' ? cmp : -cmp;
    });

    // Pagination
    this.totalItems = result.length;
    this.totalPages = Math.ceil(this.totalItems / this.pageSize);
    if (this.currentPage > this.totalPages) this.currentPage = Math.max(1, this.totalPages);

    const start = (this.currentPage - 1) * this.pageSize;
    this.filteredUsers = result.slice(start, start + this.pageSize);
  }

  onFilterChange(): void {
    this.currentPage = 1;
    this.applyFilters();
  }

  onSort(field: string): void {
    if (this.sortField === field) {
      this.sortDirection = this.sortDirection === 'asc' ? 'desc' : 'asc';
    } else {
      this.sortField = field;
      this.sortDirection = 'asc';
    }
    this.applyFilters();
  }

  onPageChange(page: number): void {
    this.currentPage = page;
    this.applyFilters();
  }

  // ── Filas por página según el alto de la pantalla ───────────────────
  /** "Automático": las filas/tarjetas que caben sin scroll. */
  autoPageSize = true;
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly fitRows = new FitRows(inject(NgZone), {
    frame: () => this.host.nativeElement.querySelector<HTMLElement>('.users-list-container'),
    area: () => this.host.nativeElement.querySelector<HTMLElement>(this.viewMode === 'table' ? '.table-container' : '.cards-container'),
    item: '.users-table tbody tr, .user-card',
    header: 'thead',
    paused: () => this.loading,
    onChange: (count) => {
      if (!this.autoPageSize) return;
      const firstIndex = (this.currentPage - 1) * this.pageSize; // conserva la primera visible
      this.pageSize = count;
      this.currentPage = Math.floor(firstIndex / count) + 1;
      this.applyFilters();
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
      this.applyFilters();
    }
  }

  onPageSizeChange(): void {
    this.currentPage = 1;
    this.applyFilters();
  }

  clearFilters(): void {
    this.searchTerm = '';
    this.statusFilter = 'all';
    this.personTypeFilter = 'all';
    this.currentPage = 1;
    this.applyFilters();
  }

  getUserName(user: any): string {
    if (user.personType === 'J') {
      return user.businessName || 'Sin nombre';
    }
    return [user.firstName, user.firstSurname].filter(Boolean).join(' ') || 'Sin nombre';
  }

  /** Roles como insignias: primero los de staff y al final Cliente, con su propio color. */
  getRoleBadges(user: any): { label: string; isClient: boolean }[] {
    return (user.roles || [])
      .map((r: any) => ({
        label: this.isClientRoleName(r.name) ? 'Cliente' : r.name === PREP_ROLE ? prepRoleLabel(this.modules) : (r.description || r.name),
        isClient: this.isClientRoleName(r.name),
      }))
      .filter((b: any) => !!b.label)
      .sort((a: any, b: any) => Number(a.isClient) - Number(b.isClient));
  }

  async removeUser(user: any): Promise<void> {
    if (!user?.dependencyId) return;
    const { isConfirmed } = await Swal.fire({
      icon: 'warning', title: '¿Quitar a este usuario del equipo?',
      text: 'Perderá su acceso a la aplicación y su cupo de rol quedará libre.',
      showCancelButton: true, confirmButtonText: 'Quitar', cancelButtonText: 'Cancelar',
    });
    if (!isConfirmed) return;

    // Liberar el cupo del rol antes de desactivar la dependencia.
    const roleRemovals = (user.roles || []).map((r: any) =>
      this.customersService.removeRole(user.userId, r.id, this.contractId!)
    );

    const finish = () => {
      this.customersService.deactivateDependency(user.dependencyId).subscribe({
        next: () => { this.loadUsers(); this.loadRoles(); },
        error: (error: unknown) => console.error('Error removing user:', error),
      });
    };

    if (roleRemovals.length === 0 || !this.contractId) {
      finish();
      return;
    }

    let pending = roleRemovals.length;
    roleRemovals.forEach((obs: Observable<any>) => {
      obs.subscribe({ next: () => { if (--pending === 0) finish(); }, error: () => { if (--pending === 0) finish(); } });
    });
  }
}
