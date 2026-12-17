import { Component, ViewChild, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { SalesDashboardComponent } from '../sales/dashboard/sales-dashboard.component';
import { SalesListComponent } from '../sales/list/sales-list.component';
import { SaleFormComponent } from '../sales/form/sale-form.component';
import { OrdersComponent } from '../orders/orders.component';
import { PortfolioComponent } from './portfolio/portfolio.component';
import { GiftCardsAdminComponent } from './gift-cards/gift-cards-admin.component';
import { CashRegisterComponent } from './cash-register/cash-register.component';
import { PartnerTipComponent } from '../../shared/components/partner-tip/partner-tip.component';
import { BusinessModulesService } from '../../shared/services/business-modules.service';

/** Pestaña de ?tab= (enlaces de los paneles y del Inicio). */
const COMMERCIAL_TAB_OF: Record<string, 'dashboard' | 'sales' | 'cash' | 'orders' | 'portfolio' | 'giftcards'> = {
  panel: 'dashboard', ventas: 'sales', caja: 'cash', pedidos: 'orders', cartera: 'portfolio', portfolio: 'portfolio', bonos: 'giftcards',
};

@Component({
  selector: 'app-commercial',
  standalone: true,
  imports: [
    PartnerTipComponent,
    CommonModule,
    FormsModule,
    SalesDashboardComponent,
    SalesListComponent,
    SaleFormComponent,
    OrdersComponent,
    PortfolioComponent,
    GiftCardsAdminComponent,
    CashRegisterComponent
  ],
  template: `
    <div class="commercial-container">
      <div class="commercial-header">
        <h5 class="mb-0">Módulo <span class="text-primary fw-bold">COMERCIAL</span> <span style="color: #ff8000">●</span></h5>
      </div>
      <div class="commercial-tabs">
        <button class="tab-button" [class.active]="activeTab === 'dashboard'" (click)="activeTab = 'dashboard'">
          Panel
        </button>
        <button class="tab-button" [class.active]="activeTab === 'sales'" (click)="activeTab = 'sales'">
          Ventas Directas
        </button>
        <button class="tab-button" *ngIf="cash$ | async" [class.active]="activeTab === 'cash'" (click)="activeTab = 'cash'">
          Caja
        </button>
        <button class="tab-button" [class.active]="activeTab === 'orders'" (click)="activeTab = 'orders'">
          Pedidos
        </button>
        <button class="tab-button" *ngIf="credit$ | async" [class.active]="activeTab === 'portfolio'" (click)="activeTab = 'portfolio'">
          Cartera
        </button>
        <button class="tab-button" *ngIf="giftCards$ | async" [class.active]="activeTab === 'giftcards'" (click)="activeTab = 'giftcards'">
          🎁 Bonos
        </button>
      </div>

      <div class="commercial-content">
        <!-- Panel: Resumen de ventas -->
        <div *ngIf="activeTab === 'dashboard'">
          <app-partner-tip placement="ventas"></app-partner-tip>
          <app-sales-dashboard [refreshTrigger]="refreshTrigger" (openCreateModal)="openSaleModal()" (openOrderModal)="goToOrders()" (openCustomerTab)="goToCustomers()"></app-sales-dashboard>
        </div>

        <!-- Ventas Directas -->
        <div *ngIf="activeTab === 'sales'">
          <app-sales-list [refreshTrigger]="refreshTrigger" (openCreateModal)="openSaleModal()"></app-sales-list>
        </div>

        <!-- Caja: apertura, retiros, cortes X y cierre Z -->
        <div *ngIf="activeTab === 'cash'">
          <app-cash-register></app-cash-register>
        </div>

        <!-- Pedidos -->
        <div *ngIf="activeTab === 'orders'">
          <app-orders></app-orders>
        </div>

        <!-- Cartera: cuentas por cobrar y créditos de clientes -->
        <div *ngIf="activeTab === 'portfolio'">
          <app-portfolio></app-portfolio>
        </div>

        <!-- Bonos de regalo vendidos en el MarketPlace -->
        <div *ngIf="activeTab === 'giftcards'">
          <app-gift-cards-admin></app-gift-cards-admin>
        </div>
      </div>

      <!-- Modal para crear venta directa -->
      <div class="modal fade" [class.show]="showSaleModal" [style.display]="showSaleModal ? 'block' : 'none'" tabindex="-1">
        <div class="modal-dialog modal-xl">
          <div class="modal-content">
            <div class="modal-body p-0">
              <app-sale-form [isModal]="true" (saleCreated)="onSaleCreated()" (formCancelled)="showSaleModal = false"></app-sale-form>
            </div>
          </div>
        </div>
      </div>
      <div class="modal-backdrop fade" [class.show]="showSaleModal" *ngIf="showSaleModal"></div>
    </div>
  `,
  styles: [`
    .commercial-container {
      height: 100%;
      display: flex;
      flex-direction: column;
    }

    .commercial-header {
      background: white;
      padding: 1rem 1.5rem;
      border-bottom: 1px solid orange;
      text-align: right;
    }

    .commercial-tabs {
      display: flex;
      background: white;
      border-bottom: 1px solid #e9ecef;
      padding: 0 1rem;
      overflow-x: auto;
      scrollbar-width: none;
    }

    .commercial-tabs::-webkit-scrollbar { display: none; }

    .tab-button {
      padding: 1rem 1.5rem;
      border: none;
      background: transparent;
      color: #6c757d;
      font-weight: 500;
      cursor: pointer;
      border-bottom: 2px solid transparent;
      transition: all 0.2s ease;
      white-space: nowrap;
    }

    .tab-button:hover { color: #007bff; }
    .tab-button.active { color: #007bff; border-bottom-color: #007bff; }

    @media (max-width: 576px) {
      .commercial-tabs { padding: 0 0.25rem; }
      .tab-button { padding: 0.75rem 0.6rem; font-size: 0.78rem; }
    }

    .commercial-content {
      flex: 1;
      overflow: auto;
    }

    .modal { z-index: 1060; }
    .modal-backdrop { z-index: 1055; }
  `]
})
export class CommercialComponent {
  // <app-sale-form> vive siempre montado en el DOM (el modal solo lo
  // oculta/muestra con display:none, no con *ngIf), así que su ngOnInit —y
  // por tanto loadCustomers()/loadProducts()— solo corre una vez al cargar
  // la página. Sin este refresco explícito al abrir, un cliente (rol
  // clienteInout) o producto creado DESPUÉS de esa carga inicial no
  // aparecía hasta recargar toda la página.
  @ViewChild(SaleFormComponent) saleForm?: SaleFormComponent;

  activeTab: 'dashboard' | 'sales' | 'cash' | 'orders' | 'portfolio' | 'giftcards' = 'dashboard';
  showSaleModal = false;
  refreshTrigger = 0;
  /** Pestañas según las funciones del negocio (Configuración). */
  private readonly modules = inject(BusinessModulesService);
  readonly credit$ = this.modules.on$('credit');
  readonly cash$ = this.modules.on$('cash');
  readonly giftCards$ = this.modules.on$('giftCards');

  constructor(private router: Router, route: ActivatedRoute) {
    // /orders y /sales abren su pestaña (los accesos del Dashboard llevan
    // directo a lo que hay que atender); ?tab= elige la pestaña exacta, y
    // también cambia si ya estás en la página (mismo componente).
    const path = this.router.url.split('?')[0];
    if (path === '/orders') this.activeTab = 'orders';
    else if (path === '/sales') this.activeTab = 'sales';
    route.queryParamMap.subscribe((q) => {
      const tab = COMMERCIAL_TAB_OF[q.get('tab') || ''];
      if (tab) this.activeTab = tab;
    });
  }

  openSaleModal(): void {
    this.showSaleModal = true;
    this.saleForm?.loadCustomers();
    this.saleForm?.loadProducts();
    // La caja pudo abrirse o cerrarse, y los medios de pago cambiar, desde que se montó el formulario
    this.saleForm?.loadPaymentSetup();
  }

  onSaleCreated(): void {
    this.showSaleModal = false;
    this.refreshTrigger++;
  }

  goToOrders(): void {
    this.activeTab = 'orders';
  }

  /** Los clientes ahora se registran/gestionan desde el módulo de Usuarios (rol Cliente). */
  goToCustomers(): void {
    this.router.navigate(['/users']);
  }
}
