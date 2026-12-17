import { BusinessModulesService } from '../../../shared/services/business-modules.service';
import { PointsPipe } from '../../../shared/pipes/points.pipe';
import { EinvoicingService } from '../../../shared/services/einvoicing.service';
import { AfterViewInit, Component, ElementRef, EventEmitter, HostListener, Input, NgZone, OnDestroy, OnInit, Output, ViewChild, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpClient } from '@angular/common/http';
import { SalesService, Sale } from '../../../shared/services/sales.service';
import { compararPorFechaVenta, fechaVenta } from '../../../shared/utils/fecha-venta';
import { ProductsService, Product } from '../../../shared/services/products.service';
import { PermissionsService } from '../../../shared/services/permissions.service';
import { groupComboLines } from '../../../shared/utils/combo-lines.util';
import { environment } from '../../../../environments/environment';
import { dailyDocs, downloadDailySalesXlsx, localDay } from '../../../shared/utils/daily-sales-xlsx';
import Swal from 'sweetalert2';
import { ReceiptService } from '../../../shared/services/receipt.service';
import { paymentMethodsText } from '../../../shared/services/credit.service';
import { NO_SELLER, Seller, SellerRow, SellersService } from '../../../shared/services/sellers.service';
import { SellersReportComponent } from '../sellers-report/sellers-report.component';

@Component({
  selector: 'app-sales-list',
  standalone: true,
  imports: [PointsPipe, CommonModule, FormsModule, SellersReportComponent],
  template: `
    <div class="sales-list-container" #listBox>
      <div class="list-header">
        <div class="title-container">
          <svg viewBox="0 0 16 16">
            <use xlink:href="./assets/icons/bootstrap-icons.svg#cart-check" />
          </svg>
          /Lista de Ventas
        </div>
        
        <div class="header-actions">
          <a class="action-link" (click)="showFilters = !showFilters" style="cursor:pointer;">
            <svg viewBox="0 0 16 16" width="16" height="16">
              <use xlink:href="./assets/icons/bootstrap-icons.svg#funnel" />
            </svg>
            Filtros
          </a>

          <div class="view-toggle">
            <button class="btn btn-sm" style="border-radius:0 !important;"
              [class.btn-primary]="viewMode === 'table'"
              [class.btn-outline-primary]="viewMode !== 'table'"
              (click)="viewMode = 'table'">
              <svg viewBox="0 0 16 16" width="16" height="16"><use xlink:href="./assets/icons/bootstrap-icons.svg#table" /></svg>
            </button>
            <button class="btn btn-sm" style="border-radius:0 !important;"
              [class.btn-primary]="viewMode === 'cards'"
              [class.btn-outline-primary]="viewMode !== 'cards'"
              (click)="viewMode = 'cards'">
              <svg viewBox="0 0 16 16" width="16" height="16"><use xlink:href="./assets/icons/bootstrap-icons.svg#grid-3x3-gap" /></svg>
            </button>
          </div>

          <a class="action-link" *ngIf="sellersOn$ | async" (click)="viewMode = viewMode === 'sellers' ? 'table' : 'sellers'" style="cursor:pointer;"
             [class.action-link-active]="viewMode === 'sellers'" title="Cuánto vendió cada vendedor en un período">
            <svg viewBox="0 0 16 16" width="16" height="16">
              <use xlink:href="./assets/icons/bootstrap-icons.svg#people" />
            </svg>
            {{ viewMode === 'sellers' ? 'Ver ventas' : 'Por vendedor' }}
          </a>

          <a class="action-link" (click)="downloadDaily()" style="cursor:pointer;" [class.disabled]="exporting"
             title="Ventas directas y pedidos facturados del día, en Excel">
            <svg viewBox="0 0 16 16" width="16" height="16">
              <use xlink:href="./assets/icons/bootstrap-icons.svg#file-earmark-spreadsheet" />
            </svg>
            {{ exporting ? 'Generando…' : 'Ventas del día (.xlsx)' }}
          </a>

          <a class="action-link action-link-primary" (click)="openCreateModal.emit()" style="cursor:pointer;">
            <svg viewBox="0 0 16 16" width="16" height="16">
              <use xlink:href="./assets/icons/bootstrap-icons.svg#plus-circle" />
            </svg>
            Venta
          </a>
        </div>
      </div>

      <!-- Filters Panel -->
      <div class="filters-panel" [class.show]="showFilters">
        <div class="filters-content">
          <div class="filter-group">
            <label>Buscar</label>
            <input type="text" class="form-control" placeholder="Cliente o factura..." [(ngModel)]="searchTerm" (input)="filterSales()">
          </div>
          <div class="filter-group">
            <label>Vendedor</label>
            <select class="form-select" (change)="sellerFilter = $any($event.target).value; filterSales()">
              <option value="" [selected]="!sellerFilter">Todos</option>
              <option *ngFor="let s of sellerOptions" [value]="s.id" [selected]="s.id === sellerFilter">{{ s.name }}</option>
            </select>
          </div>
          <div class="filter-actions">
            <button class="btn btn-outline-secondary btn-sm" (click)="searchTerm = ''; sellerFilter = ''; filterSales()">Limpiar</button>
          </div>
        </div>
      </div>

      <app-sellers-report *ngIf="viewMode === 'sellers'" [admin]="permissions.isAdmin" [refreshTrigger]="refreshTrigger" (pick)="filterBySeller($event)"></app-sellers-report>

      <div class="table-container" #tableBox *ngIf="!loading && viewMode !== 'sellers'">
        <table class="sales-table" *ngIf="filteredSales.length > 0; else noSales">
          <thead>
            <tr>
              <th>Factura</th>
              <th>Cliente</th>
              <th>Vendedor</th>
              <th>Total</th>
              <th>Estado</th>
              <th>Fecha</th>
              <th>Acciones</th>
            </tr>
          </thead>
          <tbody>
            <tr *ngFor="let sale of pagedSales" [class.voided]="sale.dtmVoidedAt">
              <td>{{ sale.strInvoiceCode || 'N/A' }}</td>
              <td>{{ sale.customerName || 'N/A' }}</td>
              <td class="seller-cell">{{ sale.strSellerName || '—' }}</td>
              <td>{{ formatCurrency(sale.total || (sale.fltQuantity || 0) * (sale.fltUnitPrice || 0)) }}</td>
              <td>
                <span class="status-badge cancelled" *ngIf="sale.dtmVoidedAt" [title]="sale.strVoidReason || ''">Anulada</span>
                <span class="status-badge completed" *ngIf="!sale.dtmVoidedAt">Completado</span>
              </td>
              <td>{{ fechaVenta(sale) | date:'short' }}</td>
              <td>
                <div class="action-buttons">
                  <button class="btn btn-sm btn-outline-primary" (click)="viewSale(sale.strId || '')">
                    <svg fill="currentcolor" viewBox="0 0 16 16">
                      <use xlink:href="./assets/icons/bootstrap-icons.svg#eye"></use>
                    </svg>
                    Ver
                  </button>
                </div>
              </td>
            </tr>
          </tbody>
        </table>

        <ng-template #noSales>
          <div class="empty-state">
            <svg fill="currentcolor" viewBox="0 0 16 16" class="empty-icon">
              <use xlink:href="./assets/icons/bootstrap-icons.svg#cart-x"></use>
            </svg>
            <h3>No se encontraron ventas</h3>
            <p>Crea tu primera venta para comenzar</p>
          </div>
        </ng-template>
      </div>

      <!-- Paginación: las filas por página dependen del alto disponible en pantalla -->
      <div class="pagination-bar" *ngIf="!loading && viewMode !== 'sellers' && filteredSales.length > 0">
        <span class="pagination-info">
          {{ (currentPage - 1) * pageSize + 1 }}–{{ Math.min(currentPage * pageSize, filteredSales.length) }} de {{ filteredSales.length }} ventas
        </span>
        <div class="pagination-buttons" *ngIf="totalPages > 1">
          <button type="button" class="btn btn-sm btn-outline-primary" [disabled]="currentPage === 1" (click)="goToPage(currentPage - 1)" aria-label="Página anterior">‹ Anterior</button>
          <span class="page-info">Página {{ currentPage }} de {{ totalPages }}</span>
          <button type="button" class="btn btn-sm btn-outline-primary" [disabled]="currentPage === totalPages" (click)="goToPage(currentPage + 1)" aria-label="Página siguiente">Siguiente ›</button>
        </div>
      </div>

      <div class="loading-container" *ngIf="loading">
        <div class="loading-spinner"></div>
        <p>Cargando ventas...</p>
      </div>
    </div>

    <!-- Modal Ver Venta -->
    <div class="modal fade" [class.show]="showViewModal" [style.display]="showViewModal ? 'block' : 'none'" tabindex="-1">
      <div class="modal-dialog" style="max-width: 75vw; width: 75vw;">
        <div class="modal-content">
          <div class="modal-header" style="border-bottom: 1px solid orange;">
            <h5 class="modal-title">
              Factura <span class="text-primary fw-bold">{{ selectedSale?.strInvoiceCode || 'N/A' }}</span>
              <span style="color: #ff8000">●</span>
            </h5>
            <button type="button" class="btn-close" (click)="closeViewModal()"></button>
          </div>
          <div class="modal-body" style="background-color: #f8f9fa;">
            <!-- Venta anulada -->
            <div *ngIf="selectedSale?.dtmVoidedAt" class="void-banner">
              <strong>Venta anulada</strong> el {{ selectedSale?.dtmVoidedAt | date:'dd/MM/yyyy h:mm a' }}<span *ngIf="selectedSale?.strVoidedBy"> por {{ selectedSale?.strVoidedBy }}</span>.
              <div *ngIf="selectedSale?.strVoidReason">Motivo: {{ selectedSale?.strVoidReason }}</div>
            </div>

            <!-- Detalles de la venta -->
            <div *ngIf="selectedSale" class="mb-3">
              <h6 class="search-details-title">Detalles de la venta</h6>
              <div class="search-details-container">
                <table class="search-details-table">
                  <tbody>
                    <tr class="first-row">
                      <td class="stacked-cell" colspan="1">
                        <div class="label-text">Código de Factura</div>
                        <div class="value-text fw-bold">
                          {{ selectedSale.strInvoiceCode || 'N/A' }}
                        </div>
                      </td>
                      <td class="stacked-cell" colspan="1">
                        <div class="label-text">Cliente</div>
                        <div class="value-text fw-bold">
                          {{ selectedSale.customerName || 'N/A' }}
                        </div>
                      </td>
                      <td class="stacked-cell" colspan="1">
                        <div class="label-text">Vendedor</div>
                        <div class="value-text">
                          {{ selectedSale.strSellerName || 'Sin vendedor' }}
                          <button type="button" class="btn btn-link btn-sm p-0 ms-1 align-baseline" *ngIf="permissions.isAdmin" (click)="changeSeller(selectedSale)" title="Corregir el vendedor de esta venta">Cambiar</button>
                        </div>
                      </td>
                      <td class="stacked-cell" colspan="1">
                        <div class="label-text text-center">Fecha</div>
                        <div class="value-text text-center">
                          {{ fechaVenta(selectedSale) | date: 'dd/MM/yyyy' }}
                        </div>
                      </td>
                    </tr>
                    <tr class="second-row">
                      <td colspan="4" style="padding: 0;">
                        <table class="movements-table" style="width: 100%; margin: 0;">
                          <thead>
                            <tr class="bg-primary text-white">
                              <th class="text-center">Producto</th>
                              <th class="text-center">Cantidad</th>
                              <th class="text-center">Precio Unitario</th>
                              <th class="text-center">Total</th>
                            </tr>
                          </thead>
                          <tbody>
                            <tr *ngFor="let item of getDisplayItems(selectedSale)" class="movement-row">
                              <td class="align-middle" style="text-align: left;">
                                {{ item.product }}
                                <small *ngIf="item.promotionName" style="color:#c2410c; font-weight:600;"> · {{ item.promotionName }}</small>
                                <div *ngIf="item.components?.length" style="font-size:0.75rem; color:#6b7280;">Incluye: {{ item.components.join(', ') }}</div>
                                <div *ngIf="item.lots" class="lot-ref">{{ item.lots }}</div>
                              </td>
                              <td class="text-center align-middle">{{ item.quantity }}</td>
                              <td class="align-middle" style="text-align: right;">{{ formatCurrency(item.unitPrice) }}</td>
                              <td class="align-middle" style="text-align: right;">{{ formatCurrency(item.total) }}</td>
                            </tr>
                          </tbody>
                        </table>
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>

            <!-- Pago: medio, referencia y volante -->
            <div class="pay-proof mt-3" *ngIf="selectedSale">
              <div>
                <strong>Pago:</strong> {{ paymentText(selectedSale) }}
                <span *ngIf="selectedSale.strPaymentReference"> · Ref. {{ selectedSale.strPaymentReference }}</span>
                <div class="small text-muted" *ngIf="$any(selectedSale).intPointsEarned || $any(selectedSale).intPointsRedeemed">
                  ★ Puntos:
                  <span *ngIf="$any(selectedSale).intPointsRedeemed">usó {{ $any(selectedSale).intPointsRedeemed | pts }}</span>
                  <span *ngIf="$any(selectedSale).intPointsRedeemed && $any(selectedSale).intPointsEarned"> · </span>
                  <span *ngIf="$any(selectedSale).intPointsEarned">ganó {{ $any(selectedSale).intPointsEarned | pts }}</span>
                  <span *ngIf="selectedSale.dtmVoidedAt"> (reversados al anular)</span>
                </div>
              </div>
              <a *ngIf="selectedSale.strPaymentProofUrl" [href]="selectedSale.strPaymentProofUrl" target="_blank" rel="noopener" class="pay-proof-thumb" title="Ver el volante">
                <img [src]="selectedSale.strPaymentProofUrl" alt="Volante del pago">
              </a>
              <label class="btn btn-sm btn-outline-primary mb-0" *ngIf="canAttachProof(selectedSale)">
                {{ uploadingProof ? 'Subiendo…' : (selectedSale.strPaymentProofUrl ? 'Cambiar volante' : 'Adjuntar volante') }}
                <input type="file" hidden accept="image/jpeg,image/png,image/webp" (change)="attachProof($event)" [disabled]="uploadingProof">
              </label>
            </div>

            <!-- Documento electrónico DIAN (si el negocio tiene la facturación electrónica activa) -->
            <div class="einv mt-2" *ngIf="selectedSale?.strEinvoiceStatus && selectedSale as es" [class.einv--error]="es.strEinvoiceStatus === 'ERROR' || es.strEinvoiceStatus === 'RECHAZADO'">
              <span>🧾 <strong>{{ einvoiceLabel(es) }}</strong></span>
              <span class="einv-status">{{ einvoiceStatusText(es.strEinvoiceStatus || '') }}</span>
              <span *ngIf="es.strEinvoiceCreditNote"> · Nota crédito {{ es.strEinvoiceCreditNote }}</span>
              <small class="d-block" *ngIf="es.strEinvoiceMessage">{{ es.strEinvoiceMessage }}</small>
              <button type="button" class="btn btn-sm btn-outline-primary mt-1" *ngIf="es.strEinvoiceStatus === 'ERROR' && !es.dtmVoidedAt" [disabled]="retryingEinvoice" (click)="retryEinvoice()">
                {{ retryingEinvoice ? 'Enviando…' : 'Reintentar documento electrónico' }}
              </button>
            </div>

            <!-- Resumen de totales -->
            <div class="mt-3 p-3" style="background-color: #e7f3ff; border-radius: 5px; border: 2px solid #0066cc;">
              <div class="row">
                <div class="col-md-4">
                  <strong>Subtotal:</strong> {{ formatCurrency(selectedSale?.subtotal || 0) }}
                </div>
                <div class="col-md-4" style="text-align: center;">
                  <strong>Impuestos:</strong> {{ formatCurrency(selectedSale?.tax || 0) }}
                </div>
                <div class="col-md-4" style="text-align: right;">
                  <strong>Total:</strong> {{ formatCurrency(selectedSale?.total || (selectedSale?.fltQuantity || 0) * (selectedSale?.fltUnitPrice || 0)) }}
                </div>
              </div>
            </div>
          </div>
          <div class="modal-footer" style="border-top: 1px solid orange">
            <button type="button" class="btn btn-outline-danger me-auto" *ngIf="permissions.isAdmin && selectedSale && !selectedSale.dtmVoidedAt"
              (click)="voidSale()" [disabled]="voiding" title="Para una venta registrada por error: el stock vuelve al inventario">
              <svg fill="currentcolor" viewBox="0 0 16 16" style="width: 16px; height: 16px;">
                <use xlink:href="./assets/icons/bootstrap-icons.svg#x-octagon"></use>
              </svg>
              {{ voiding ? 'Anulando…' : 'Anular venta' }}
            </button>
            <div class="receipt-actions" role="group" aria-label="Comprobante">
              <button type="button" class="ra-btn" (click)="receiptAction('print')" title="Imprimir el tiquete (tiquetera)" aria-label="Imprimir el tiquete">
                <svg viewBox="0 0 16 16"><use xlink:href="./assets/icons/bootstrap-icons.svg#printer"></use></svg>
              </button>
              <button type="button" class="ra-btn" (click)="receiptAction('pdf')" title="Guardar el tiquete en PDF" aria-label="Guardar el tiquete en PDF">
                <svg viewBox="0 0 16 16"><use xlink:href="./assets/icons/bootstrap-icons.svg#file-earmark-pdf"></use></svg>
              </button>
              <button type="button" class="ra-btn ra-btn--wa" (click)="receiptAction('whatsapp')" title="Enviar por WhatsApp" aria-label="Enviar por WhatsApp">
                <svg viewBox="0 0 16 16"><use xlink:href="./assets/icons/bootstrap-icons.svg#whatsapp"></use></svg>
              </button>
              <button type="button" class="ra-btn ra-btn--mail" (click)="receiptAction('email')" title="Enviar por correo" aria-label="Enviar por correo">
                <svg viewBox="0 0 16 16"><use xlink:href="./assets/icons/bootstrap-icons.svg#envelope"></use></svg>
              </button>
            </div>
            <button type="button" class="btn btn-outline-primary" (click)="generatePDF()">
              <svg fill="currentcolor" viewBox="0 0 16 16" style="width: 16px; height: 16px; margin-right: 0.5rem;">
                <use xlink:href="./assets/icons/bootstrap-icons.svg#file-earmark-pdf"></use>
              </svg>
              Generar PDF
            </button>
            <button type="button" class="btn btn-secondary" (click)="closeViewModal()">Cerrar</button>
          </div>
        </div>
      </div>
    </div>
    <div class="modal-backdrop fade" [class.show]="showViewModal" *ngIf="showViewModal"></div>
  `,
  styles: [`
    .einv { padding: 8px 12px; border-radius: 8px; background: #f0fdf4; border: 1px solid #bbf7d0; font-size: 0.88rem; }
    .einv--error { background: #fef2f2; border-color: #fecaca; }
    .einv-status { margin-left: 6px; font-size: 0.8rem; color: #475569; }
    .pay-proof { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; padding: 10px 12px; border-radius: 8px; background: #f8fafc; border: 1px solid #e2e8f0; font-size: 0.9rem; }
    .pay-proof > div { flex: 1; min-width: 200px; }
    .pay-proof-thumb img { display: block; width: 56px; height: 56px; object-fit: cover; border-radius: 8px; border: 1px solid #cbd5e1; }
    .receipt-actions { display: inline-flex; gap: 6px; padding: 3px; border-radius: 999px; background: #f1f5f9; }
    .ra-btn { display: grid; place-items: center; width: 36px; height: 36px; border: 0; border-radius: 50%; background: #fff; color: #1d4ed8; cursor: pointer; box-shadow: 0 1px 2px rgba(15, 23, 42, .12); }
    .ra-btn svg { width: 17px; height: 17px; fill: currentColor; }
    .ra-btn:hover { background: #1d4ed8; color: #fff; }
    .ra-btn--wa { color: #16a34a; }
    .ra-btn--wa:hover { background: #16a34a; }
    .ra-btn--mail { color: #ea580c; }
    .ra-btn--mail:hover { background: #ea580c; }
    .pagination-bar {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 0.75rem;
      flex-wrap: wrap;
      flex-shrink: 0;
      padding: 0.4rem 1rem;
      background: white;
      border-top: 1px solid #e9ecef;
      font-size: 0.8125rem;
      color: #6c757d;
    }
    .pagination-buttons { display: flex; align-items: center; gap: 0.5rem; }
    .pagination-buttons .btn:disabled { opacity: 0.45; cursor: default; }
    .pagination-buttons .btn:disabled:hover { background: transparent; color: #007bff; }
    .page-info { white-space: nowrap; }

    .sales-list-container {
      /* Respaldo; el alto real se ajusta al espacio que queda en la ventana (fitToViewport) */
      height: calc(100vh - 200px);
      min-height: 320px;
      display: flex;
      flex-direction: column;
      background: #f8f9fa;
      border-top: 1px solid orange;
      border-bottom: 1px solid orange;
    }
    
    .list-header {
      display: flex;
      justify-content: space-between;
      align-items: center;
      padding: 0.6rem 1.5rem;
      background: white;
      border-bottom: 1px solid #e9ecef;
      flex-shrink: 0;
      flex-wrap: wrap;
      gap: 0.75rem;
    }
    
    .title-container {
      display: flex;
      align-items: center;
      font-size: 0.78rem;
      color: #6E6E6E;
    }
    
    .title-container svg {
      width: 16px;
      height: 16px;
      margin-right: 0.3rem;
      fill: #6E6E6E;
    }
    
    .header-actions {
      display: flex;
      align-items: center;
      gap: 0.75rem;
    }

    .view-toggle {
      display: flex;
      border-radius: 0;
      overflow: hidden;
      border: 1px solid #dee2e6;
    }

    .view-toggle .btn {
      border-radius: 0;
      border: none;
      border-right: 1px solid #dee2e6;
    }

    .view-toggle .btn:last-child {
      border-right: none;
    }

    .action-link {
      display: flex;
      align-items: center;
      gap: 0.4rem;
      color: #6c757d;
      font-weight: 500;
      font-size: 15px;
      text-decoration: none;
      white-space: nowrap;
    }

    .action-link svg {
      width: 15px;
      height: 15px;
      fill: currentColor;
    }

    .action-link.disabled { opacity: 0.6; pointer-events: none; }
    .action-link.action-link-active { color: #0057B8; font-weight: 600; }
    .seller-cell { color: #4b5563; max-width: 180px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }

    .action-link:hover {
      color: #495057;
    }

    .action-link.action-link-primary {
      color: #0066cc;
    }

    .action-link.action-link-primary svg {
      fill: #0066cc;
    }

    .action-link.action-link-primary:hover {
      color: #004a99;
    }

    .filters-panel {
      background: #f8f9fa;
      border-bottom: 1px solid #e9ecef;
      max-height: 0;
      overflow: hidden;
      transition: max-height 0.3s ease, padding 0.3s ease;
      padding: 0 1.5rem;
    }

    .filters-panel.show {
      max-height: 500px;
      overflow: visible;
      padding: 1rem 1.5rem;
    }

    .filters-content {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(150px, 1fr));
      gap: 0.75rem;
      align-items: end;
    }

    .filter-group {
      display: flex;
      flex-direction: column;
      gap: 0.25rem;
    }

    .filter-group label {
      font-size: 0.875rem;
      font-weight: 500;
      color: #495057;
    }

    .filter-actions {
      display: flex;
      align-items: flex-end;
      margin-top: 1.25rem;
    }
    
    .table-container {
      flex: 1;
      overflow: auto;
      background: white;
    }
    
    .sales-table {
      width: 100%;
      border-collapse: collapse;
      margin: 0;
    }
    
    .sales-table th {
      background: #f8f9fa;
      border-bottom: 2px solid #dee2e6;
      font-weight: 700;
      font-size: 0.8125rem;
      padding: 0.5rem 0.75rem;
      white-space: nowrap;
      color: #495057;
      position: sticky;
      top: 0;
      z-index: 1;
    }

    /* Filas compactas: más ventas a la vista sin scroll */
    .sales-table td {
      padding: 0.35rem 0.75rem;
      font-size: 0.875rem;
      line-height: 1.3;
      vertical-align: middle;
      border-bottom: 1px solid #e9ecef;
    }
    
    .sales-table tbody tr:hover {
      background: #f8f9fa;
    }
    
    .status-badge {
      padding: 0.1rem 0.45rem;
      border-radius: 12px;
      font-size: 0.7rem;
      font-weight: 500;
      text-transform: uppercase;
    }
    
    .status-badge.completed {
      background: #d4edda;
      color: #155724;
    }
    
    .status-badge.pending {
      background: #fff3cd;
      color: #856404;
    }
    
    .status-badge.cancelled {
      background: #f8d7da;
      color: #721c24;
    }

    .sales-table tr.voided td { color: #9ca3af; }
    .lot-ref { font-size: 0.75rem; color: #0057B8; font-weight: 600; }
    .sales-table tr.voided td:nth-child(3) { text-decoration: line-through; }

    .void-banner {
      background: #fef2f2;
      border: 1px solid #fecaca;
      color: #991b1b;
      border-radius: 6px;
      padding: 0.6rem 0.8rem;
      margin-bottom: 0.75rem;
      font-size: 0.9rem;
    }

    .btn-outline-danger {
      color: #dc3545;
      border-color: #dc3545;
      background-color: transparent;
    }

    .btn-outline-danger:hover:not(:disabled) {
      background-color: #dc3545;
      color: white;
    }
    
    .action-buttons {
      display: flex;
      gap: 0.25rem;
    }
    
    .action-buttons .btn {
      padding: 0.125rem 0.5rem;
      gap: 0.3rem;
    }
    
    .action-buttons svg {
      width: 14px;
      height: 14px;
    }
    
    .empty-state {
      flex: 1;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      padding: 3rem;
      text-align: center;
    }
    
    .empty-icon {
      width: 64px;
      height: 64px;
      fill: #6c757d;
      margin-bottom: 1rem;
    }
    
    .empty-state h3 {
      color: #333;
      margin-bottom: 0.5rem;
    }
    
    .empty-state p {
      color: #6c757d;
      margin-bottom: 1.5rem;
    }
    
    .loading-container {
      flex: 1;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      padding: 3rem;
    }
    
    .loading-spinner {
      width: 40px;
      height: 40px;
      border: 4px solid #e9ecef;
      border-top: 4px solid #007bff;
      border-radius: 50%;
      animation: spin 1s linear infinite;
      margin-bottom: 1rem;
    }
    
    @keyframes spin {
      0% { transform: rotate(0deg); }
      100% { transform: rotate(360deg); }
    }
    
    .btn {
      display: inline-flex;
      align-items: center;
      gap: 0.5rem;
      padding: 0.5rem 1rem;
      border-radius: 6px;
      font-size: 0.875rem;
      font-weight: 500;
      text-decoration: none;
      border: 1px solid transparent;
      transition: all 0.2s ease;
      cursor: pointer;
    }
    
    .btn svg {
      width: 16px;
      height: 16px;
    }
    
    .btn-primary {
      background-color: #007bff;
      color: white;
      border-color: #007bff;
    }
    
    .btn-primary:hover {
      background-color: #0056b3;
      border-color: #0056b3;
    }
    
    .btn-outline-primary {
      color: #007bff;
      border-color: #007bff;
      background-color: transparent;
    }
    
    .btn-outline-primary:hover {
      background-color: #007bff;
      color: white;
    }
    
    .btn-sm {
      padding: 0.25rem 0.5rem;
      font-size: 0.75rem;
    }
    
    .btn-sm svg {
      width: 14px;
      height: 14px;
    }

    @media (max-width: 768px) {
      .list-header {
        flex-direction: column;
        gap: 0.75rem;
        align-items: stretch;
        padding: 0.75rem 1rem;
      }
      
      .header-actions {
        justify-content: space-between;
      }

      .filters-content {
        grid-template-columns: 1fr;
      }

      .filters-panel.show {
        padding: 0.75rem 1rem 0.5rem 1rem;
      }
      
      .sales-table th:nth-child(2),
      .sales-table td:nth-child(2),
      .sales-table th:nth-child(5),
      .sales-table td:nth-child(5) {
        display: none;
      }
      
      .sales-table th,
      .sales-table td {
        padding: 0.5rem;
        font-size: 0.8rem;
      }
    }

    /* Estilos del kardex para el modal */
    .search-details-title {
      color: #0066cc;
      margin-bottom: 0.5rem;
      padding-bottom: 0.5rem;
      border-bottom: none;
    }

    .search-details-container {
      background-color: #DAE8FC;
      padding: 0;
      border: 2px solid #6C8EBF;
    }

    .search-details-table {
      width: 100%;
      margin: 0;
      border-collapse: collapse;
    }

    .search-details-table td {
      padding: 0.5rem;
      border: none;
    }

    .search-details-table .stacked-cell {
      background-color: #DAE8FC;
      padding: 0;
      vertical-align: top;
    }

    .search-details-table .stacked-cell .label-text {
      background-color: #DAE8FC;
      color: #6c757d;
      font-size: 0.85rem;
      padding: 0.25rem 0.5rem;
      border-bottom: none;
    }

    .search-details-table .stacked-cell .value-text {
      background-color: #DAE8FC;
      color: #000;
      padding: 0.5rem;
      font-weight: bold;
    }

    .balance-box {
      background-color: #000;
      color: white;
      padding: 0.5rem;
      margin: 0;
      font-weight: bold;
      display: inline-block;
      min-width: 120px;
    }

    .search-details-table .first-row {
      border-bottom: 3px solid #ff9966;
    }

    .search-details-table .first-row td {
      border-bottom: 3px solid #ff9966;
    }

    .modal {
      position: fixed;
      top: 0;
      left: 0;
      width: 100%;
      height: 100%;
      z-index: 1050;
    }
    
    .modal.show {
      display: flex !important;
      align-items: center;
      justify-content: center;
    }
    
    .modal-backdrop {
      position: fixed;
      top: 0;
      left: 0;
      width: 100%;
      height: 100%;
      background-color: rgba(0,0,0,0.5);
      z-index: 1040;
    }

    .movements-table-container {
      border: 2px solid #0066cc;
      overflow: hidden;
      width: 100%;
    }

    .movements-table {
      table-layout: fixed;
      width: 100% !important;
    }
    
    .movements-table th:nth-child(1) { width: 40% !important; }
    .movements-table th:nth-child(2) { width: 20% !important; }
    .movements-table th:nth-child(3) { width: 20% !important; }
    .movements-table th:nth-child(4) { width: 20% !important; }
    
    .movements-table td:nth-child(1) { width: 40% !important; }
    .movements-table td:nth-child(2) { width: 20% !important; }
    .movements-table td:nth-child(3) { width: 20% !important; }
    .movements-table td:nth-child(4) { width: 20% !important; }
  `]
})
export class SalesListComponent implements OnInit, AfterViewInit, OnDestroy {
  /** Fecha de venta para la plantilla (ver shared/utils/fecha-venta). */
  readonly fechaVenta = fechaVenta;
  @Input() refreshTrigger = 0;
  @Output() openCreateModal = new EventEmitter<void>();
  
  sales: Sale[] = [];
  filteredSales: Sale[] = [];
  products: Product[] = [];
  selectedSale: Sale | null = null;
  loading = false;
  searchTerm = '';
  showFilters = false;
  viewMode: 'table' | 'cards' | 'sellers' = 'table';
  /** Filtro por vendedor ('' = todos; NO_SELLER = ventas sin vendedor). */
  sellerFilter = '';
  sellerOptions: { id: string; name: string }[] = [];
  private readonly sellersService = inject(SellersService);
  /** «Por vendedor» solo si el negocio usa vendedor en la venta. */
  readonly sellersOn$ = inject(BusinessModulesService).on$('sellers');
  showViewModal = false;
  exporting = false;
  voiding = false;
  readonly Math = Math;

  // ── Paginación según el alto de la pantalla ─────────────────────────
  /** Filas por página: las que caben en el alto disponible de la tabla. */
  pageSize = 10;
  currentPage = 1;
  /** Alto de fila compacta (respaldo si aún no hay filas para medir). */
  private static readonly ROW_HEIGHT = 37;
  /** Margen libre bajo la lista, en px. */
  private static readonly BOTTOM_GAP = 12;
  @ViewChild('listBox') private listBox?: ElementRef<HTMLElement>;
  private tableBoxEl?: HTMLElement;
  /** El alto de la tabla cambia con la ventana y con el panel de filtros: se recalcula al vuelo. */
  private readonly tableResize = typeof ResizeObserver !== 'undefined'
    ? new ResizeObserver(() => this.zone.run(() => this.computePageSize()))
    : null;
  @ViewChild('tableBox') private set tableBox(ref: ElementRef<HTMLElement> | undefined) {
    const el = ref?.nativeElement;
    if (el === this.tableBoxEl) return;
    if (this.tableBoxEl) this.tableResize?.unobserve(this.tableBoxEl);
    this.tableBoxEl = el;
    if (el) { this.tableResize?.observe(el); this.scheduleLayout(); }
  }
  private layoutTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly zone = inject(NgZone);

  get totalPages(): number {
    return Math.max(1, Math.ceil(this.filteredSales.length / this.pageSize));
  }

  get pagedSales(): Sale[] {
    const start = (this.currentPage - 1) * this.pageSize;
    return this.filteredSales.slice(start, start + this.pageSize);
  }

  goToPage(page: number): void {
    this.currentPage = Math.min(this.totalPages, Math.max(1, page));
    if (this.tableBoxEl) this.tableBoxEl.scrollTop = 0;
  }

  ngAfterViewInit(): void {
    this.scheduleLayout();
  }

  ngOnDestroy(): void {
    this.tableResize?.disconnect();
    if (this.layoutTimer) clearTimeout(this.layoutTimer);
  }

  @HostListener('window:resize')
  onWindowResize(): void {
    this.scheduleLayout();
  }

  /** Recalcula después de que Angular pinte (y agrupa varios eventos de resize). */
  private scheduleLayout(): void {
    if (this.layoutTimer) clearTimeout(this.layoutTimer);
    this.layoutTimer = setTimeout(() => {
      this.layoutTimer = null;
      this.fitToViewport();
      this.computePageSize();
    }, 50);
  }

  /** La lista ocupa hasta el borde inferior de la ventana, sea cual sea el tamaño de pantalla. */
  private fitToViewport(): void {
    const box = this.listBox?.nativeElement;
    if (!box || !box.getClientRects().length) return; // pestaña oculta
    const top = box.getBoundingClientRect().top;
    const height = Math.max(320, Math.floor(window.innerHeight - top - SalesListComponent.BOTTOM_GAP));
    box.style.height = `${height}px`;
  }

  /** Cuántas filas caben en la tabla sin scroll: alto libre ÷ alto de una fila. */
  private computePageSize(): void {
    const el = this.tableBoxEl;
    if (!el || !el.clientHeight) return;
    const headH = el.querySelector('thead')?.getBoundingClientRect().height || SalesListComponent.ROW_HEIGHT;
    const rowH = el.querySelector('tbody tr')?.getBoundingClientRect().height || SalesListComponent.ROW_HEIGHT;
    const fit = Math.max(3, Math.floor((el.clientHeight - headH) / rowH));
    if (fit === this.pageSize) return;
    // Conserva la primera venta visible al cambiar el tamaño de página
    const firstIndex = (this.currentPage - 1) * this.pageSize;
    this.pageSize = fit;
    this.currentPage = Math.min(this.totalPages, Math.floor(firstIndex / fit) + 1);
  }

  constructor(private salesService: SalesService, private productsService: ProductsService, private http: HttpClient, public permissions: PermissionsService, private receipts: ReceiptService) {}

  ngOnInit(): void {
    this.loadSales();
    this.loadProducts();
  }

  ngOnChanges(): void {
    if (this.refreshTrigger > 0) {
      this.loadSales();
    }
  }

  loadSales(): void {
    this.loading = true;
    
    // Con las anuladas, para verlas marcadas en la lista
    this.salesService.getSales(true).subscribe({
      next: (response: any) => {
        // Por fecha de venta, la más reciente primero (el API ordena por fecha de registro).
        this.sales = [...(response.data || response)].sort(compararPorFechaVenta);
        this.buildSellerOptions();
        // Conserva la búsqueda y el filtro de vendedor al refrescar
        this.filterSales();
        this.loading = false;
        this.scheduleLayout();
      },
      error: (error) => {
        console.error('Error loading sales:', error);
        this.sales = [];
        this.filteredSales = [];
        this.loading = false;
      }
    });
  }

  /**
   * Descarga en .xlsx las ventas de un día (hoy por defecto): ventas directas
   * y pedidos facturados ese día, con resumen, documentos y detalle.
   */
  async downloadDaily(): Promise<void> {
    if (this.exporting) return;
    const today = localDay(new Date());
    const pick = await Swal.fire({
      title: 'Ventas del día',
      text: 'Ventas directas y pedidos facturados del día, en Excel.',
      input: 'date',
      inputValue: today,
      inputAttributes: { max: today },
      showCancelButton: true,
      confirmButtonText: 'Descargar .xlsx',
      cancelButtonText: 'Cancelar',
      inputValidator: (v) => (!v ? 'Escoge el día' : null),
    });
    if (!pick.isConfirmed || !pick.value) return;
    const day = String(pick.value);

    this.exporting = true;
    try {
      const [sales, orders, params]: any[] = await Promise.all([
        this.http.get<any>(`${environment.apiUrl}/sales`).toPromise(),
        this.http.get<any>(`${environment.apiUrl}/orders`).toPromise().catch(() => []),
        // Nombre del negocio (parámetros del período) para el título del archivo
        this.http.get<any>(`${environment.apiUrl}/business-params`).toPromise().catch(() => null),
      ]);
      const docs = dailyDocs(sales?.data || sales || [], orders?.data || orders || [], day);
      if (!docs.length) {
        Swal.fire({ icon: 'info', title: 'Sin ventas', text: 'No hay ventas ni pedidos facturados ese día.' });
        return;
      }
      await downloadDailySalesXlsx(docs, day, String(params?.NEGOCIO_NOMBRE || '').trim());
    } catch (err: any) {
      Swal.fire('No se pudo generar el archivo', err?.error?.message || 'Intenta de nuevo.', 'error');
    } finally {
      this.exporting = false;
    }
  }

  filterSales(): void {
    this.currentPage = 1;
    const term = (this.searchTerm || '').toLowerCase();
    const seller = this.sellerFilter;
    if (!term && !seller) {
      this.filteredSales = this.sales;
      return;
    }
    this.filteredSales = this.sales.filter(sale =>
      (!seller || (seller === NO_SELLER ? !sale.strSellerId : sale.strSellerId === seller)) &&
      (!term ||
        (sale.customerName || '').toLowerCase().includes(term) ||
        (sale.strInvoiceCode || '').toLowerCase().includes(term) ||
        (sale.strSellerName || '').toLowerCase().includes(term))
    );
  }

  /** Vendedores que aparecen en las ventas cargadas (para el filtro). */
  private buildSellerOptions(): void {
    const map = new Map<string, string>();
    let none = false;
    for (const s of this.sales) {
      if (s.strSellerId) map.set(s.strSellerId, s.strSellerName || map.get(s.strSellerId) || 'Vendedor');
      else none = true;
    }
    this.sellerOptions = [...map.entries()].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name));
    if (none) this.sellerOptions.push({ id: NO_SELLER, name: 'Sin vendedor' });
  }

  /** Desde el reporte: ver las ventas de ese vendedor. */
  filterBySeller(row: SellerRow): void {
    this.sellerFilter = row.sellerId;
    if (!this.sellerOptions.some((o) => o.id === row.sellerId)) this.sellerOptions.push({ id: row.sellerId, name: row.sellerName });
    this.searchTerm = '';
    this.showFilters = true;
    this.viewMode = 'table';
    this.filterSales();
  }

  /** El administrador corrige el vendedor de una venta (no cambia caja ni inventario). */
  changeSeller(sale: Sale): void {
    if (!sale?.strId) return;
    this.sellersService.list().subscribe(async (list: Seller[]) => {
      const opts: Record<string, string> = {};
      for (const s of list) opts[s.id] = s.role ? `${s.name} · ${s.role}` : s.name;
      if (sale.strSellerId && !opts[sale.strSellerId]) opts[sale.strSellerId] = sale.strSellerName || 'Vendedor';
      const r = await Swal.fire({
        title: 'Vendedor de la venta',
        text: `Factura ${sale.strInvoiceCode || ''}`.trim(),
        input: 'select',
        inputOptions: opts,
        inputValue: sale.strSellerId || '',
        inputPlaceholder: 'Elige el vendedor',
        showCancelButton: true,
        confirmButtonText: 'Guardar',
        cancelButtonText: 'Cancelar',
        confirmButtonColor: '#0057B8',
        reverseButtons: true,
        inputValidator: (v) => (v ? null : 'Elige el vendedor'),
      });
      if (!r.isConfirmed || !r.value || r.value === sale.strSellerId) return;
      const pick = list.find((s) => s.id === r.value) || { id: r.value, name: sale.strSellerName || 'Vendedor' };
      this.sellersService.updateSaleSeller(sale.strId!, pick).subscribe({
        next: (res) => {
          for (const x of [sale, ...this.sales.filter((y) => y.strId === sale.strId)]) { x.strSellerId = res.sellerId; x.strSellerName = res.sellerName; }
          this.buildSellerOptions();
          this.filterSales();
          Swal.fire({ icon: 'success', title: 'Vendedor actualizado', timer: 1600, showConfirmButton: false });
        },
        error: (e) => Swal.fire({ icon: 'error', title: 'No se pudo cambiar', text: e?.error?.message || 'Intenta de nuevo.' }),
      });
    });
  }

  /** Facturación electrónica: número del documento y estado ante la DIAN. */
  retryingEinvoice = false;
  private readonly einvoicing = inject(EinvoicingService);

  einvoiceLabel(sale: any): string {
    const n = sale?.strEinvoiceNumber;
    return n ? `Documento electrónico ${n}` : 'Documento electrónico';
  }

  einvoiceStatusText(status: string): string {
    return ({
      PENDIENTE: 'Por enviar a la DIAN', EN_PROCESO: 'En validación', ACEPTADO: 'Aceptado por la DIAN',
      RECHAZADO: 'Rechazado por la DIAN', CONTINGENCIA: 'En contingencia: se enviará solo', ERROR: 'No se emitió',
    } as Record<string, string>)[status] || status;
  }

  retryEinvoice(): void {
    const sale = this.selectedSale;
    if (!sale?.strId) return;
    this.retryingEinvoice = true;
    this.einvoicing.retrySale(sale.strId).subscribe({
      next: (docs) => {
        this.retryingEinvoice = false;
        const d = (docs || []).find((x) => x.type === 'FACTURA' || x.type === 'POS');
        if (d) Object.assign(sale, { strEinvoiceNumber: d.fullNumber, strEinvoiceStatus: d.status, strEinvoiceMessage: null });
      },
      error: (e) => {
        this.retryingEinvoice = false;
        Swal.fire('No se pudo emitir', e?.error?.message || 'Intenta de nuevo.', 'warning');
      },
    });
  }

  viewSale(id: string): void {
    this.selectedSale = this.sales.find(sale => sale.strId === id) || null;
    this.showViewModal = true;
  }

  /**
   * Anula la venta abierta (registrada por error): el backend devuelve el
   * stock y, si fue a crédito, anula su cuenta por cobrar (solo sin abonos).
   */
  async voidSale(): Promise<void> {
    const sale = this.selectedSale;
    if (!sale?.strId || this.voiding) return;
    const credit = sale.paymentType === 'CREDITO';
    const res = await Swal.fire({
      icon: 'warning',
      title: `¿Anular la venta ${sale.strInvoiceCode || ''}?`.replace(' ?', '?'),
      html: 'Los productos vuelven al inventario y la venta deja de contar en tus ventas y paneles.' +
        (credit ? '<br>Como fue a crédito, también se anula su cuenta por cobrar (solo si no tiene abonos).' : '') +
        '<br><small>La factura queda en la lista marcada como anulada. Esto no se puede deshacer.</small>',
      input: 'textarea',
      inputLabel: 'Motivo',
      inputPlaceholder: 'Ej.: la registré dos veces, cliente equivocado…',
      inputAttributes: { maxlength: '300' },
      showCancelButton: true,
      confirmButtonText: 'Anular venta',
      cancelButtonText: 'Cancelar',
      confirmButtonColor: '#dc3545',
      inputValidator: (v) => (!String(v || '').trim() ? 'Escribe el motivo' : null),
    });
    if (!res.isConfirmed) return;
    this.voiding = true;
    this.salesService.voidSale(sale.strId, String(res.value).trim()).subscribe({
      next: () => {
        this.voiding = false;
        this.closeViewModal();
        this.loadSales();
        Swal.fire({ icon: 'success', title: 'Venta anulada', text: 'Los productos volvieron al inventario.', timer: 1800, showConfirmButton: false });
      },
      error: (err) => {
        this.voiding = false;
        Swal.fire('No se pudo anular la venta', err?.error?.message || 'Intenta de nuevo.', 'error');
      },
    });
  }

  formatCurrency(amount: number): string {
    return new Intl.NumberFormat('es-CO', {
      style: 'currency',
      currency: 'COP',
      minimumFractionDigits: 2,
      maximumFractionDigits: 2
    }).format(amount);
  }

  getStatusLabel(status: string): string {
    const statusLabels: { [key: string]: string } = {
      'completed': 'Completado',
      'pending': 'Pendiente',
      'cancelled': 'Cancelado'
    };
    return statusLabels[status] || status;
  }

  closeViewModal(): void {
    this.showViewModal = false;
    this.selectedSale = null;
  }

  loadProducts(): void {
    // Todos los productos (GET /products sin límite solo trae 10) y la lista,
    // no la respuesta paginada completa ({ data, total }).
    this.productsService.getAllProducts().subscribe({
      next: (response) => {
        this.products = response?.data || response || [];
      },
      error: (error) => {
        console.error('Error loading products:', error);
      }
    });
  }

  getProductName(productId: string): string {
    // Mock data para productos comunes
    const productNames: { [key: string]: string } = {
      '550e8400-e29b-41d4-a716-446655440000': 'Producto Premium',
      '550e8400-e29b-41d4-a716-446655440001': 'Producto Estándar',
      '550e8400-e29b-41d4-a716-446655440002': 'Producto Básico'
    };
    
    const product = this.products.find(p => p.strId === productId);
    if (product) {
      return product.strName;
    }
    
    return productNames[productId] || 'Producto no encontrado';
  }

  getItems(sale: Sale): any[] {
    if (!sale.items) return [];
    try {
      return typeof sale.items === 'string' ? JSON.parse(sale.items) : sale.items;
    } catch {
      return [];
    }
  }

  /** Ítems para mostrar: cada combo en una sola línea con lo que incluye. */
  getDisplayItems(sale: Sale): any[] {
    return groupComboLines(this.getItems(sale)).map((l) => ({
      product: l.name,
      quantity: l.quantity,
      unitPrice: l.unitPrice,
      total: l.subtotal,
      components: l.components,
      promotionName: l.promotionName,
      lots: l.lots,
    }));
  }

  getItemsText(sale: Sale): string {
    const items = this.getItems(sale);
    return items.map(item => item.product).join(', ');
  }

  uploadingProof = false;

  paymentText(sale: Sale): string {
    if (String(sale.paymentType || '').toUpperCase() === 'CREDITO') return 'Crédito';
    return `Contado · ${paymentMethodsText(sale)}`;
  }

  /** Volante solo en contado no en efectivo, y no en ventas anuladas. */
  canAttachProof(sale: Sale): boolean {
    const methods = sale.payments?.length ? sale.payments.map((p) => p.method) : [sale.paymentMethod || 'EFECTIVO'];
    return !sale.dtmVoidedAt && this.permissions.canCreate && String(sale.paymentType || 'CONTADO').toUpperCase() !== 'CREDITO'
      && methods.some((m) => String(m).toUpperCase() !== 'EFECTIVO');
  }

  attachProof(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    const sale = this.selectedSale;
    if (!file || !sale?.strId) return;
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 5 * 1024 * 1024) {
      Swal.fire('Foto no válida', 'El volante debe ser una foto JPG, PNG o WEBP de máximo 5 MB.', 'warning');
      return;
    }
    this.uploadingProof = true;
    this.salesService.attachPaymentProof(sale.strId, file, '').subscribe({
      next: (saved) => {
        this.uploadingProof = false;
        Object.assign(sale, { strPaymentProofUrl: saved.strPaymentProofUrl, strPaymentReference: saved.strPaymentReference });
        Swal.fire({ toast: true, position: 'top-end', icon: 'success', title: 'Volante guardado', timer: 1800, showConfirmButton: false });
      },
      error: (err) => {
        this.uploadingProof = false;
        Swal.fire('No se pudo guardar el volante', typeof err?.error?.message === 'string' ? err.error.message : 'Intenta de nuevo.', 'error');
      },
    });
  }

  /** Comprobante de la venta: imprimir, guardar en PDF, WhatsApp o correo. */
  receiptAction(kind: 'print' | 'pdf' | 'whatsapp' | 'email'): void {
    const sale = this.selectedSale;
    if (!sale) return;
    const run = kind === 'print' ? this.receipts.print(sale)
      : kind === 'pdf' ? this.receipts.downloadPdf(sale)
      : kind === 'whatsapp' ? this.receipts.shareWhatsapp(sale)
      : this.receipts.sendEmail(sale);
    run.catch(() => Swal.fire('No se pudo', 'Intenta de nuevo.', 'error'));
  }

  generatePDF(): void {
    if (!this.selectedSale || !this.selectedSale.strId) return;

    const apiUrl = `${environment.apiUrl}/sales/${this.selectedSale.strId}/invoice-pdf`;

    this.http.get(apiUrl, { responseType: 'blob' }).subscribe({
      next: (blob) => {
        const url = window.URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = `factura-${this.selectedSale?.strInvoiceCode || 'N-A'}.pdf`;
        link.click();
        window.URL.revokeObjectURL(url);
      },
      error: (error) => {
        console.error('Error descargando factura PDF:', error);
        // Fallback: usar impresión del navegador
        this.generatePDFFallback();
      }
    });
  }

  generatePDFFallback(): void {
    if (!this.selectedSale) return;

    // Crear contenido HTML para imprimir
    const printContent = `
      <html>
        <head>
          <title>Factura ${this.selectedSale.strInvoiceCode || 'N/A'}</title>
          <style>
            body { font-family: Arial, sans-serif; margin: 20px; }
            .header { color: #0066cc; font-size: 18px; font-weight: bold; margin-bottom: 20px; }
            .details-table { width: 100%; border-collapse: collapse; margin-bottom: 20px; }
            .details-table td { padding: 10px; border: 1px solid #6C8EBF; background-color: #DAE8FC; }
            .products-table { width: 100%; border-collapse: collapse; margin-bottom: 20px; }
            .products-table th { background-color: #0066cc; color: white; padding: 10px; text-align: center; }
            .products-table td { padding: 10px; border: 1px solid #ddd; }
            .totals { background-color: #e7f3ff; padding: 15px; border: 2px solid #0066cc; }
            .text-left { text-align: left; }
            .text-center { text-align: center; }
            .text-right { text-align: right; }
          </style>
        </head>
        <body>
          <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 10px; font-size: 12px; color: #666;">
            <div>${new Date().toLocaleDateString('en-US')} ${new Date().toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', hour12: true })}</div>
            <div>Factura ${this.selectedSale.strInvoiceCode || 'N/A'}</div>
            <div>JimmyJon S. A. S.</div>
          </div>
          
          <div class="header">Factura ${this.selectedSale.strInvoiceCode || 'N/A'}</div>
          <hr style="border: 1px solid #0066cc; margin-bottom: 20px;">
          
          <h3>Detalles de la venta</h3>
          <table class="details-table">
            <tr>
              <td><strong>Cliente:</strong><br>${this.selectedSale.customerName || 'N/A'}</td>
              <td><strong>Fecha:</strong><br>${fechaVenta(this.selectedSale)?.toLocaleDateString('es-ES') || ''}</td>
            </tr>
          </table>
          
          <table class="products-table">
            <thead>
              <tr>
                <th>Producto</th>
                <th>Cantidad</th>
                <th>Precio Unitario</th>
                <th>Total</th>
              </tr>
            </thead>
            <tbody>
              ${this.getDisplayItems(this.selectedSale).map(item => `
                <tr>
                  <td class="text-left">${item.product}${item.components?.length ? `<br><small>Incluye: ${item.components.join(', ')}</small>` : ''}${item.lots ? `<br><small>${item.lots}</small>` : ''}</td>
                  <td class="text-center">${item.quantity}</td>
                  <td class="text-right">${this.formatCurrencyForPDF(item.unitPrice)}</td>
                  <td class="text-right">${this.formatCurrencyForPDF(item.total)}</td>
                </tr>
              `).join('')}
            </tbody>
          </table>
          
          <div class="totals">
            <div style="display: flex; justify-content: space-between;">
              <div><strong>Subtotal:</strong> ${this.formatCurrencyForPDF(this.selectedSale.subtotal || 0)}</div>
              <div style="text-align: center;"><strong>Impuestos:</strong> ${this.formatCurrencyForPDF(this.selectedSale.tax || 0)}</div>
              <div style="text-align: right;"><strong>Total:</strong> ${this.formatCurrencyForPDF(this.selectedSale.total || 0)}</div>
            </div>
          </div>
        </body>
      </html>
    `;

    // Abrir ventana de impresión
    const printWindow = window.open('', '_blank');
    if (printWindow) {
      printWindow.document.write(printContent);
      printWindow.document.close();
      printWindow.focus();
      setTimeout(() => {
        printWindow.print();
        printWindow.close();
      }, 250);
    }
  }

  formatCurrencyForPDF(amount: number): string {
    return new Intl.NumberFormat('es-CO', {
      style: 'currency',
      currency: 'COP',
      minimumFractionDigits: 2,
      maximumFractionDigits: 2
    }).format(amount);
  }
}
