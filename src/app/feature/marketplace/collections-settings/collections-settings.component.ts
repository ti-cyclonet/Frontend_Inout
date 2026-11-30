import { Component, Input, OnChanges } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpClient } from '@angular/common/http';
import Swal from 'sweetalert2';
import { environment } from '../../../../environments/environment';
import { formatCop } from '../../../shared/utils/currency.util';

type Status = 'UPCOMING' | 'ACTIVE' | 'ENDED';

interface CollectionView {
  id: string;
  name: string;
  description: string | null;
  startsAt: string | null;
  endsAt: string | null;
  showBanner: boolean;
  status: Status;
  isNew: boolean;
  productCount: number;
  productIds: string[];
}

interface PickableProduct {
  id: string;
  name: string;
  variant: string | null;
  variantGroupId: string | null;
  collectionId: string | null;
  stock: number;
  visible: boolean;
}

interface ReportRow { productId: string; name: string; variant: string | null; price: number; stock: number; unitsSold: number; revenue: number; soldOut: boolean }
interface Report { totals: { products: number; unitsSold: number; revenue: number; stockLeft: number; soldOut: number }; rows: ReportRow[] }

interface Draft { id: string | null; name: string; description: string; start: string; end: string; showBanner: boolean }

/** Las fechas se escogen por día (hora de Colombia): empieza a las 00:00 y cierra al final del día. */
const startOfDay = (d: string) => (d ? `${d}T00:00:00-05:00` : null);
const endOfDay = (d: string) => (d ? `${d}T23:59:59-05:00` : null);
const dayOf = (iso: string | null): string => {
  if (!iso) return '';
  const p = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Bogota', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(iso));
  return p;
};

/**
 * Colecciones por temporada (modo administrador de la tienda en línea): cada
 * colección agrupa productos que solo se venden entre su inicio y su cierre;
 * antes se anuncian como "Próximamente" y al cerrar se ocultan solos.
 * Backend: Backend_Inout/src/collections.
 */
@Component({
  selector: 'app-collections-settings',
  standalone: true,
  imports: [CommonModule, FormsModule],
  template: `
    <div class="cs-block">
      <button type="button" class="cs-header" (click)="toggle()" [attr.aria-expanded]="open">
        <span><i class="bi bi-collection me-1"></i> Colecciones por temporada</span>
        <small>{{ summary }} {{ open ? '▲' : '▼' }}</small>
      </button>

      <div class="cs-body" *ngIf="open">
        <p class="cs-help">Agrupa las prendas de cada temporada (ej. <em>Otoño 2026</em>). Antes del inicio la tienda la anuncia como <strong>Próximamente</strong>; mientras está vigente sus productos se ven y tienen su propio filtro; al cerrar se ocultan solos de la tienda en línea (siguen en tu inventario y en caja).</p>

        <div class="cs-empty" *ngIf="!loading && !collections.length && !draft">Aún no tienes colecciones.</div>

        <ul class="cs-list" *ngIf="collections.length">
          <li *ngFor="let c of collections" [class.cs-ended]="c.status === 'ENDED'">
            <div class="cs-main">
              <strong>{{ c.name }}</strong>
              <span class="cs-chip" [ngClass]="'cs-chip--' + c.status.toLowerCase()">{{ statusLabel(c) }}</span>
              <small class="d-block text-muted">{{ datesLabel(c) }} · {{ c.productCount }} {{ c.productCount === 1 ? 'producto' : 'productos' }}</small>
            </div>
            <div class="cs-actions">
              <button type="button" (click)="openProducts(c)" [disabled]="!isAdmin">Productos</button>
              <button type="button" (click)="openReport(c)">Reporte</button>
              <button type="button" (click)="edit(c)" [disabled]="!isAdmin">Editar</button>
              <button type="button" class="cs-danger" (click)="remove(c)" [disabled]="!isAdmin" [attr.aria-label]="'Borrar ' + c.name">Borrar</button>
            </div>

            <!-- Productos de la colección -->
            <div class="cs-panel" *ngIf="picking?.id === c.id">
              <div class="cs-panel-head">
                <input type="search" class="cs-input" [(ngModel)]="search" placeholder="Buscar producto…" aria-label="Buscar producto">
                <small>{{ selected.size }} seleccionados</small>
              </div>
              <div class="cs-picks">
                <label class="cs-pick" *ngFor="let p of filteredProducts">
                  <input type="checkbox" [checked]="selected.has(p.id)" (change)="togglePick(p, $any($event.target).checked)">
                  <span>{{ p.name }}<em *ngIf="p.variant && !p.name.includes(p.variant)"> · {{ p.variant }}</em>
                    <small *ngIf="!p.visible"> · no se muestra en la tienda</small>
                    <small class="cs-warn" *ngIf="p.collectionId && p.collectionId !== c.id"> · está en {{ nameOf(p.collectionId) }}</small>
                  </span>
                  <small class="cs-stock">{{ p.stock }} und</small>
                </label>
                <div class="cs-empty" *ngIf="!filteredProducts.length">No hay productos con ese nombre.</div>
              </div>
              <small class="text-muted d-block">Las tallas (presentaciones) de una prenda van juntas. Un producto solo puede estar en una colección: si ya está en otra, pasa a esta.</small>
              <div class="cs-row">
                <button type="button" class="cs-save" [disabled]="saving" (click)="saveProducts(c)">{{ saving ? 'Guardando…' : 'Guardar productos' }}</button>
                <button type="button" class="cs-link" (click)="picking = null">Cancelar</button>
              </div>
            </div>

            <!-- Reporte de la colección -->
            <div class="cs-panel" *ngIf="reportFor === c.id">
              <div class="cs-cards" *ngIf="report">
                <div><small>Unidades vendidas</small><strong>{{ report.totals.unitsSold }}</strong></div>
                <div><small>Vendido</small><strong>{{ money(report.totals.revenue) }}</strong></div>
                <div><small>Quedan en stock</small><strong>{{ report.totals.stockLeft }}</strong></div>
                <div><small>Agotados</small><strong>{{ report.totals.soldOut }}</strong></div>
              </div>
              <div class="table-responsive" *ngIf="report?.rows?.length">
                <table class="table table-sm cs-table">
                  <thead><tr><th>Producto</th><th class="text-end">Vendidas</th><th class="text-end">Vendido</th><th class="text-end">Stock</th></tr></thead>
                  <tbody>
                    <tr *ngFor="let r of report!.rows" [class.cs-soldout]="r.soldOut">
                      <td>{{ r.name }}<em *ngIf="r.variant && !r.name.includes(r.variant)"> · {{ r.variant }}</em> <span class="cs-chip cs-chip--ended" *ngIf="r.soldOut">Agotado</span></td>
                      <td class="text-end">{{ r.unitsSold }}</td>
                      <td class="text-end">{{ money(r.revenue) }}</td>
                      <td class="text-end">{{ r.stock }}</td>
                    </tr>
                  </tbody>
                </table>
              </div>
              <div class="cs-empty" *ngIf="report && !report.rows.length">La colección no tiene productos.</div>
              <small class="text-muted d-block" *ngIf="report">Cuenta las ventas no anuladas de estos productos, en caja y en línea. Te sirve para decidir cuánto pedir en la próxima temporada.</small>
              <button type="button" class="cs-link" (click)="reportFor = null">Cerrar reporte</button>
            </div>
          </li>
        </ul>

        <!-- Crear / editar -->
        <form class="cs-form" *ngIf="draft" (ngSubmit)="save()">
          <strong>{{ draft.id ? 'Editar colección' : 'Nueva colección' }}</strong>
          <label class="cs-label" for="cs-name">Nombre</label>
          <input id="cs-name" name="name" class="cs-input" maxlength="80" [(ngModel)]="draft.name" placeholder="Otoño 2026" (input)="error = ''">
          <label class="cs-label" for="cs-desc">Descripción <small>(opcional; sale en el aviso de la tienda)</small></label>
          <input id="cs-desc" name="description" class="cs-input" maxlength="300" [(ngModel)]="draft.description" placeholder="Tonos tierra y telas frescas">
          <div class="cs-dates">
            <div>
              <label class="cs-label" for="cs-start">Empieza</label>
              <input id="cs-start" name="start" type="date" class="cs-input" [(ngModel)]="draft.start" (input)="error = ''">
            </div>
            <div>
              <label class="cs-label" for="cs-end">Cierra <small>(vacío = sin cierre)</small></label>
              <input id="cs-end" name="end" type="date" class="cs-input" [(ngModel)]="draft.end" (input)="error = ''">
            </div>
          </div>
          <label class="cs-check"><input type="checkbox" name="banner" [(ngModel)]="draft.showBanner"> Anunciarla en la tienda ("Nueva colección" / "Próximamente")</label>
          <small class="cs-error" *ngIf="error" role="alert">{{ error }}</small>
          <div class="cs-row">
            <button type="submit" class="cs-save" [disabled]="saving">{{ saving ? 'Guardando…' : 'Guardar colección' }}</button>
            <button type="button" class="cs-link" (click)="draft = null; error = ''">Cancelar</button>
          </div>
        </form>

        <button type="button" class="cs-save" *ngIf="!draft && isAdmin" (click)="startNew()">+ Nueva colección</button>
        <small class="text-muted d-block" *ngIf="!isAdmin">Solo un administrador puede cambiar las colecciones.</small>
      </div>
    </div>
  `,
  styles: [`
    .cs-block { border: 1px solid #e5e7eb; border-radius: 10px; margin-bottom: 0.75rem; overflow: hidden; }
    .cs-header { width: 100%; display: flex; justify-content: space-between; align-items: center; gap: 0.5rem; background: #f8f9fa; border: none; padding: 0.65rem 0.9rem; font-weight: 600; font-size: 0.9rem; cursor: pointer; text-align: left; }
    .cs-header small { font-weight: 400; color: #6b7280; }
    .cs-body { padding: 0.75rem 0.9rem; display: flex; flex-direction: column; gap: 0.5rem; font-size: 0.85rem; }
    .cs-help { margin: 0; color: #4b5563; font-size: 0.82rem; }
    .cs-empty { color: #6b7280; font-size: 0.82rem; padding: 0.25rem 0; }
    .cs-list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 0.5rem; }
    .cs-list > li { border: 1px solid #e5e7eb; border-radius: 8px; padding: 0.55rem 0.7rem; display: flex; flex-wrap: wrap; gap: 0.5rem; align-items: center; justify-content: space-between; }
    .cs-ended { opacity: 0.75; }
    .cs-main { min-width: 0; }
    .cs-chip { display: inline-block; margin-left: 0.4rem; font-size: 0.72rem; font-weight: 600; padding: 0.1rem 0.45rem; border-radius: 999px; background: #e0f2fe; color: #075985; }
    .cs-chip--active { background: #dcfce7; color: #166534; }
    .cs-chip--upcoming { background: #fef3c7; color: #92400e; }
    .cs-chip--ended { background: #f3f4f6; color: #4b5563; }
    .cs-actions { display: flex; flex-wrap: wrap; gap: 0.3rem; }
    .cs-actions button { border: 1px solid #d1d5db; background: #fff; border-radius: 6px; padding: 0.2rem 0.55rem; font-size: 0.78rem; cursor: pointer; }
    .cs-actions button:disabled { opacity: 0.5; cursor: default; }
    .cs-actions .cs-danger { color: #b91c1c; border-color: #fecaca; }
    .cs-panel { flex-basis: 100%; border-top: 1px dashed #e5e7eb; padding-top: 0.55rem; display: flex; flex-direction: column; gap: 0.45rem; }
    .cs-panel-head { display: flex; gap: 0.5rem; align-items: center; justify-content: space-between; }
    .cs-picks { max-height: 260px; overflow-y: auto; border: 1px solid #f3f4f6; border-radius: 6px; padding: 0.25rem 0.4rem; }
    .cs-pick { display: flex; gap: 0.5rem; align-items: flex-start; padding: 0.25rem 0; cursor: pointer; border-bottom: 1px solid #f9fafb; }
    .cs-pick span { flex: 1; min-width: 0; }
    .cs-pick small { color: #6b7280; }
    .cs-pick .cs-warn { color: #b45309; }
    .cs-stock { white-space: nowrap; }
    .cs-cards { display: grid; grid-template-columns: repeat(auto-fit, minmax(120px, 1fr)); gap: 0.4rem; }
    .cs-cards > div { background: #f8f9fa; border-radius: 8px; padding: 0.45rem 0.6rem; display: flex; flex-direction: column; }
    .cs-cards small { color: #6b7280; font-size: 0.74rem; }
    .cs-cards strong { font-size: 1rem; }
    .cs-table { font-size: 0.8rem; margin: 0; }
    .cs-soldout td { color: #991b1b; }
    .cs-form { border: 1px solid #e5e7eb; border-radius: 8px; padding: 0.7rem; display: flex; flex-direction: column; gap: 0.25rem; }
    .cs-label { margin-top: 0.35rem; font-weight: 600; font-size: 0.82rem; }
    .cs-label small { font-weight: 400; color: #6b7280; }
    .cs-input { border: 1px solid #d1d5db; border-radius: 8px; padding: 0.4rem 0.6rem; font-size: 0.85rem; width: 100%; }
    .cs-input:focus { outline: none; border-color: #0d6efd; box-shadow: 0 0 0 3px rgba(13, 110, 253, 0.12); }
    .cs-dates { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 0.5rem; }
    .cs-check { display: flex; gap: 0.5rem; align-items: center; margin-top: 0.4rem; cursor: pointer; }
    .cs-error { color: #b91c1c; font-size: 0.8rem; }
    .cs-row { display: flex; gap: 0.6rem; align-items: center; margin-top: 0.3rem; }
    .cs-save { align-self: flex-start; border: none; border-radius: 8px; padding: 0.45rem 0.95rem; background: #0d6efd; color: #fff; font-weight: 600; cursor: pointer; }
    .cs-save:disabled { opacity: 0.6; cursor: default; }
    .cs-link { border: none; background: none; color: #0d6efd; cursor: pointer; padding: 0; font-size: 0.82rem; align-self: flex-start; }
  `],
})
export class CollectionsSettingsComponent implements OnChanges {
  @Input() tenantId = '';
  @Input() isAdmin = true;

  open = false;
  loading = false;
  saving = false;
  collections: CollectionView[] = [];
  products: PickableProduct[] = [];
  draft: Draft | null = null;
  error = '';
  picking: CollectionView | null = null;
  selected = new Set<string>();
  search = '';
  reportFor: string | null = null;
  report: Report | null = null;

  private base = `${environment.apiUrl}/collections`;

  constructor(private http: HttpClient) {}

  ngOnChanges(): void {
    if (this.tenantId) this.load();
  }

  toggle(): void {
    this.open = !this.open;
  }

  get summary(): string {
    if (this.loading && !this.collections.length) return 'Cargando…';
    const active = this.collections.filter((c) => c.status === 'ACTIVE').length;
    const upcoming = this.collections.filter((c) => c.status === 'UPCOMING').length;
    if (!active && !upcoming) return this.collections.length ? 'Ninguna vigente' : 'Sin colecciones';
    return [active ? `${active} vigente${active > 1 ? 's' : ''}` : '', upcoming ? `${upcoming} próxima${upcoming > 1 ? 's' : ''}` : ''].filter(Boolean).join(' · ');
  }

  private load(): void {
    this.loading = true;
    this.http.get<CollectionView[]>(this.base).subscribe({
      next: (cs) => { this.collections = cs || []; this.loading = false; },
      error: () => { this.collections = []; this.loading = false; },
    });
  }

  statusLabel(c: CollectionView): string {
    if (c.status === 'UPCOMING') return 'Próximamente';
    if (c.status === 'ENDED') return 'Terminada';
    return c.isNew ? 'Nueva · vigente' : 'Vigente';
  }

  datesLabel(c: CollectionView): string {
    const f = (iso: string) => new Date(iso).toLocaleDateString('es-CO', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'America/Bogota' });
    if (c.startsAt && c.endsAt) return `${f(c.startsAt)} – ${f(c.endsAt)}`;
    if (c.startsAt) return `Desde ${f(c.startsAt)}`;
    if (c.endsAt) return `Hasta ${f(c.endsAt)}`;
    return 'Sin fechas';
  }

  nameOf(id: string): string {
    return this.collections.find((c) => c.id === id)?.name || 'otra colección';
  }

  money(n: number): string {
    return formatCop(n);
  }

  startNew(): void {
    this.picking = null;
    this.reportFor = null;
    this.error = '';
    this.draft = { id: null, name: '', description: '', start: '', end: '', showBanner: true };
  }

  edit(c: CollectionView): void {
    this.picking = null;
    this.reportFor = null;
    this.error = '';
    this.draft = { id: c.id, name: c.name, description: c.description || '', start: dayOf(c.startsAt), end: dayOf(c.endsAt), showBanner: c.showBanner };
  }

  save(): void {
    const d = this.draft;
    if (!d) return;
    if (d.name.trim().length < 2) { this.error = 'Escribe el nombre de la colección.'; return; }
    if (d.start && d.end && d.end < d.start) { this.error = 'La fecha de cierre debe ser igual o posterior a la de inicio.'; return; }
    const body = { name: d.name, description: d.description, startsAt: startOfDay(d.start), endsAt: endOfDay(d.end), showBanner: d.showBanner };
    this.saving = true;
    const req = d.id ? this.http.patch<CollectionView>(`${this.base}/${d.id}`, body) : this.http.post<CollectionView>(this.base, body);
    req.subscribe({
      next: (saved) => {
        this.saving = false;
        this.draft = null;
        this.load();
        if (!d.id) this.openProducts(saved);
      },
      error: (err) => { this.saving = false; this.error = this.msg(err); },
    });
  }

  remove(c: CollectionView): void {
    Swal.fire({
      icon: 'warning', title: `¿Borrar ${c.name}?`,
      text: 'Sus productos no se borran: quedan sin colección y se siguen mostrando en la tienda si están marcados como visibles.',
      showCancelButton: true, confirmButtonText: 'Borrar colección', cancelButtonText: 'Cancelar', confirmButtonColor: '#b91c1c',
    }).then((r) => {
      if (!r.isConfirmed) return;
      this.http.delete(`${this.base}/${c.id}`).subscribe({
        next: () => this.load(),
        error: (err) => Swal.fire('No se borró', this.msg(err), 'error'),
      });
    });
  }

  openProducts(c: CollectionView): void {
    this.draft = null;
    this.reportFor = null;
    this.search = '';
    this.selected = new Set(c.productIds || []);
    this.picking = c;
    this.http.get<PickableProduct[]>(`${this.base}/products`).subscribe({
      next: (ps) => (this.products = ps || []),
      error: () => (this.products = []),
    });
  }

  get filteredProducts(): PickableProduct[] {
    const t = this.search.trim().toLowerCase();
    return t ? this.products.filter((p) => `${p.name} ${p.variant || ''}`.toLowerCase().includes(t)) : this.products;
  }

  /** Las tallas (presentaciones) de una misma prenda se marcan juntas. */
  togglePick(p: PickableProduct, on: boolean): void {
    const family = p.variantGroupId ? this.products.filter((x) => x.variantGroupId === p.variantGroupId) : [p];
    for (const x of family) on ? this.selected.add(x.id) : this.selected.delete(x.id);
  }

  saveProducts(c: CollectionView): void {
    this.saving = true;
    this.http.put<CollectionView>(`${this.base}/${c.id}/products`, { productIds: [...this.selected] }).subscribe({
      next: (v) => {
        this.saving = false;
        this.picking = null;
        this.load();
        Swal.fire({ icon: 'success', title: 'Productos guardados', text: `${v.productCount} en ${v.name}.`, timer: 2000, showConfirmButton: false });
      },
      error: (err) => { this.saving = false; Swal.fire('No se guardó', this.msg(err), 'error'); },
    });
  }

  openReport(c: CollectionView): void {
    this.draft = null;
    this.picking = null;
    this.report = null;
    this.reportFor = c.id;
    this.http.get<Report>(`${this.base}/${c.id}/report`).subscribe({
      next: (r) => (this.report = r),
      error: (err) => { this.reportFor = null; Swal.fire('No se cargó el reporte', this.msg(err), 'error'); },
    });
  }

  private msg(err: any): string {
    const m = err?.error?.message;
    return (Array.isArray(m) ? m[0] : m) || 'Intenta de nuevo.';
  }
}
