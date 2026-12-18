import { Component, Input, OnInit, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { RouterModule } from '@angular/router';
import { take } from 'rxjs/operators';
import { CustomersListComponent } from './list/customers-list.component';
import { CustomerFormComponent } from './form/customer-form.component';
import { CustomersDashboardComponent } from './dashboard/customers-dashboard.component';
import { PriceListsComponent } from './price-lists/price-lists.component';
import { BusinessModulesService } from '../../shared/services/business-modules.service';

@Component({
  selector: 'app-customers',
  standalone: true,
  imports: [CommonModule, RouterModule, CustomersListComponent, CustomerFormComponent, CustomersDashboardComponent, PriceListsComponent],
  templateUrl: './customers.component.html',
  styles: [`
    .customers-container {
      height: 100%;
      display: flex;
      flex-direction: column;
      padding: 0.5rem;
    }
    .module-tabs {
      display: flex;
      gap: 0;
      margin-bottom: 1rem;
      border-bottom: 2px solid #e5e7eb;
    }
    .tab {
      padding: 0.6rem 1.5rem;
      border: none;
      background: transparent;
      font-size: 0.85rem;
      font-weight: 500;
      color: #6b7280;
      cursor: pointer;
      border-bottom: 2px solid transparent;
      margin-bottom: -2px;
      transition: all 0.2s;
    }
    .tab.active {
      color: #0066CC;
      border-bottom-color: #0066CC;
      font-weight: 600;
    }
    .tab:hover:not(.active) { color: #374151; }
    .modal { z-index: 1050; }
    .modal-backdrop { z-index: 1040; }
  `]
})
export class CustomersComponent implements OnInit {
  @Input() embedded = false;
  private readonly bm = inject(BusinessModulesService);

  activeTab: 'panel' | 'list' | 'prices' = 'panel';

  /** Listas de precios: función configurable del negocio. */
  get priceListsOn(): boolean { return this.bm.isOn('priceLists'); }

  /** Pide las funciones del negocio una vez por sesión (la pestaña aparece cuando llegan). */
  ngOnInit(): void { this.bm.modules$.pipe(take(1)).subscribe(); }
  showCreateModal = false;
  refreshTrigger = 0;

  onCustomerCreated() {
    this.showCreateModal = false;
    this.refreshTrigger++;
  }
}
