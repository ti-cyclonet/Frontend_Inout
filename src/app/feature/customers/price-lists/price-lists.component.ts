import { Component, OnInit, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import Swal from 'sweetalert2';
import { forkJoin, of } from 'rxjs';
import { catchError } from 'rxjs/operators';
import { CustomerPricing, PriceItemType, PriceList, PriceListLine, PriceListsService } from '../../../shared/services/price-lists.service';
import { ProductsService, SellableItem } from '../../../shared/services/products.service';
import { CustomersService } from '../../../shared/services/customers.service';
import { Customer } from '../../../shared/model/customer.model';
import { decodeJwtPayload } from '../../../shared/utils/jwt.util';

const TYPE_LABEL: Record<PriceItemType, string> = { product: 'Producto', material: 'Material', material_t: 'Compuesto', kit: 'Kit' };

/** Fila del editor de precios de una lista (una por escala). */
interface DraftLine { itemType: PriceItemType; itemId: string; code: string; name: string; basePrice: number; minQuantity: number; price: number | null; missing: boolean }

/** Fila de cliente con precio especial (en edición o guardada). */
interface CustomerRow { customerId: string; name: string; priceListId: string; discountPercent: number | null; editing: boolean; isNew?: boolean }

/**
 * Listas de precios (Mayoristas, Distribuidores…): % general sobre el precio
 * normal, precios propios por ítem con escalas por cantidad, y la lista y el
 * descuento propio de cada cliente. En la venta, al elegir el cliente, InOut
 * sugiere su precio (si una promoción da uno menor, gana la promoción).
 */
@Component({
  selector: 'app-price-lists',
  standalone: true,
  imports: [CommonModule, FormsModule],
  template: `
  <div class="io-form io-view">
    <div class="io-toolbar">
      <div class="io-seg" role="tablist" aria-label="Listas de precios">
        <button type="button" role="tab" [class.active]="view === 'lists'" [attr.aria-selected]="view === 'lists'" (click)="view = 'lists'">Listas</button>
        <button type="button" role="tab" [class.active]="view === 'customers'" [attr.aria-selected]="view === 'customers'" (click)="view = 'customers'">Clientes con precio especial <span class="io-tag info" *ngIf="rows.length">{{ rows.length }}</span></button>
      </div>
      <span class="io-spacer"></span>
      <button type="button" class="btn btn-primary btn-sm" *ngIf="isAdmin && view === 'lists'" (click)="newList()">+ Lista de precios</button>
    </div>

    <div class="io-empty" *ngIf="loading">Cargando listas de precios…</div>
    <div class="io-note danger" *ngIf="error">{{ error }}</div>

    <!-- ═══ Listas ═══ -->
    <ng-container *ngIf="!loading && view === 'lists'">
      <div class="io-empty" *ngIf="!lists.length">
        <span class="io-empty-icon" aria-hidden="true">%</span>
        <strong>Aún no tienes listas de precios</strong>
        <small>Crea una lista (ej. «Mayoristas») con un % sobre el precio normal o precios propios por cantidad, y asígnala a tus clientes: al venderles, InOut sugiere su precio.</small>
        <button type="button" class="btn btn-primary btn-sm" *ngIf="isAdmin" (click)="newList()">+ Crear la primera lista</button>
      </div>

      <div class="pl-grid" *ngIf="lists.length">
        <nav class="pl-lists" aria-label="Tus listas">
          <button type="button" *ngFor="let l of lists" class="pl-list" [class.active]="selected?.id === l.id" [class.off]="!l.active" (click)="open(l)">
            <strong>{{ l.name }}</strong>
            <span>
              <span class="io-tag info" *ngIf="l.discountPercent">−{{ l.discountPercent }} %</span>
              <span class="io-tag">{{ l.items }} ítem(s)</span>
              <span class="io-tag">{{ l.customers }} cliente(s)</span>
              <span class="io-tag warn" *ngIf="!l.active">Inactiva</span>
            </span>
          </button>
        </nav>

        <section class="io-card accent pl-editor" *ngIf="selected as s" [attr.aria-label]="'Lista ' + s.name">
          <header class="io-card-head">
            <div>
              <h3>{{ s.name }} <span class="io-tag warn" *ngIf="!s.active">Inactiva</span></h3>
              <p>{{ s.customers }} cliente(s) con esta lista · {{ s.items }} ítem(s) con precio propio</p>
            </div>
            <div class="pl-head-btns" *ngIf="isAdmin">
              <button type="button" class="btn btn-outline-secondary btn-sm" (click)="rename(s)">Renombrar</button>
              <button type="button" class="btn btn-sm" [class.btn-outline-danger]="s.active" [class.btn-outline-primary]="!s.active" (click)="toggle(s)">{{ s.active ? 'Desactivar' : 'Activar' }}</button>
            </div>
          </header>

          <div class="io-fields pl-general">
            <label class="io-field">Descuento general
              <span class="pl-pct">
                <input type="number" class="form-control" min="0" max="90" step="0.5" [(ngModel)]="generalPct" [disabled]="!isAdmin" aria-describedby="pl-general-help">
                <b>%</b>
              </span>
            </label>
            <p class="pl-general-help" id="pl-general-help">Para los ítems <strong>sin precio propio</strong> en esta lista: se venden con este % menos sobre su precio normal. 0 = a precio normal.</p>
            <div class="pl-general-save" *ngIf="isAdmin">
              <button type="button" class="btn btn-outline-primary btn-sm" (click)="saveGeneral(s)" [disabled]="generalPct === s.discountPercent || busy">Guardar %</button>
            </div>
          </div>

          <h4 class="pl-sub">Precios propios</h4>
          <div class="io-picker" *ngIf="isAdmin">
            <input type="search" class="form-control" [(ngModel)]="itemQuery" placeholder="Agrega un producto, material o kit por nombre" aria-label="Buscar ítem para la lista" (keydown.enter)="addFirstItem($event)">
            <ul *ngIf="itemQuery.trim() && itemResults.length">
              <li *ngFor="let it of itemResults">
                <button type="button" (click)="addItem(it)">
                  <span class="io-tag info">{{ typeLabel(it.itemType) }}</span>
                  <b>{{ it.name }}</b> <small>precio normal {{ money(it.price) }}</small>
                </button>
              </li>
            </ul>
            <small class="pl-muted" *ngIf="itemQuery.trim() && !itemResults.length">Sin resultados.</small>
          </div>

          <div class="io-empty pl-empty-lines" *ngIf="!draft.length">
            <strong>Sin precios propios</strong>
            <small>{{ s.discountPercent ? 'Todos los ítems se venden con −' + s.discountPercent + ' % a los clientes de esta lista.' : 'Agrega ítems con su precio para esta lista, o pon un descuento general.' }}</small>
          </div>

          <div class="io-table-wrap" *ngIf="draft.length">
            <table class="io-table pl-lines">
              <thead><tr><th>Ítem</th><th class="num">Precio normal</th><th class="num">Desde</th><th class="num">Precio en la lista</th><th class="num">Frente al normal</th><th></th></tr></thead>
              <tbody>
                <tr *ngFor="let l of draft; let i = index" [class.tier]="isTier(i)">
                  <td>
                    <ng-container *ngIf="!isTier(i); else tierName"><b>{{ l.name }}</b><span class="io-sub">{{ typeLabel(l.itemType) }}{{ l.code ? ' · ' + l.code : '' }}<span class="io-tag danger" *ngIf="l.missing"> Ya no existe</span></span></ng-container>
                    <ng-template #tierName><span class="pl-tier">↳ escala por cantidad</span></ng-template>
                  </td>
                  <td class="num">{{ isTier(i) ? '' : money(l.basePrice) }}</td>
                  <td class="num"><input type="number" min="1" step="1" class="form-control qty" [(ngModel)]="l.minQuantity" (ngModelChange)="dirty = true" [disabled]="!isAdmin" [attr.aria-label]="'Cantidad desde la que aplica, ' + l.name"></td>
                  <td class="num"><input type="number" min="0" step="50" class="form-control" [(ngModel)]="l.price" (ngModelChange)="dirty = true" [disabled]="!isAdmin" [attr.aria-label]="'Precio en la lista de ' + l.name"></td>
                  <td class="num"><span class="io-tag" [class.ok]="diffPct(l) < 0" [class.warn]="diffPct(l) > 0">{{ diffText(l) }}</span></td>
                  <td>
                    <div class="io-actions" *ngIf="isAdmin">
                      <button type="button" class="btn btn-outline-primary btn-sm" *ngIf="isLastOfItem(i)" (click)="addTier(i)" title="Otro precio desde una cantidad mayor">+ Escala</button>
                      <button type="button" class="btn btn-outline-danger btn-sm" (click)="removeLine(i)" [attr.aria-label]="'Quitar ' + l.name">Quitar</button>
                    </div>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
          <p class="io-note danger pl-err" *ngIf="draftError" role="alert">{{ draftError }}</p>
          <div class="io-card-foot" *ngIf="isAdmin">
            <span class="io-total">{{ draft.length }} precio(s){{ dirty ? ' · cambios sin guardar' : '' }}</span>
            <button type="button" class="btn btn-outline-secondary" (click)="open(s)" [disabled]="!dirty || busy">Descartar</button>
            <button type="button" class="btn btn-primary" (click)="saveItems(s)" [disabled]="!dirty || busy">{{ busy ? 'Guardando…' : 'Guardar precios' }}</button>
          </div>
        </section>
      </div>
    </ng-container>

    <!-- ═══ Clientes ═══ -->
    <ng-container *ngIf="!loading && view === 'customers'">
      <p class="io-note">A cada cliente le puedes asignar una lista y un % de descuento propio (se aplica sobre el precio de su lista, o sobre el normal si no tiene lista).</p>
      <div class="io-picker" *ngIf="isAdmin">
        <input type="search" class="form-control" [(ngModel)]="customerQuery" placeholder="Busca un cliente para darle precio especial" aria-label="Buscar cliente">
        <ul *ngIf="customerQuery.trim() && customerResults.length">
          <li *ngFor="let c of customerResults">
            <button type="button" (click)="addCustomer(c)"><b>{{ customerName(c) }}</b> <small>{{ c.documentNumber || c.email || '' }}</small></button>
          </li>
        </ul>
        <small class="pl-muted" *ngIf="customerQuery.trim() && !customerResults.length">Ningún cliente coincide.</small>
      </div>

      <div class="io-empty" *ngIf="!rows.length">
        <span class="io-empty-icon" aria-hidden="true">👤</span>
        <strong>Ningún cliente tiene precio especial</strong>
        <small>Busca un cliente arriba y elige su lista o su descuento.</small>
      </div>
      <div class="io-table-wrap" *ngIf="rows.length">
        <table class="io-table pl-customers">
          <thead><tr><th>Cliente</th><th>Lista de precios</th><th class="num">Descuento propio</th><th></th></tr></thead>
          <tbody>
            <tr *ngFor="let r of rows">
              <td><b>{{ r.name }}</b></td>
              <td>
                <select *ngIf="r.editing; else showList" class="form-select" [(ngModel)]="r.priceListId" [attr.aria-label]="'Lista de ' + r.name">
                  <option value="">Sin lista (precio normal)</option>
                  <option *ngFor="let l of activeLists" [value]="l.id">{{ l.name }}</option>
                </select>
                <ng-template #showList>
                  <span class="io-tag info" *ngIf="listName(r.priceListId) as n; else noList">{{ n }}</span>
                  <ng-template #noList><span class="pl-muted">Precio normal</span></ng-template>
                </ng-template>
              </td>
              <td class="num">
                <span class="pl-pct" *ngIf="r.editing; else showPct"><input type="number" class="form-control" min="0" max="90" step="0.5" [(ngModel)]="r.discountPercent" [attr.aria-label]="'Descuento propio de ' + r.name"><b>%</b></span>
                <ng-template #showPct>{{ r.discountPercent ? '−' + r.discountPercent + ' %' : '—' }}</ng-template>
              </td>
              <td>
                <div class="io-actions" *ngIf="isAdmin">
                  <ng-container *ngIf="r.editing; else rowBtns">
                    <button type="button" class="btn btn-outline-secondary btn-sm" (click)="cancelRow(r)" [disabled]="busy">Cancelar</button>
                    <button type="button" class="btn btn-primary btn-sm" (click)="saveRow(r)" [disabled]="busy">Guardar</button>
                  </ng-container>
                  <ng-template #rowBtns>
                    <button type="button" class="btn btn-outline-primary btn-sm" (click)="r.editing = true">Editar</button>
                    <button type="button" class="btn btn-outline-danger btn-sm" (click)="clearRow(r)">Quitar</button>
                  </ng-template>
                </div>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </ng-container>
  </div>
  `,
  styles: [`
    .pl-grid { display: grid; grid-template-columns: minmax(220px, 300px) minmax(0, 1fr); gap: 1rem; align-items: start; }
    .pl-lists { display: flex; flex-direction: column; gap: 0.5rem; }
    .pl-list { display: flex; flex-direction: column; align-items: flex-start; gap: 0.4rem; text-align: left; padding: 0.85rem 1rem; border: 1px solid #e6eaf2; border-radius: 16px; background: #fff; box-shadow: 0 1px 2px rgba(15,23,42,.04); transition: border-color .15s ease, box-shadow .15s ease; }
    .pl-list strong { font-family: Sora, Inter, "Segoe UI", sans-serif; font-size: 0.98rem; color: #0b1530; }
    .pl-list > span { display: flex; flex-wrap: wrap; gap: 0.3rem; }
    .pl-list:hover { border-color: #c9d6f2; }
    .pl-list.active { border-color: #2f7bff; box-shadow: 0 0 0 3px rgba(47,123,255,.14); }
    .pl-list.off strong { color: #9aa3b5; }
    .pl-head-btns { display: flex; gap: 0.4rem; flex-wrap: wrap; }
    .pl-general { grid-template-columns: 180px minmax(0, 1fr) auto; align-items: end; }
    .pl-general-help { margin: 0 0 0.55rem; font-size: 0.86rem; color: #4b5878; }
    .pl-general-save { padding-bottom: 0.3rem; }
    .pl-pct { display: inline-flex; align-items: center; gap: 0.4rem; }
    .pl-pct input { width: 110px; text-align: right; }
    .pl-sub { margin: 0.5rem 0 0.6rem; font-size: 1rem; }
    .pl-muted { color: #4b5878; }
    .pl-lines { min-width: 760px; }
    .pl-lines th:first-child, .pl-lines td:first-child { min-width: 300px; }
    .pl-lines input { width: 130px; }
    .pl-lines input.qty { width: 100px; }
    .pl-lines tr.tier td { border-top: 0; }
    .pl-tier { color: #4b5878; font-size: 0.84rem; padding-left: 0.6rem; }
    .pl-customers { min-width: 640px; }
    .pl-customers select { min-width: 220px; }
    .pl-empty-lines { padding: 1.5rem 1rem; }
    .pl-err { margin: 0.75rem 0 0; }
    @media (max-width: 900px) {
      .pl-grid { grid-template-columns: 1fr; }
      .pl-lists { flex-direction: row; overflow-x: auto; }
      .pl-list { min-width: 220px; }
      .pl-general { grid-template-columns: 1fr; }
    }
  `],
})
export class PriceListsComponent implements OnInit {
  private readonly api = inject(PriceListsService);
  private readonly products = inject(ProductsService);
  private readonly customersApi = inject(CustomersService);

  view: 'lists' | 'customers' = 'lists';
  loading = false;
  busy = false;
  error = '';
  isAdmin = false;

  lists: PriceList[] = [];
  selected: PriceList | null = null;
  generalPct: number | null = 0;
  draft: DraftLine[] = [];
  dirty = false;
  draftError = '';

  items: SellableItem[] = [];
  itemQuery = '';
  customers: Customer[] = [];
  customerQuery = '';
  rows: CustomerRow[] = [];

  ngOnInit(): void {
    const token = sessionStorage.getItem('token') || sessionStorage.getItem('authToken');
    const role = (token ? decodeJwtPayload(token)?.rol : '') || sessionStorage.getItem('user_rol') || '';
    this.isAdmin = ['adminInout', 'admin'].includes(role);
    this.load();
  }

  load(): void {
    this.loading = true;
    this.error = '';
    forkJoin([
      this.api.list(),
      this.api.customers(),
      this.products.getSellableItems().pipe(catchError(() => of([] as SellableItem[]))),
      this.customersApi.getCustomers().pipe(catchError(() => of([] as Customer[]))),
    ]).subscribe({
      next: ([lists, assigned, items, customers]) => {
        this.lists = lists;
        this.items = items.filter((i) => i.itemType !== 'combo');
        this.customers = customers;
        this.rows = assigned.map((a) => ({
          customerId: a.customerId,
          name: this.nameOfId(a.customerId) || a.customerName || 'Cliente',
          priceListId: a.priceListId || '', discountPercent: a.discountPercent || null, editing: false,
        })).sort((a, b) => a.name.localeCompare(b.name, 'es'));
        this.loading = false;
        const keep = this.selected && lists.find((l) => l.id === this.selected!.id);
        if (keep || lists[0]) this.open(keep || lists[0]);
      },
      error: (e) => { this.loading = false; this.error = e?.error?.message || 'No se pudieron cargar las listas de precios.'; },
    });
  }

  // ── Listas ──

  open(l: PriceList): void {
    this.selected = l;
    this.generalPct = l.discountPercent;
    this.draft = [];
    this.dirty = false;
    this.draftError = '';
    this.api.detail(l.id).subscribe({
      next: (d) => {
        if (this.selected?.id !== l.id) return;
        this.selected = d;
        this.draft = d.lines.map((x: PriceListLine) => ({ ...x }));
      },
      error: () => { this.draftError = 'No se pudo abrir la lista.'; },
    });
  }

  get activeLists(): PriceList[] { return this.lists.filter((l) => l.active); }

  async newList(): Promise<void> {
    const { value } = await Swal.fire({
      customClass: { popup: 'io-swal' },
      title: 'Nueva lista de precios',
      html: `<div class="pf-form">
        <label for="pl-name">Nombre<input id="pl-name" class="swal2-input" maxlength="60" placeholder="Ej. Mayoristas"></label>
        <label for="pl-pct">Descuento general (%)<input id="pl-pct" class="swal2-input" type="number" min="0" max="90" step="0.5" value="0"></label>
        <p class="pf-note">El descuento general aplica a los ítems sin precio propio en la lista. Luego puedes agregar precios por ítem y por cantidad.</p></div>`,
      showCancelButton: true, confirmButtonText: 'Crear lista', cancelButtonText: 'Cancelar', focusConfirm: false,
      preConfirm: () => {
        const name = (document.getElementById('pl-name') as HTMLInputElement).value.trim();
        const pct = Number((document.getElementById('pl-pct') as HTMLInputElement).value || 0);
        if (name.length < 3) { Swal.showValidationMessage('El nombre va de 3 a 60 caracteres.'); return false; }
        if (!(pct >= 0 && pct <= 90)) { Swal.showValidationMessage('El descuento va de 0 a 90 %.'); return false; }
        return { name, pct };
      },
    });
    if (!value) return;
    this.api.create(value.name, value.pct).subscribe({
      next: (l) => { this.selected = l; this.load(); },
      error: (e) => this.fail(e, 'No se pudo crear la lista'),
    });
  }

  async rename(l: PriceList): Promise<void> {
    const { value } = await Swal.fire({
      customClass: { popup: 'io-swal' },
      title: 'Renombrar lista', input: 'text', inputValue: l.name, inputAttributes: { maxlength: '60' },
      showCancelButton: true, confirmButtonText: 'Guardar', cancelButtonText: 'Cancelar',
      inputValidator: (v) => (!v || v.trim().length < 3 ? 'Mínimo 3 caracteres.' : null),
    });
    if (!value || value.trim() === l.name) return;
    this.api.update(l.id, { name: value.trim() }).subscribe({ next: () => this.load(), error: (e) => this.fail(e, 'No se pudo renombrar') });
  }

  async toggle(l: PriceList): Promise<void> {
    if (l.active) {
      const r = await Swal.fire({
        customClass: { popup: 'io-swal io-swal-danger' }, icon: 'warning', title: `Desactivar «${l.name}»`,
        text: l.customers ? `Sus ${l.customers} cliente(s) volverán a pagar el precio normal (conservan su descuento propio) hasta que la actives.` : 'No se ofrecerá al asignar clientes.',
        showCancelButton: true, confirmButtonText: 'Desactivar', cancelButtonText: 'Cancelar',
      });
      if (!r.isConfirmed) return;
    }
    this.api.update(l.id, { active: !l.active }).subscribe({ next: () => this.load(), error: (e) => this.fail(e, 'No se pudo cambiar la lista') });
  }

  saveGeneral(l: PriceList): void {
    const pct = Number(this.generalPct);
    if (!(pct >= 0 && pct <= 90)) { this.draftError = 'El descuento general va de 0 a 90 %.'; return; }
    this.busy = true;
    this.api.update(l.id, { discountPercent: pct }).subscribe({
      next: () => { this.busy = false; this.toast('Descuento general guardado'); this.load(); },
      error: (e) => { this.busy = false; this.fail(e, 'No se pudo guardar'); },
    });
  }

  get itemResults(): SellableItem[] {
    const q = this.itemQuery.trim().toLowerCase();
    if (!q) return [];
    return this.items.filter((i) => i.name.toLowerCase().includes(q)).slice(0, 12);
  }

  addFirstItem(ev: Event): void { ev.preventDefault(); const it = this.itemResults[0]; if (it) this.addItem(it); }

  addItem(it: SellableItem): void {
    const type = it.itemType as PriceItemType;
    const existing = this.draft.findIndex((l) => l.itemType === type && l.itemId === it.id);
    this.itemQuery = '';
    if (existing >= 0) { this.draftError = `«${it.name}» ya está en la lista: usa «+ Escala» para otro precio por cantidad.`; return; }
    this.draft = [...this.draft, { itemType: type, itemId: it.id, code: '', name: it.name, basePrice: it.price, minQuantity: 1, price: it.price, missing: false }];
    this.dirty = true;
    this.draftError = '';
  }

  /** La fila es una escala (no la primera) del mismo ítem. */
  isTier(i: number): boolean { return i > 0 && this.sameItem(this.draft[i - 1], this.draft[i]); }
  isLastOfItem(i: number): boolean { return i === this.draft.length - 1 || !this.sameItem(this.draft[i], this.draft[i + 1]); }
  private sameItem(a: DraftLine, b: DraftLine): boolean { return a.itemType === b.itemType && a.itemId === b.itemId; }

  addTier(i: number): void {
    const base = this.draft[i];
    const next: DraftLine = { ...base, minQuantity: Math.max(2, Math.ceil((Number(base.minQuantity) || 1) * 2 + 2)), price: base.price };
    this.draft = [...this.draft.slice(0, i + 1), next, ...this.draft.slice(i + 1)];
    this.dirty = true;
  }

  removeLine(i: number): void { this.draft = this.draft.filter((_, k) => k !== i); this.dirty = true; }

  diffPct(l: DraftLine): number {
    if (!l.basePrice || l.price === null || l.price === undefined) return 0;
    return Math.round(((Number(l.price) - l.basePrice) / l.basePrice) * 1000) / 10;
  }
  diffText(l: DraftLine): string { const d = this.diffPct(l); return d === 0 ? 'igual' : `${d > 0 ? '+' : '−'}${Math.abs(d)} %`; }

  saveItems(l: PriceList): void {
    this.draftError = '';
    const seen = new Set<string>();
    for (const x of this.draft) {
      const min = Number(x.minQuantity);
      if (!(min >= 1)) { this.draftError = `«${x.name}»: la cantidad «desde» debe ser 1 o más.`; return; }
      if (x.price === null || !(Number(x.price) >= 0)) { this.draftError = `«${x.name}»: escribe el precio.`; return; }
      const k = `${x.itemType}:${x.itemId}@${min}`;
      if (seen.has(k)) { this.draftError = `«${x.name}» tiene dos precios desde ${min}.`; return; }
      seen.add(k);
    }
    this.busy = true;
    this.api.setItems(l.id, this.draft.map((x) => ({ itemType: x.itemType, itemId: x.itemId, minQuantity: Number(x.minQuantity), price: Number(x.price) }))).subscribe({
      next: (d) => {
        this.busy = false;
        this.dirty = false;
        this.toast('Precios guardados');
        this.lists = this.lists.map((x) => (x.id === d.id ? { ...x, items: d.items } : x));
        this.selected = d;
        this.draft = d.lines.map((x) => ({ ...x }));
      },
      error: (e) => { this.busy = false; this.draftError = this.msg(e, 'No se pudieron guardar los precios.'); },
    });
  }

  // ── Clientes ──

  get customerResults(): Customer[] {
    const q = this.customerQuery.trim().toLowerCase();
    if (!q) return [];
    return this.customers.filter((c) => [this.customerName(c), c.documentNumber, c.email, c.phone].some((v) => (v || '').toLowerCase().includes(q))).slice(0, 10);
  }

  addCustomer(c: Customer): void {
    this.customerQuery = '';
    const id = c.id || '';
    const found = this.rows.find((r) => r.customerId === id);
    if (found) { found.editing = true; return; }
    this.rows = [{ customerId: id, name: this.customerName(c), priceListId: this.activeLists[0]?.id || '', discountPercent: null, editing: true, isNew: true }, ...this.rows];
  }

  saveRow(r: CustomerRow): void {
    const pct = Number(r.discountPercent || 0);
    if (!(pct >= 0 && pct <= 90)) { this.fail(null, 'El descuento propio va de 0 a 90 %'); return; }
    this.busy = true;
    this.api.setCustomer(r.customerId, { priceListId: r.priceListId || null, discountPercent: pct, customerName: r.name }).subscribe({
      next: () => { this.busy = false; this.toast(`Precio especial de ${r.name} guardado`); this.load(); },
      error: (e) => { this.busy = false; this.fail(e, 'No se pudo guardar'); },
    });
  }

  cancelRow(r: CustomerRow): void {
    if (r.isNew) this.rows = this.rows.filter((x) => x !== r);
    else this.load();
  }

  async clearRow(r: CustomerRow): Promise<void> {
    const res = await Swal.fire({
      customClass: { popup: 'io-swal io-swal-danger' }, icon: 'question', title: `Quitar el precio especial de ${r.name}`,
      text: 'Volverá a pagar el precio normal.', showCancelButton: true, confirmButtonText: 'Quitar', cancelButtonText: 'Cancelar',
    });
    if (!res.isConfirmed) return;
    this.api.setCustomer(r.customerId, { priceListId: null, discountPercent: 0 }).subscribe({ next: () => this.load(), error: (e) => this.fail(e, 'No se pudo quitar') });
  }

  listName(id: string): string { return this.lists.find((l) => l.id === id)?.name || ''; }

  customerName(c: Customer): string {
    if (c.personType === 'J' && c.businessName) return c.businessName;
    const names = [c.firstName, c.secondName, c.firstSurname, c.secondSurname].filter((n) => n && n.trim()).join(' ');
    return names || c.contactPerson || c.businessName || c.email || 'Sin nombre';
  }

  private nameOfId(id: string): string { const c = this.customers.find((x) => x.id === id); return c ? this.customerName(c) : ''; }

  // ── Formato ──
  typeLabel(t: PriceItemType | string): string { return TYPE_LABEL[t as PriceItemType] || t; }
  money(n: number): string { return `$ ${Math.round(Number(n) || 0).toLocaleString('es-CO')}`; }
  private msg(e: any, fallback: string): string { const m = e?.error?.message; return Array.isArray(m) ? m.join(' ') : m || fallback; }
  private fail(e: any, title: string): void { Swal.fire({ customClass: { popup: 'io-swal' }, icon: 'error', title, text: e ? this.msg(e, 'Intenta de nuevo.') : '' }); }
  private toast(title: string): void { Swal.fire({ toast: true, position: 'top-end', icon: 'success', timer: 1800, showConfirmButton: false, title }); }
}
