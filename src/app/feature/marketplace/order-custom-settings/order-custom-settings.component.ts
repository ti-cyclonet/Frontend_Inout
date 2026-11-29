import { Component, EventEmitter, Input, OnChanges, Output } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpClient } from '@angular/common/http';
import Swal from 'sweetalert2';
import { environment } from '../../../../environments/environment';
import { ORDER_CUSTOM_LIMITS, OrderCustomSettings, orderCustomFrom } from '../../../shared/utils/order-custom';

/**
 * Condiciones de compra por prenda (modo administrador de la tienda): si la
 * tienda pide talla, medidas, tela, color e indicaciones al agregar una
 * prenda, y con qué listas. Las listas se escriben separadas por comas.
 */
@Component({
  selector: 'app-order-custom-settings',
  standalone: true,
  imports: [CommonModule, FormsModule],
  template: `
    <div class="oc-block">
      <button type="button" class="oc-header" (click)="open = !open" [attr.aria-expanded]="open">
        <span><i class="bi bi-rulers me-1"></i> Condiciones de compra (talla, medidas, tela…)</span>
        <small>{{ summary }} {{ open ? '▲' : '▼' }}</small>
      </button>

      <div class="oc-body" *ngIf="open && draft">
        <p class="oc-help">Al agregar una prenda, tu cliente indica cómo la quiere: talla, medidas en cm, tela, color e indicaciones. Lo ves en el pedido, en la venta y en el comprobante.</p>

        <label class="oc-check">
          <input type="checkbox" [(ngModel)]="draft.enabled">
          <span><strong>Pedir condiciones de compra al agregar una prenda</strong>
            <small>Aplica a los productos y materiales de tu tienda (no a combos ni bonos).</small></span>
        </label>

        <ng-container *ngIf="draft.enabled">
          <label class="oc-label" for="oc-sizes">Tallas <small>(separadas por comas; vacío = no se pide talla)</small></label>
          <input id="oc-sizes" class="oc-input" type="text" [(ngModel)]="text.sizes" placeholder="XS, S, M, L, XL, XXL">
          <label class="oc-check oc-check--inline" *ngIf="text.sizes.trim()">
            <input type="checkbox" [(ngModel)]="draft.sizeRequired"> <span>La talla es obligatoria</span>
          </label>

          <label class="oc-label" for="oc-measures">Medidas en cm <small>(vacío = no se piden)</small></label>
          <input id="oc-measures" class="oc-input" type="text" [(ngModel)]="text.measurements" placeholder="Busto, Cintura, Cadera, Largo">

          <label class="oc-label" for="oc-fabrics">Telas sugeridas</label>
          <input id="oc-fabrics" class="oc-input" type="text" [(ngModel)]="text.fabrics" placeholder="Algodón, Lino, Lycra, Chifón, Seda">

          <label class="oc-label" for="oc-colors">Colores sugeridos</label>
          <input id="oc-colors" class="oc-input" type="text" [(ngModel)]="text.colors" placeholder="Negro, Blanco, Azul noche, Beige, Vino">

          <label class="oc-check">
            <input type="checkbox" [(ngModel)]="draft.allowOther">
            <span><strong>Permitir "Otra" tela u "Otro" color</strong><small>El cliente escribe la que quiere si no está en tu lista.</small></span>
          </label>
          <label class="oc-check">
            <input type="checkbox" [(ngModel)]="draft.allowNotes">
            <span><strong>Campo de indicaciones</strong><small>Texto libre: "manga 3/4", "sin bolsillos"… (hasta {{ limits.notes }} caracteres).</small></span>
          </label>
        </ng-container>

        <button type="button" class="oc-save" [disabled]="saving" (click)="save()">{{ saving ? 'Guardando…' : 'Guardar condiciones' }}</button>
      </div>
    </div>
  `,
  styles: [`
    .oc-block { border: 1px solid #e5e7eb; border-radius: 10px; margin-bottom: 0.75rem; overflow: hidden; }
    .oc-header { width: 100%; display: flex; justify-content: space-between; align-items: center; gap: 0.5rem; background: #f8f9fa; border: none; padding: 0.65rem 0.9rem; font-weight: 600; font-size: 0.9rem; cursor: pointer; text-align: left; }
    .oc-header small { font-weight: 400; color: #6b7280; }
    .oc-body { padding: 0.75rem 0.9rem; display: flex; flex-direction: column; gap: 0.3rem; font-size: 0.85rem; }
    .oc-help { margin: 0 0 0.3rem; color: #4b5563; font-size: 0.82rem; }
    .oc-check { display: flex; gap: 0.6rem; align-items: flex-start; margin: 0.4rem 0; cursor: pointer; }
    .oc-check input { margin-top: 0.25rem; }
    .oc-check span { display: flex; flex-direction: column; }
    .oc-check small { color: #6b7280; font-size: 0.78rem; }
    .oc-check--inline { margin-top: 0.1rem; }
    .oc-check--inline span { flex-direction: row; }
    .oc-label { margin-top: 0.5rem; font-weight: 600; font-size: 0.85rem; }
    .oc-label small { font-weight: 400; color: #6b7280; font-size: 0.78rem; }
    .oc-input { border: 1px solid #d1d5db; border-radius: 8px; padding: 0.4rem 0.6rem; font-size: 0.85rem; }
    .oc-input:focus { outline: none; border-color: #0d6efd; box-shadow: 0 0 0 3px rgba(13, 110, 253, 0.12); }
    .oc-save { align-self: flex-start; margin-top: 0.75rem; border: none; border-radius: 8px; padding: 0.5rem 1rem; background: #0d6efd; color: #fff; font-weight: 600; cursor: pointer; }
    .oc-save:disabled { opacity: 0.6; cursor: default; }
  `],
})
export class OrderCustomSettingsComponent implements OnChanges {
  @Input() tenantId = '';
  /** Avisa a la tienda la configuración guardada (para que el selector del cliente la use de una vez). */
  @Output() saved = new EventEmitter<OrderCustomSettings>();

  open = false;
  saving = false;
  draft: OrderCustomSettings | null = null;
  text = { sizes: '', measurements: '', fabrics: '', colors: '' };
  readonly limits = ORDER_CUSTOM_LIMITS;

  private base = `${environment.apiUrl}/marketplace-config`;

  constructor(private http: HttpClient) {}

  ngOnChanges(): void {
    if (!this.tenantId) return;
    this.http.get<any>(`${this.base}/${this.tenantId}/order-custom`).subscribe({
      next: (s) => this.load(orderCustomFrom(s)),
      error: () => this.load(orderCustomFrom(null)),
    });
  }

  get summary(): string {
    if (!this.draft) return 'Cargando…';
    return this.draft.enabled ? 'Activas' : 'Apagadas';
  }

  private load(s: OrderCustomSettings): void {
    this.draft = s;
    this.text = { sizes: s.sizes.join(', '), measurements: s.measurements.join(', '), fabrics: s.fabrics.join(', '), colors: s.colors.join(', ') };
  }

  private list(v: string): string[] {
    return v.split(',').map((x) => x.replace(/\s+/g, ' ').trim()).filter(Boolean).slice(0, this.limits.listItems);
  }

  save(): void {
    if (!this.draft || !this.tenantId) return;
    const body: OrderCustomSettings = {
      ...this.draft,
      sizes: this.list(this.text.sizes),
      measurements: this.list(this.text.measurements),
      fabrics: this.list(this.text.fabrics),
      colors: this.list(this.text.colors),
    };
    this.saving = true;
    this.http.patch<any>(`${this.base}/${this.tenantId}/order-custom`, body).subscribe({
      next: (s) => {
        this.saving = false;
        const saved = orderCustomFrom(s);
        this.load(saved);
        this.saved.emit(saved);
        Swal.fire({ icon: 'success', title: 'Condiciones guardadas', text: saved.enabled ? 'Tus clientes las verán al agregar una prenda.' : 'La tienda ya no pide condiciones de compra.', timer: 2200, showConfirmButton: false });
      },
      error: (err) => {
        this.saving = false;
        const m = err?.error?.message;
        Swal.fire('No se guardó', (Array.isArray(m) ? m[0] : m) || 'Intenta de nuevo.', 'error');
      },
    });
  }
}
