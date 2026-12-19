import { Component, Input, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpClient } from '@angular/common/http';
import Swal from 'sweetalert2';
import { environment } from '../../../environments/environment';

interface LinkView {
  id: string;
  role: 'STORE' | 'WORKSHOP';
  status: 'PENDING' | 'ACTIVE';
  inviteCode: string | null;
  partnerName: string | null;
  createdAt: string;
  acceptedAt: string | null;
}
interface WorkshopProduct { id: string; name: string; price: number; madeToOrder: boolean; leadMinutes: number | null }
interface StoreMapping { productId: string; name: string; price: number; madeToOrder: boolean; workshopProductId: string | null }

/**
 * Negocio enlazado (Configuración; internamente «tienda» y «taller»): la TIENDA invita a su taller con un código
 * y elige qué producto del taller fabrica cada prenda; el TALLER acepta el
 * código. Con el enlace activo, al pasar la tienda un pedido a "En
 * producción" InOut se lo pide al taller y se sincronizan (backend:
 * orders/supplier-links).
 */
@Component({
  selector: 'app-supplier-link-settings',
  standalone: true,
  imports: [CommonModule, FormsModule],
  template: `
    <div class="sl">
      <p class="sl-help">
        Si vendes productos que prepara otro negocio de InOut (un taller que te confecciona, una cocina que te hace un plato…), enlázalos:
        cuando pases un pedido a <strong>En producción</strong>, InOut se lo pide a ese negocio con los detalles del pedido; ves su avance y,
        cuando te lo entrega, el stock entra solo y tu pedido pasa a <strong>Listo</strong>.
      </p>
      <p class="sl-muted" *ngIf="loading">Cargando…</p>

      <ng-container *ngIf="!loading">
        <!-- Tienda: negocios que me preparan -->
        <h4 class="sl-title">Quién me prepara productos <small>(si vendes lo que otro negocio hace)</small></h4>
        <div class="sl-card" *ngFor="let l of storeLinks">
          <ng-container *ngIf="l.status === 'PENDING'">
            <p class="sl-row"><strong>Invitación pendiente</strong> · compártele este código a ese negocio:</p>
            <div class="sl-code">
              <span>{{ l.inviteCode }}</span>
              <button type="button" class="sl-btn" (click)="copy(l.inviteCode!)">{{ copied === l.inviteCode ? '✓ Copiado' : 'Copiar' }}</button>
            </div>
            <p class="sl-muted">Ese negocio lo escribe en <em>Configuración → Negocio enlazado → Aceptar invitación</em>.</p>
            <button type="button" class="sl-link sl-danger" *ngIf="isAdmin" (click)="revoke(l)">Anular invitación</button>
          </ng-container>

          <ng-container *ngIf="l.status === 'ACTIVE'">
            <p class="sl-row">🔗 Enlazado con <strong>{{ l.partnerName || 'el negocio enlazado' }}</strong></p>
            <button type="button" class="sl-btn" (click)="toggleProducts(l)">{{ openLinkId === l.id ? 'Ocultar productos' : 'Elegir qué productos te prepara' }}</button>
            <button type="button" class="sl-link sl-danger" *ngIf="isAdmin" (click)="revoke(l)">Cancelar enlace</button>

            <div class="sl-map" *ngIf="openLinkId === l.id">
              <p class="sl-muted" *ngIf="!mappings.length">Aún no tienes productos. Créalos en Productos y vuelve aquí.</p>
              <table *ngIf="mappings.length">
                <thead><tr><th>Mi producto</th><th>Lo prepara el negocio enlazado como…</th></tr></thead>
                <tbody>
                  <tr *ngFor="let m of mappings">
                    <td>{{ m.name }}</td>
                    <td>
                      <select [ngModel]="m.workshopProductId || ''" (ngModelChange)="setMapping(l, m, $event)" [disabled]="!isAdmin || savingId === m.productId">
                        <option value="">— Lo hago yo (no se le pide a nadie) —</option>
                        <option *ngFor="let w of catalog" [value]="w.id">{{ w.name }} · {{ money(w.price) }}{{ w.madeToOrder ? ' · bajo pedido' : '' }}</option>
                      </select>
                    </td>
                  </tr>
                </tbody>
              </table>
              <p class="sl-muted">Al enlazar un producto queda <strong>bajo pedido</strong>. Su costo será el precio del negocio enlazado.</p>
            </div>
          </ng-container>
        </div>
        <button type="button" class="sl-primary" *ngIf="isAdmin && !hasPendingInvite" (click)="invite()" [disabled]="busy">+ Invitar a un negocio</button>

        <!-- Taller: negocios que me piden -->
        <h4 class="sl-title">Negocios que me piden <small>(si tú preparas productos para otro negocio)</small></h4>
        <div class="sl-card" *ngFor="let l of workshopLinks">
          <p class="sl-row">🏪 Preparas productos para <strong>{{ l.partnerName || 'otro negocio' }}</strong>. Sus pedidos llegan a tu tablero como confirmados.</p>
          <button type="button" class="sl-link sl-danger" *ngIf="isAdmin" (click)="revoke(l)">Cancelar enlace</button>
        </div>
        <div class="sl-accept" *ngIf="isAdmin">
          <label for="sl-code">Aceptar invitación de otro negocio</label>
          <div class="sl-code-input">
            <input id="sl-code" type="text" maxlength="12" placeholder="TLR-XXXXXX" [(ngModel)]="code" (keyup.enter)="accept()">
            <button type="button" class="sl-primary" (click)="accept()" [disabled]="busy || !code.trim()">Aceptar</button>
          </div>
        </div>
        <p class="sl-muted" *ngIf="!isAdmin">Solo un administrador puede enlazar negocios.</p>
      </ng-container>
    </div>
  `,
  styles: [`
    .sl { display: flex; flex-direction: column; gap: 0.5rem; font-size: 0.9rem; }
    .sl-help { margin: 0; color: #4b5563; }
    .sl-title { margin: 0.9rem 0 0.2rem; font-size: 0.95rem; font-weight: 700; }
    .sl-title small { font-weight: 400; color: #6b7280; font-size: 0.8rem; }
    .sl-card { border: 1px solid #e5e7eb; border-radius: 10px; padding: 0.75rem 0.9rem; display: flex; flex-direction: column; gap: 0.45rem; align-items: flex-start; }
    .sl-row { margin: 0; }
    .sl-code { display: flex; align-items: center; gap: 0.6rem; }
    .sl-code span { font: 700 1.3rem ui-monospace, Consolas, monospace; letter-spacing: 0.12em; padding: 0.3rem 0.7rem; border-radius: 8px; background: #f3f4f6; }
    .sl-muted { margin: 0; color: #6b7280; font-size: 0.8rem; }
    .sl-btn { border: 1px solid #d1d5db; background: #fff; border-radius: 8px; padding: 0.35rem 0.8rem; font-size: 0.82rem; font-weight: 600; cursor: pointer; }
    .sl-primary { align-self: flex-start; border: 0; border-radius: 8px; padding: 0.5rem 1rem; background: #0d6efd; color: #fff; font-weight: 600; cursor: pointer; }
    .sl-primary:disabled { opacity: 0.6; cursor: default; }
    .sl-link { border: 0; background: none; padding: 0; font-size: 0.8rem; font-weight: 600; cursor: pointer; }
    .sl-danger { color: #b91c1c; }
    .sl-map { width: 100%; display: flex; flex-direction: column; gap: 0.4rem; }
    .sl-map table { width: 100%; border-collapse: collapse; font-size: 0.85rem; }
    .sl-map th { text-align: left; font-weight: 600; color: #4b5563; padding: 0.35rem 0.4rem; border-bottom: 1px solid #e5e7eb; }
    .sl-map td { padding: 0.35rem 0.4rem; border-bottom: 1px solid #f3f4f6; vertical-align: middle; }
    .sl-map select { width: 100%; border: 1px solid #d1d5db; border-radius: 8px; padding: 0.3rem 0.4rem; font-size: 0.84rem; }
    .sl-accept { display: flex; flex-direction: column; gap: 0.3rem; margin-top: 0.3rem; }
    .sl-accept label { font-weight: 600; font-size: 0.85rem; }
    .sl-code-input { display: flex; gap: 0.4rem; }
    .sl-code-input input { width: 12rem; border: 1px solid #d1d5db; border-radius: 8px; padding: 0.4rem 0.6rem; font: 600 0.95rem ui-monospace, Consolas, monospace; text-transform: uppercase; letter-spacing: 0.06em; }
  `],
})
export class SupplierLinkSettingsComponent implements OnInit {
  @Input() isAdmin = false;

  loading = true;
  busy = false;
  links: LinkView[] = [];
  code = '';
  copied = '';
  openLinkId = '';
  catalog: WorkshopProduct[] = [];
  mappings: StoreMapping[] = [];
  savingId = '';

  private base = `${environment.apiUrl}/supplier-links`;

  constructor(private http: HttpClient) {}

  ngOnInit(): void {
    this.load();
  }

  get storeLinks(): LinkView[] { return this.links.filter((l) => l.role === 'STORE'); }
  get workshopLinks(): LinkView[] { return this.links.filter((l) => l.role === 'WORKSHOP'); }
  get hasPendingInvite(): boolean { return this.storeLinks.some((l) => l.status === 'PENDING'); }

  load(): void {
    this.loading = true;
    this.http.get<LinkView[]>(this.base).subscribe({
      next: (r) => { this.links = r || []; this.loading = false; },
      error: () => { this.links = []; this.loading = false; },
    });
  }

  invite(): void {
    this.busy = true;
    this.http.post<LinkView>(`${this.base}/invite`, {}).subscribe({
      next: () => { this.busy = false; this.load(); },
      error: (e) => { this.busy = false; this.fail(e, 'No se pudo crear la invitación.'); },
    });
  }

  accept(): void {
    const code = this.code.trim();
    if (!code) return;
    this.busy = true;
    this.http.post<LinkView>(`${this.base}/accept`, { code }).subscribe({
      next: (l) => {
        this.busy = false;
        this.code = '';
        Swal.fire({ icon: 'success', title: 'Enlace activo', text: `Ahora preparas productos para ${l.partnerName || 'ese negocio'}. Sus pedidos llegarán a tu tablero.`, timer: 2600, showConfirmButton: false });
        this.load();
      },
      error: (e) => { this.busy = false; this.fail(e, 'No se pudo aceptar la invitación.'); },
    });
  }

  async revoke(l: LinkView): Promise<void> {
    const pending = l.status === 'PENDING';
    const ok = await Swal.fire({
      title: pending ? '¿Anular la invitación?' : '¿Cancelar el enlace?',
      text: pending ? 'El código dejará de funcionar.' : 'Los pedidos nuevos ya no se le enviarán a ese negocio. Los que están en curso siguen como están.',
      icon: 'warning', showCancelButton: true, confirmButtonText: pending ? 'Anular' : 'Cancelar enlace', cancelButtonText: 'Volver', confirmButtonColor: '#b91c1c',
    });
    if (!ok.isConfirmed) return;
    this.http.delete(`${this.base}/${l.id}`).subscribe({
      next: () => { if (this.openLinkId === l.id) this.openLinkId = ''; this.load(); },
      error: (e) => this.fail(e, 'No se pudo cancelar.'),
    });
  }

  toggleProducts(l: LinkView): void {
    if (this.openLinkId === l.id) { this.openLinkId = ''; return; }
    this.openLinkId = l.id;
    this.catalog = [];
    this.mappings = [];
    this.http.get<WorkshopProduct[]>(`${this.base}/${l.id}/catalog`).subscribe({ next: (c) => (this.catalog = c || []), error: (e) => this.fail(e, 'No se pudo cargar el catálogo del negocio enlazado.') });
    this.http.get<StoreMapping[]>(`${this.base}/${l.id}/products`).subscribe({ next: (m) => (this.mappings = m || []), error: (e) => this.fail(e, 'No se pudieron cargar tus productos.') });
  }

  setMapping(l: LinkView, m: StoreMapping, workshopProductId: string): void {
    this.savingId = m.productId;
    this.http.put<{ workshopProductId: string | null }>(`${this.base}/${l.id}/products/${m.productId}`, { workshopProductId: workshopProductId || null }).subscribe({
      next: (r) => { m.workshopProductId = r.workshopProductId; this.savingId = ''; },
      error: (e) => { this.savingId = ''; this.fail(e, 'No se pudo enlazar el producto.'); },
    });
  }

  copy(code: string): void {
    navigator.clipboard?.writeText(code).then(() => { this.copied = code; setTimeout(() => (this.copied = ''), 2000); }).catch(() => undefined);
  }

  money(v: number): string {
    return '$' + Math.round(Number(v) || 0).toLocaleString('es-CO');
  }

  private fail(err: any, fallback: string): void {
    const m = err?.error?.message;
    Swal.fire('Negocio enlazado', (Array.isArray(m) ? m[0] : m) || fallback, 'error');
  }
}
