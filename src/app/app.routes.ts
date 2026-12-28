import { Routes } from '@angular/router';
import { provideRouter } from '@angular/router';

import { ROOT_CONFIGURATION, ROOT_HOME, ROOT_LOGIN, ROOT_REGISTER, ROOT_REQUIRES, ROOT_MATERIALS } from './config/config';
import { AuthGuard } from './shared/guards/auth.guard';
import { ActivePeriodGuard } from './shared/guards/active-period.guard';
import { ActiveParametersGuard } from './core/guards/active-parameters.guard';

import LayoutComponent from './shared/components/layout/layout.component';
import { HomeComponent } from './feature/home/home.component';
import { SetupComponent } from './feature/setup/setup.component';
import { LoginComponent } from './shared/components/login/login.component';
import { ResetPasswordComponent } from './shared/components/reset-password/reset-password.component';
import { RegisterComponent } from './shared/components/register/register.component';
import { MaterialsComponent } from './feature/materials/materials.component';
import { SettingComponent } from './feature/setting/setting.component';
import { KardexComponent } from './feature/kardex/kardex.component';
import { ProductsComponent } from './feature/products/products.component';
import { SalesComponent } from './feature/sales/sales.component';
import { MarketplaceComponent } from './feature/marketplace/marketplace.component';
import { OrderTrackingComponent } from './feature/marketplace/order-tracking/order-tracking.component';
import { CreditPayComponent } from './feature/marketplace/credit-pay/credit-pay.component';
import { UsersComponent } from './feature/users/users.component';
import { ModuleSelectorComponent } from './shared/components/module-selector/module-selector.component';
import { UsagePanelComponent } from './feature/usage-panel/usage-panel.component';
import { PlanComponent } from './feature/plan/plan.component';
import { TrainingSessionsComponent } from './feature/training-sessions/training-sessions.component';
import { CustomersComponent } from './feature/customers/customers.component';
import { OrdersComponent } from './feature/orders/orders.component';
import { CommercialComponent } from './feature/commercial/commercial.component';
import { CombosPromotionsComponent } from './feature/combos-promotions/combos-promotions.component';
import { InventoryComponent } from './feature/inventory/inventory.component';
import { PartnersComponent } from './feature/partners/partners.component';
import { KitchenComponent } from './feature/kitchen/kitchen.component';
import { kitchenHomeGuard } from './shared/guards/kitchen-home.guard';
import { customerStoreGuard } from './shared/guards/customer-store.guard';
import { DiningComponent } from './feature/dining/dining.component';
import { ReservationPageComponent } from './feature/marketplace/dining/reservation-page.component';

import { OnpremLicenseComponent } from './feature/onprem-license/onprem-license.component';

export const routes: Routes = [
    { path: ROOT_LOGIN, component: LoginComponent },
    // Enlace del correo de "¿Olvidaste tu contraseña?" (Authoriza)
    { path: 'reset-password', component: ResetPasswordComponent },
    { path: ROOT_REGISTER, component: RegisterComponent },
    // InOut en sitio: estado e instalación de la licencia (bloqueo total sin ella)
    { path: 'licencia', component: OnpremLicenseComponent, canActivate: [AuthGuard, customerStoreGuard] },
    { path: 'module-selector', component: ModuleSelectorComponent, canActivate: [AuthGuard, customerStoreGuard, kitchenHomeGuard] },
    // Pantalla de preparación (cocina): a pantalla completa, sin el menú de la app
    { path: 'cocina', component: KitchenComponent, canActivate: [AuthGuard, customerStoreGuard] },
    { path: 'marketplace/:tenantId', component: MarketplaceComponent },
    // Seguimiento público de un pedido (enlace que recibe el comprador)
    { path: 'marketplace/:tenantId/pedido/:token', component: OrderTrackingComponent },
    // Reserva de mesa del cliente (enlace privado)
    { path: 'marketplace/:tenantId/reserva/:token', component: ReservationPageComponent },
    // Pago de cartera: enlace del recordatorio de pago (sin cuenta)
    { path: 'pago/:token', component: CreditPayComponent },
    {
        path: '',
        component: LayoutComponent,
        // El usuario de cocina solo tiene la pantalla de preparación
        canActivate: [AuthGuard, customerStoreGuard, kitchenHomeGuard],
        children: [
            { path: ROOT_HOME, component: HomeComponent, canActivate: [AuthGuard, ActivePeriodGuard, ActiveParametersGuard] },
            { path: ROOT_MATERIALS, component: MaterialsComponent, canActivate: [AuthGuard, ActivePeriodGuard, ActiveParametersGuard] },
            { path: 'kardex', component: KardexComponent, canActivate: [AuthGuard, ActivePeriodGuard, ActiveParametersGuard] },
            { path: 'inventory', component: InventoryComponent, canActivate: [AuthGuard, ActivePeriodGuard, ActiveParametersGuard] },
            { path: 'products', component: ProductsComponent, canActivate: [AuthGuard, ActivePeriodGuard, ActiveParametersGuard] },
            { path: 'sales', component: CommercialComponent, canActivate: [AuthGuard, ActivePeriodGuard, ActiveParametersGuard] },
            { path: 'commercial', component: CommercialComponent, canActivate: [AuthGuard, ActivePeriodGuard, ActiveParametersGuard] },
            { path: 'marketplace', component: MarketplaceComponent, canActivate: [AuthGuard, ActivePeriodGuard, ActiveParametersGuard] },
            { path: 'users', component: UsersComponent, canActivate: [AuthGuard, ActivePeriodGuard, ActiveParametersGuard] },
            { path: 'customers', component: CustomersComponent, canActivate: [AuthGuard, ActivePeriodGuard, ActiveParametersGuard] },
            { path: 'orders', component: CommercialComponent, canActivate: [AuthGuard, ActivePeriodGuard, ActiveParametersGuard] },
            { path: 'consumos', component: UsagePanelComponent, canActivate: [AuthGuard, ActivePeriodGuard, ActiveParametersGuard] },
            // Mi plan / actualizar plan: sin exigir periodo activo (una prueba vencida también debe poder cambiar de plan)
            { path: 'plan', component: PlanComponent, canActivate: [AuthGuard] },
            { path: 'mesas', component: DiningComponent, canActivate: [AuthGuard, ActivePeriodGuard, ActiveParametersGuard] },
            { path: 'combos', component: CombosPromotionsComponent, canActivate: [AuthGuard, ActivePeriodGuard, ActiveParametersGuard] },
            { path: 'servicios', component: PartnersComponent, canActivate: [AuthGuard] },
            { path: 'training-sessions', component: TrainingSessionsComponent, canActivate: [AuthGuard, ActivePeriodGuard, ActiveParametersGuard] },
            { path: 'setting', component: SettingComponent, canActivate: [AuthGuard] },
            { path: ROOT_CONFIGURATION, component: SetupComponent, canActivate: [AuthGuard, ActivePeriodGuard, ActiveParametersGuard] },
            { path: '', redirectTo: ROOT_HOME, pathMatch: 'full' }
        ]
    },
    {
        path: '**',
        redirectTo: ROOT_HOME
    }
];
export const appRouting = provideRouter(routes);
