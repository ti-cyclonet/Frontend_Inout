import { Component, OnInit } from '@angular/core';
import { CommonModule, DatePipe } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { Router } from '@angular/router';
import { environment } from '../../../environments/environment';
import { AuthService } from '../../shared/services/auth/auth.service';

interface LicenseStatus {
  edition: 'onprem' | 'cloud';
  valid: boolean;
  code?: string | null;
  message?: string | null;
  daysLeft?: number | null;
  installationCode?: string | null;
  license?: {
    customerName: string;
    contractCode: string;
    packageName: string;
    businessSector: string;
    validFrom: string;
    validUntil: string;
    trial?: boolean;
  } | null;
}

/**
 * InOut en sitio: estado de la licencia e instalación del archivo .lic que
 * entrega CycloNet. El backend redirige aquí (403 LICENSE_*) cuando no hay
 * licencia válida: bloqueo total salvo para instalar la nueva.
 */
@Component({
  selector: 'app-onprem-license',
  standalone: true,
  imports: [CommonModule, DatePipe],
  template: `
  <div class="lic-wrap">
    <div class="lic-card">
      <h1>Licencia de InOut</h1>

      <p class="lic-loading" *ngIf="loading">Consultando la licencia…</p>

      <ng-container *ngIf="!loading && status">
        <div class="lic-state" [class.ok]="status.valid" [class.bad]="!status.valid">
          <strong>{{ status.valid ? (status.license?.trial ? 'Licencia de prueba vigente' : 'Licencia vigente') : 'Sin licencia válida' }}</strong>
          <span *ngIf="status.valid && status.daysLeft != null">· {{ status.daysLeft }} día(s) restantes</span>
          <p *ngIf="!status.valid">{{ status.message }}</p>
        </div>

        <dl *ngIf="status.license as l">
          <dt>Cliente</dt><dd>{{ l.customerName }}</dd>
          <dt>Contrato</dt><dd>{{ l.contractCode }}</dd>
          <dt>Plan</dt><dd>{{ l.packageName }}</dd>
          <dt>Vigencia</dt><dd>{{ l.validFrom | date:'dd/MM/yyyy' }} – {{ l.validUntil | date:'dd/MM/yyyy' }}</dd>
        </dl>

        <div class="lic-code" *ngIf="status.installationCode">
          <span>Código de esta instalación</span>
          <div>
            <code>{{ status.installationCode }}</code>
            <button type="button" class="lic-copy" (click)="copiar(status.installationCode)">{{ copiado ? 'Copiado' : 'Copiar' }}</button>
          </div>
          <small>CycloNet lo pide para emitir la licencia de este servidor (también la de prueba de 30 días).</small>
        </div>
      </ng-container>

      <p class="lic-error" *ngIf="error">{{ error }}</p>

      <div class="lic-upload">
        <p>Para renovar o cambiar de plan, CycloNet te entrega un archivo <b>.lic</b>. Solo el administrador puede instalarlo.</p>
        <label class="lic-btn">
          {{ saving ? 'Instalando…' : 'Instalar archivo de licencia' }}
          <input type="file" accept=".lic,text/plain" (change)="onFile($event)" [disabled]="saving" hidden>
        </label>
      </div>

      <div class="lic-actions">
        <button type="button" class="lic-link" *ngIf="status?.valid" (click)="continuar()">Ir a InOut</button>
        <button type="button" class="lic-link" (click)="salir()">Cerrar sesión</button>
      </div>
    </div>
  </div>`,
  styles: [`
    .lic-wrap{min-height:100vh;display:flex;align-items:center;justify-content:center;background:#f5f7fa;padding:1rem}
    .lic-card{background:#fff;border-radius:14px;box-shadow:0 10px 40px rgba(0,0,0,.08);padding:2rem;max-width:520px;width:100%}
    h1{font-size:1.4rem;margin:0 0 1rem;color:#1a237e}
    .lic-state{border-radius:10px;padding:.8rem 1rem;margin-bottom:1rem}
    .lic-state.ok{background:#e8f5e9;color:#1b5e20}
    .lic-state.bad{background:#fdecea;color:#8a1c1c}
    .lic-state p{margin:.4rem 0 0}
    dl{display:grid;grid-template-columns:auto 1fr;gap:.3rem 1rem;margin:0 0 1rem}
    dt{color:#666}dd{margin:0}
    .lic-code{border:1px dashed #c5cae9;border-radius:10px;padding:.7rem 1rem;margin-bottom:1rem}
    .lic-code span{display:block;color:#666;font-size:.85rem}
    .lic-code div{display:flex;align-items:center;gap:.6rem;margin:.2rem 0}
    .lic-code code{font-size:1.15rem;letter-spacing:.06em;color:#1a237e;font-weight:700}
    .lic-code small{color:#777}
    .lic-copy{border:1px solid #1a237e;background:#fff;color:#1a237e;border-radius:14px;padding:.1rem .7rem;cursor:pointer;font-size:.8rem}
    .lic-upload p{color:#555;font-size:.92rem}
    .lic-btn{display:inline-block;background:#ff7000;color:#fff;border-radius:24px;padding:.6rem 1.4rem;font-weight:600;cursor:pointer}
    .lic-error{color:#b00020}
    .lic-actions{display:flex;gap:1rem;margin-top:1.2rem}
    .lic-link{background:none;border:none;color:#1a237e;text-decoration:underline;cursor:pointer;padding:0}
  `],
})
export class OnpremLicenseComponent implements OnInit {
  status: LicenseStatus | null = null;
  loading = true;
  saving = false;
  error = '';
  private readonly url = `${environment.apiUrl}/onprem-license`;

  constructor(private http: HttpClient, private router: Router, private auth: AuthService) {}

  ngOnInit() {
    this.load();
  }

  load() {
    this.loading = true;
    this.http.get<LicenseStatus>(`${this.url}/status`).subscribe({
      next: (s) => { this.status = s; this.loading = false; },
      error: (e) => { this.error = e?.error?.message || 'No se pudo consultar la licencia.'; this.loading = false; },
    });
  }

  onFile(ev: Event) {
    const input = ev.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    this.error = '';
    this.saving = true;
    file.text().then((license) => {
      this.http.post<LicenseStatus>(this.url, { license }).subscribe({
        next: (s) => { this.status = s; this.saving = false; },
        error: (e) => {
          this.saving = false;
          const msg = e?.error?.message;
          this.error = e?.status === 403 ? 'Solo el administrador puede instalar la licencia.' : (Array.isArray(msg) ? msg.join(' ') : msg) || 'No se pudo instalar la licencia.';
        },
      });
    });
  }

  copiado = false;

  copiar(code: string) {
    navigator.clipboard?.writeText(code).then(() => {
      this.copiado = true;
      setTimeout(() => (this.copiado = false), 2000);
    });
  }

  continuar() {
    this.router.navigate(['/module-selector']);
  }

  salir() {
    this.auth.logout();
  }
}
