import { Component, Input, OnChanges } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpClient } from '@angular/common/http';
import { environment } from '../../../../environments/environment';
import { NotificationService } from '../../../shared/services/notification.service';
import { LotMovement, LotsService, MaterialLot } from '../../../shared/services/lots.service';
import { unitLabel } from '../../../shared/utils/unit-conversion.util';

interface Lot extends MaterialLot {
  /** YYYY-MM-DD guardado y el que se está editando. */
  savedExp: string;
  exp: string;
  savedCode: string;
  codeValue: string;
  saving: boolean;
  open: boolean;
  movements: LotMovement[] | null;
}

/** Cuántas compras recientes se muestran: el vencimiento importa en los lotes vigentes. */
const MAX_LOTS = 8;

/**
 * Lotes (compras) del material: número, vencimiento (editables), lo que
 * queda y a quién se vendió. Al vender, InOut toma primero el lote que vence
 * primero (FEFO).
 */
@Component({
  selector: 'app-material-lots',
  standalone: true,
  imports: [CommonModule, FormsModule],
  template: `
    <div class="ml-box">
      <div class="ml-head">
        <b>Lotes y vencimientos</b>
        <small *ngIf="lotsOn">Cada compra es un lote. Al vender sale primero el que vence primero; los vencidos no se pueden vender.</small>
        <small *ngIf="!lotsOn">El vencimiento va en cada compra; aquí lo corriges.</small>
      </div>
      <p class="ml-muted" *ngIf="loading">Cargando lotes…</p>
      <p class="ml-muted" *ngIf="!loading && !lots.length">Este material aún no tiene compras registradas. El lote y su vencimiento se indican al registrar la compra.</p>
      <div class="ml-lot" *ngFor="let l of lots" [class.ml-expired]="l.expired" [class.ml-empty]="lotsOn && !l.remaining">
        <div class="ml-row">
          <div class="ml-info">
            <span>
              <b>{{ lotsOn ? (l.code || 'Sin N° de lote') : 'Compra ' + (l.document || '') }}</b>
              <span class="ml-badge ml-badge-red" *ngIf="l.expired && l.remaining">Vencido</span>
              <span class="ml-badge" *ngIf="lotsOn && !l.remaining">Agotado</span>
            </span>
            <small>Compra del {{ l.date | date:'dd/MM/yyyy' }} · {{ l.supplier || 'Sin proveedor' }}<ng-container *ngIf="l.document"> · {{ l.document }}</ng-container></small>
            <small>Entraron {{ qty(l.quantity) }} {{ unitText }}<ng-container *ngIf="lotsOn"> · <b>quedan {{ qty(l.remaining) }}</b></ng-container><ng-container *ngIf="lotsOn && l.sold"> · vendidas {{ qty(l.sold) }} en {{ l.documents }} venta(s)</ng-container><ng-container *ngIf="lotsOn && l.writtenOff"> · dadas de baja {{ qty(l.writtenOff) }} en {{ l.writeOffDocuments }} salida(s)</ng-container></small>
          </div>
          <label class="ml-field" *ngIf="lotsOn">N° de lote
            <input class="form-control" [(ngModel)]="l.codeValue" [ngModelOptions]="{ standalone: true }" maxlength="60" placeholder="Opcional"
                   [attr.aria-label]="'Número del lote del ' + (l.date | date:'dd/MM/yyyy')">
          </label>
          <label class="ml-field">Vence
            <input type="date" class="form-control" [(ngModel)]="l.exp" [ngModelOptions]="{ standalone: true }"
                   [attr.aria-label]="'Vencimiento del lote del ' + (l.date | date:'dd/MM/yyyy')">
          </label>
          <button type="button" class="btn btn-sm btn-primary ml-save" *ngIf="l.exp !== l.savedExp || l.codeValue.trim() !== l.savedCode" [disabled]="l.saving" (click)="save(l)">
            {{ l.saving ? 'Guardando…' : 'Guardar' }}
          </button>
          <button type="button" class="btn btn-sm btn-outline-primary ml-who" *ngIf="lotsOn && (l.sold || l.writtenOff)" (click)="toggle(l)">
            {{ l.open ? 'Ocultar' : l.sold ? '¿A quién se vendió?' : 'Ver salidas' }}
          </button>
        </div>
        <div class="ml-moves" *ngIf="l.open">
          <p class="ml-muted" *ngIf="!l.movements">Cargando…</p>
          <table *ngIf="l.movements?.length">
            <thead><tr><th>Fecha</th><th>Documento</th><th>Cliente o motivo</th><th class="r">Cantidad</th></tr></thead>
            <tbody>
              <tr *ngFor="let m of l.movements" [class.ml-rev]="m.reversed">
                <td>{{ m.date | date:'dd/MM/yyyy' }}</td>
                <td>{{ docLabel(m) }} {{ m.code }}<span *ngIf="m.reversed"> · anulada</span></td>
                <td>{{ who(m) }}</td>
                <td class="r">{{ qty(m.quantity) }}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
      <small class="ml-muted" *ngIf="lotsOn && untracked > 0">Además hay {{ qty(untracked) }} {{ unitText }} sin lote (saldos iniciales, ajustes o producción).</small>
      <small class="ml-muted" *ngIf="more > 0">Se muestran las {{ lots.length }} compras más recientes ({{ more }} anteriores en «Registro de Compras»).</small>
    </div>
  `,
  styles: [`
    .ml-box { border: 1px solid #e5e7eb; border-radius: 10px; padding: 12px 14px; background: #fafafa; }
    .ml-head { display: grid; gap: 2px; margin-bottom: 8px; }
    .ml-head small, .ml-muted { color: #6b7280; font-size: .8rem; }
    .ml-muted { margin: 4px 0 0; display: block; }
    .ml-lot { border-top: 1px solid #eee; padding: 8px 0; }
    .ml-row { display: flex; align-items: flex-end; gap: 10px; flex-wrap: wrap; }
    .ml-info { flex: 1 1 220px; display: grid; font-size: .85rem; gap: 1px; }
    .ml-info small { color: #6b7280; }
    .ml-field { display: grid; font-size: .72rem; color: #6b7280; gap: 2px; }
    .ml-field input { width: 150px; font-size: .85rem; padding: 4px 8px; }
    .ml-save, .ml-who { flex: 0 0 auto; }
    .ml-badge { display: inline-block; margin-left: 6px; font-size: .68rem; font-weight: 700; border-radius: 999px; padding: 1px 8px; background: #e5e7eb; color: #4b5563; }
    .ml-badge-red { background: #fee2e2; color: #b91c1c; }
    .ml-empty .ml-info { opacity: .7; }
    .ml-moves { margin-top: 6px; overflow-x: auto; }
    .ml-moves table { width: 100%; font-size: .78rem; border-collapse: collapse; }
    .ml-moves th, .ml-moves td { padding: 3px 6px; border-bottom: 1px solid #eee; text-align: left; }
    .ml-moves .r { text-align: right; }
    .ml-rev td { color: #9ca3af; text-decoration: line-through; }
  `],
})
export class MaterialLotsComponent implements OnChanges {
  @Input() materialId?: string | number;
  @Input() unit = '';
  /** Lotes y vencimientos activa: N° de lote, saldo y a quién se vendió. Si no, solo el vencimiento. */
  @Input() lotsOn = true;
  lots: Lot[] = [];
  untracked = 0;
  more = 0;
  loading = false;

  constructor(private http: HttpClient, private lotsApi: LotsService, private notification: NotificationService) {}

  ngOnChanges(): void {
    this.load();
  }

  load(): void {
    this.lots = [];
    this.more = 0;
    this.untracked = 0;
    if (!this.materialId) return;
    this.loading = true;
    this.lotsApi.list(String(this.materialId)).subscribe({
      next: (data) => {
        const all = data?.lots || [];
        this.more = Math.max(0, all.length - MAX_LOTS);
        this.untracked = data?.untracked || 0;
        this.lots = all.slice(0, MAX_LOTS).map((l) => ({
          ...l,
          savedExp: l.expiration || '', exp: l.expiration || '',
          savedCode: l.code || '', codeValue: l.code || '',
          saving: false, open: false, movements: null,
        }));
        this.loading = false;
      },
      error: () => { this.loading = false; },
    });
  }

  /** 'units' -> 'unidades', 'kg' -> 'kilogramos'. */
  get unitText(): string {
    return unitLabel(this.unit).replace(/\s*\(.*\)$/, '').toLowerCase();
  }

  qty(n: number): string {
    return new Intl.NumberFormat('es-CO', { maximumFractionDigits: 2 }).format(n || 0);
  }

  /** Venta, pedido o salida de inventario (baja por vencimiento, merma…). */
  docLabel(m: LotMovement): string {
    return m.sourceType === 'ORDER' ? 'Pedido' : m.sourceType === 'ADJUST' ? 'Salida' : 'Venta';
  }

  /** El cliente de la venta; en una salida, su motivo (sin repetir el consecutivo). */
  who(m: LotMovement): string {
    if (m.sourceType === 'ADJUST') return (m.customerName || 'Salida de inventario').replace(/\s*\([^)]*\)\s*$/, '');
    return m.customerName || 'Cliente mostrador';
  }

  toggle(l: Lot): void {
    l.open = !l.open;
    if (l.open && !l.movements) {
      this.lotsApi.movements(l.id).subscribe({ next: (m) => (l.movements = m), error: () => (l.movements = []) });
    }
  }

  async save(l: Lot): Promise<void> {
    l.saving = true;
    const code = l.codeValue.trim();
    try {
      if (l.exp !== l.savedExp) {
        await this.http.patch(`${environment.apiUrl}/purchases/${l.id}/expiration`, { expirationDate: l.exp || null }).toPromise();
        l.savedExp = l.exp;
      }
      if (code !== l.savedCode) {
        await this.lotsApi.updateCode(l.id, code || null).toPromise();
        l.savedCode = code;
        l.code = code || null;
      }
      this.notification.success('Lote actualizado', l.exp ? undefined : 'El lote quedó sin fecha de vencimiento.');
    } catch (err: any) {
      this.notification.error('No se pudo actualizar', err?.error?.message || 'Intenta de nuevo.');
    } finally {
      l.saving = false;
    }
  }
}
