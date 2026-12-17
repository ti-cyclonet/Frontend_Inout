import { Component, Inject, OnInit, PLATFORM_ID } from '@angular/core';
import { NavigationEnd, Router, RouterModule, RouterOutlet } from '@angular/router';
import { HttpClient } from '@angular/common/http';
import { filter, take } from 'rxjs/operators';
import Swal from 'sweetalert2';
import { environment } from '../environments/environment';
import { HeaderComponent } from "./shared/components/header/header.component";
import { HEADER_BACKGROUND_COLOR, HEADER_ICON_COLOR, NAME_APP_LONG, PRIMARY_ACTIVE_TEXT_COLOR, PRIMARY_BACKGROUND_COLOR, PRIMARY_TEXT_COLOR, SIDEBAR_BACKGROUND_COLOR } from './config/config';
import { FooterComponent } from "./shared/components/footer/footer.component";
import { SidebarComponent } from "./shared/components/sidebar/sidebar.component";
import LayoutComponent from "./shared/components/layout/layout.component";
import { LoginComponent } from './shared/components/login/login.component';
import { isPlatformBrowser } from '@angular/common';
import { OptionMenu } from './shared/model/option_menu';
import { IdleTimeoutService } from './shared/services/idle-timeout.service';

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [RouterOutlet, HeaderComponent, FooterComponent, SidebarComponent, LayoutComponent, LoginComponent, RouterModule],
  templateUrl: './app.component.html',
  styleUrl: './app.component.css'
})
export class AppComponent implements OnInit{
  
  title = NAME_APP_LONG;
  
  constructor(@Inject(PLATFORM_ID) private platformId: object, private idleTimeoutService: IdleTimeoutService, private router: Router, private http: HttpClient) {this.idleTimeoutService.startWatching();}

  ngOnInit() {
    if (isPlatformBrowser(this.platformId)) {
      this.setPrimaryColors();
      this.warnLicenseExpiry();
    }
  }

  /**
   * InOut en sitio: al entrar a la app (selector de módulos) lleva a la
   * pantalla de licencia si no hay una válida, y una vez por sesión avisa si
   * vence en 15 días o menos.
   */
  private warnLicenseExpiry() {
    if (!(environment as { onPremise?: boolean }).onPremise) return;
    this.router.events.pipe(
      filter((e): e is NavigationEnd => e instanceof NavigationEnd && e.urlAfterRedirects.startsWith('/module-selector')),
      take(1),
    ).subscribe(() => {
      this.http.get<{ valid: boolean; daysLeft?: number | null }>(`${environment.apiUrl}/onprem-license/status`).subscribe({
        next: (s) => {
          // Sin licencia válida: directo a la pantalla de licencia (bloqueo total)
          if (s && !s.valid) { this.router.navigate(['/licencia']); return; }
          if (!s?.valid || s.daysLeft == null || s.daysLeft > 15 || sessionStorage.getItem('inoutLicenseWarned')) return;
          sessionStorage.setItem('inoutLicenseWarned', '1');
          Swal.fire({
            icon: 'warning',
            title: 'La licencia de InOut vence pronto',
            text: `Quedan ${s.daysLeft} día(s). Al vencer, InOut se bloquea hasta instalar la licencia renovada que entrega CycloNet.`,
            showCancelButton: true,
            confirmButtonText: 'Ver licencia',
            cancelButtonText: 'Entendido',
          }).then((r) => { if (r.isConfirmed) this.router.navigate(['/licencia']); });
        },
        error: () => undefined,
      });
    });
  }

  setPrimaryColors() {
    document.documentElement.style.setProperty('--primary-text-color', PRIMARY_TEXT_COLOR);
    document.documentElement.style.setProperty('--primary-background-color', PRIMARY_BACKGROUND_COLOR);
    document.documentElement.style.setProperty('--primary-active-text-color', PRIMARY_ACTIVE_TEXT_COLOR);
    document.documentElement.style.setProperty('--sidebar-background-color', SIDEBAR_BACKGROUND_COLOR);
    document.documentElement.style.setProperty('--header-background-color', HEADER_BACKGROUND_COLOR);
    document.documentElement.style.setProperty('--header-icon-color', HEADER_ICON_COLOR);
  }
}
