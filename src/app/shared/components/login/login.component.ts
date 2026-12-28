import { ChangeDetectorRef, Component, ViewChild } from '@angular/core';
import { FormBuilder, FormGroup, Validators } from '@angular/forms';
import { CommonModule } from '@angular/common';
import { FormsModule, ReactiveFormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { AuthService } from '../../services/auth/auth.service';
import { LoginDTO } from '../../model/login';
import { NAME_APP_SHORT } from '../../../config/config';
import { NotificationsComponent } from "../notifications/notifications.component";
import { isKitchenUser } from '../../guards/kitchen-home.guard';
import { CUSTOMER_ROLE } from '../../guards/customer-store.guard';
import { decodeJwtPayload } from '../../utils/jwt.util';

interface ClientContract {
  contractId: string;
  clientName: string;
  packageName: string;
}

@Component({
  selector: 'app-login',
  standalone: true,
  imports: [CommonModule, FormsModule, ReactiveFormsModule, NotificationsComponent, RouterLink],
  templateUrl: './login.component.html',
  styleUrls: ['./login.component.css']
})
export class LoginComponent {
  @ViewChild('notification') notification!: NotificationsComponent;
  loginForm: FormGroup;
  loginDTO: LoginDTO | undefined;
  submitted = false;
  showPassword = false;
  isVisible: boolean = true;
  errorMessage = '';
  
  // Selector de cliente
  showClientSelector: boolean = false;
  availableContracts: ClientContract[] = [];
  selectedContractId: string = '';
  pendingLoginResponse: any = null;

  /** Tiendas de una cuenta de cliente: no entra a la aplicación, solo a su tienda (null = no aplica). */
  customerStores: { tenantId: string; name: string }[] | null = null;
  logoPath: string = './assets/img/logo_inout_v11.png';

  // configuración notificaciones tipo toast
    toastTitle: string = '';
    toastType: 'success' | 'warning' | 'danger' | 'primary' = 'success';
    notifications: Array<{
      title: string;
      type: 'success' | 'warning' | 'danger' | 'primary';
      alertType: 'A' | 'B';
      container: 0 | 1;
      visible: boolean;
    }> = [];
    SWNTF: number = 0;
  // ----------------------------------------------

  // ¿Olvidaste tu contraseña?
  forgotOpen = false;
  forgotEmail = '';
  forgotLoading = false;
  forgotError = '';
  forgotMessage = '';

  openForgot(event: Event): void {
    event.preventDefault();
    this.forgotEmail = (this.loginForm.get('username')?.value || '').trim();
    this.forgotError = '';
    this.forgotMessage = '';
    this.forgotOpen = true;
  }

  sendForgot(): void {
    const email = (this.forgotEmail || '').trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      this.forgotError = 'Escribe un correo válido.';
      return;
    }
    this.forgotLoading = true;
    this.forgotError = '';
    this.authService.forgotPassword(email).subscribe({
      next: (r) => {
        this.forgotLoading = false;
        this.forgotMessage = r?.message || 'Si el correo está registrado, te enviamos un enlace para restablecer tu contraseña.';
        this.cdr.detectChanges();
      },
      error: (err) => {
        this.forgotLoading = false;
        this.forgotError = err?.status === 429
          ? 'Demasiados intentos. Espera unos minutos e intenta de nuevo.'
          : (err?.error?.message || 'No pudimos enviar el enlace. Intenta de nuevo.');
        this.cdr.detectChanges();
      },
    });
  }

  constructor(
    private fb: FormBuilder,
    private router: Router,
    private authService: AuthService, 
    private cdr: ChangeDetectorRef,
    private route: ActivatedRoute,
  ) {
    this.notifications = [];
    this.loginForm = this.fb.group({
      username: ['', [Validators.required, Validators.email]], 
      password: ['', [Validators.required, Validators.minLength(6)]]
    });

    this.loginDTO = {
      applicationName: '', 
      email: '',
      password: ''
    };
  }

  get f() {
    return this.loginForm.controls;
  }

  onSubmit() {
    this.submitted = true;
  
    if (this.loginForm.invalid) {
      this.loginForm.markAllAsTouched();
      return;
    }
  
    const loginDTO = {
      applicationName: NAME_APP_SHORT,
      email: this.loginForm.get('username')?.value,
      password: this.loginForm.get('password')?.value
    };
  
    this.authService.login(loginDTO).subscribe(response => {
      if (response.contracts && response.contracts.length > 1) {
        this.pendingLoginResponse = response;
        this.availableContracts = response.contracts;
        this.showClientSelector = true;
        this.cdr.detectChanges();
      } else {
        this.completeLogin(response);
      }
    }, error => {
      if (error?.error?.code === 'CUSTOMER_ONLY') {
        this.showCustomerStores(error.error.stores || []);
        return;
      }
      this.showToast('Error en la autenticación', 'danger', 'A', 0);
    });
  }

  selectClient() {
    if (!this.selectedContractId) {
      this.showToast('Por favor seleccione un cliente', 'warning', 'A', 0);
      return;
    }

    const completeLoginDTO = {
      email: this.loginForm.get('username')?.value,
      applicationName: NAME_APP_SHORT,
      contractId: this.selectedContractId,
      // Emitido por /auth/login tras validar la contraseña (Authoriza lo exige)
      selectionToken: this.pendingLoginResponse?.selectionToken
    };

    this.authService.completeLogin(completeLoginDTO).subscribe(response => {
      this.showClientSelector = false;
      this.completeLogin(response);
    }, error => {
      if (error?.error?.code === 'CUSTOMER_ONLY') {
        this.showCustomerStores(error.error.stores || []);
        return;
      }
      this.showToast('Error al seleccionar cliente', 'danger', 'A', 0);
    });
  }

  private showCustomerStores(stores: { tenantId: string; name: string }[]) {
    this.showClientSelector = false;
    this.customerStores = stores;
    this.loginForm.get('password')?.reset('');
    this.submitted = false;
    this.cdr.detectChanges();
  }

  private completeLogin(response: any) {
    // Authoriza anterior a CUSTOMER_ONLY (p. ej. una instalación sin actualizar)
    if (response?.user?.rol === CUSTOMER_ROLE) {
      const tenantId = decodeJwtPayload(response.access_token || '')?.tenantId;
      this.showCustomerStores(tenantId ? [{ tenantId, name: response.contract?.clientName || 'la tienda' }] : []);
      return;
    }
    this.authService.setUserSession(response);
    this.showToast('Inicio de sesión exitoso', 'success', 'A', 0);
    // Cocina: directo a la pantalla de preparación
    if (isKitchenUser()) {
      this.router.navigate(['/cocina']);
      return;
    }
    const back = this.safeReturnUrl();
    if (back) {
      this.router.navigateByUrl(back);
      return;
    }
    this.router.navigate(['/module-selector']);
  }

  /** ?returnUrl=… solo si es una ruta interna del MarketPlace (no se redirige a otros sitios). */
  private safeReturnUrl(): string | null {
    const raw = this.route.snapshot.queryParamMap.get('returnUrl') || '';
    return /^\/marketplace\/[a-z0-9-]+(\?[a-z0-9=&-]*)?$/i.test(raw) ? raw : null;
  }

  // Funciones para NOTIFICACIONES
    addNotification(title: string, type: 'success' | 'warning' | 'danger' | 'primary', alertType: 'A' | 'B', container: 0 | 1) {
      this.notifications.push({ title, type, alertType, container, visible: true });
    }

    removeNotification(index: number) {
      this.notifications.splice(index, 1);
    }
  
    showToast(message: string, type: 'success' | 'warning' | 'danger' | 'primary', alertType: 'A' | 'B',  container: 0 | 1 ) {
      const notification = {
        title: message,
        type,
        alertType,
        container,
        visible: true
      };
      this.notifications.push(notification);
      this.cdr.detectChanges();

      if (alertType === 'A') {
        setTimeout(() => {
          notification.visible = false;
          this.cdr.detectChanges();
        }, 5000);
      }
    }
  // ----------------------------------------------


}
