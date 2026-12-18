import { Component, Input, OnInit, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpClient } from '@angular/common/http';
import Swal from 'sweetalert2';
import { forkJoin, of } from 'rxjs';
import { catchError, map } from 'rxjs/operators';
import { environment } from '../../../environments/environment';
import { MaterialService } from '../../shared/services/material.service';
import { DocumentsService } from '../../shared/services/documents.service';
import { BusinessModulesService } from '../../shared/services/business-modules.service';
import { StockAlertsService } from '../../shared/services/stock-alerts.service';
import { LotsService, MaterialLot, lotLabel, formatLotDate } from '../../shared/services/lots.service';
import {
  DocType, InventoryDoc, InventoryDocumentsService, InventoryReason, ItemType,
} from '../../shared/services/inventory-documents.service';
import { decodeJwtPayload } from '../../shared/utils/jwt.util';
import { todayLocal } from '../../shared/utils/local-date';
import { unitLabel } from '../../shared/utils/unit-conversion.util';

/** Ítem de inventario que puede entrar o salir. */
interface StockItem { type: ItemType; id: string; code: string; name: string; unit: string; stock: number; cost: number }

interface DraftLine {
  item: StockItem;
  quantity: number | null;
  unitCost: number | null;
  lotId: string;
  lots: MaterialLot[];
}

const TYPE_LABEL: Record<ItemType, string> = { material: 'Material', composite: 'Compuesto', product: 'Producto' };
const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));

/**
 * Entradas y salidas de inventario con documento: consecutivo (ENT/SAL),
 * motivo del negocio, comprobante y anulación. La baja por vencimiento sale de
 * un lote vencido.
 */
@Component({
  selector: 'app-inventory-docs',
  standalone: true,
  imports: [CommonModule, FormsModule],
  template: `
  <div class="io-form io-view">
    <!-- Formulario -->
    <section class="io-card accent" [class.out]="draftType === 'OUT'" [class.in]="draftType === 'IN'" *ngIf="draftType" aria-labelledby="idoc-form-title">
      <header class="io-card-head">
        <div>
          <h3 id="idoc-form-title">{{ draftType === 'OUT' ? 'Nueva salida de inventario' : 'Nueva entrada de inventario' }}</h3>
          <p>{{ draftType === 'OUT' ? 'Bajas, mermas, consumo interno, obsequios, traslados…' : 'Sobrantes, devoluciones de clientes, bonificaciones… (las compras van en «Registro de Compras»).' }}</p>
        </div>
        <span class="io-tag" [class.danger]="draftType === 'OUT'" [class.ok]="draftType === 'IN'">{{ draftType === 'OUT' ? 'Salida' : 'Entrada' }}</span>
      </header>
      <div class="io-fields">
        <label class="io-field">Motivo
          <select class="form-select" [(ngModel)]="reasonId" (ngModelChange)="onReason()">
            <option value="" disabled>Elige el motivo</option>
            <option *ngFor="let r of reasonsOf(draftType)" [value]="r.id">{{ r.name }}</option>
          </select>
        </label>
        <label class="io-field">Fecha
          <input type="date" class="form-control" [(ngModel)]="date" [max]="today">
        </label>
        <label class="io-field wide">Observaciones
          <input type="text" class="form-control" maxlength="500" [(ngModel)]="notes" placeholder="Opcional">
        </label>
      </div>
      <p class="io-note warn" *ngIf="isExpiry">
        <span><strong>Baja por vencimiento:</strong> cada material sale de un lote vencido{{ lotsOn ? '' : ' (activa «Lotes y vencimientos» para elegir el lote)' }}.</span>
      </p>

      <div class="io-picker">
        <input type="search" class="form-control" [(ngModel)]="query" placeholder="Busca un material, compuesto o producto por nombre o código" aria-label="Buscar ítem" (keydown.enter)="addFirst($event)">
        <ul *ngIf="query.trim() && results.length">
          <li *ngFor="let it of results">
            <button type="button" (click)="add(it)">
              <span class="io-tag info">{{ typeLabel(it.type) }}</span>
              <b>{{ it.name }}</b> <small>{{ it.code }} · hay {{ it.stock }} {{ unitText(it.unit) }}</small>
            </button>
          </li>
        </ul>
        <small class="idoc-muted" *ngIf="query.trim() && !results.length">Sin resultados.</small>
      </div>

      <div class="io-table-wrap" *ngIf="lines.length">
        <table class="io-table idoc-lines">
          <thead>
            <tr>
              <th>Ítem</th><th class="num">Hay</th><th class="num">Cantidad</th>
              <th class="num" *ngIf="draftType === 'IN'">Costo unit.</th>
              <th *ngIf="draftType === 'OUT' && lotsOn">Lote</th>
              <th class="num">Total</th><th></th>
            </tr>
          </thead>
          <tbody>
            <tr *ngFor="let l of lines; let i = index">
              <td><b>{{ l.item.name }}</b><span class="io-sub">{{ typeLabel(l.item.type) }} · {{ l.item.code }}</span></td>
              <td class="num">{{ l.item.stock }} {{ unitText(l.item.unit) }}</td>
              <td class="num"><input type="number" min="0.01" step="0.01" class="form-control qty" [(ngModel)]="l.quantity" placeholder="0" [attr.aria-label]="'Cantidad de ' + l.item.name"></td>
              <td class="num" *ngIf="draftType === 'IN'"><input type="number" min="0" step="1" class="form-control cost" [(ngModel)]="l.unitCost" [attr.aria-label]="'Costo de ' + l.item.name"></td>
              <td *ngIf="draftType === 'OUT' && lotsOn">
                <ng-container *ngIf="l.item.type === 'material' && l.lots.length; else noLot">
                  <select class="form-select lot" [(ngModel)]="l.lotId" [attr.aria-label]="'Lote de ' + l.item.name">
                    <option value="">{{ isExpiry ? 'El vencido más antiguo' : 'Automático (vence primero)' }}</option>
                    <option *ngFor="let o of lotChoices(l)" [value]="o.id">{{ lotName(o) }} · quedan {{ o.remaining }}{{ o.expired ? ' · VENCIDO' : '' }}</option>
                  </select>
                </ng-container>
                <ng-template #noLot><small class="idoc-muted">{{ l.item.type === 'material' ? 'Sin lotes' : '—' }}</small></ng-template>
              </td>
              <td class="num"><b>{{ money(lineTotal(l)) }}</b></td>
              <td class="num"><button type="button" class="btn btn-outline-danger btn-sm" (click)="lines.splice(i, 1)" [attr.aria-label]="'Quitar ' + l.item.name">Quitar</button></td>
            </tr>
          </tbody>
        </table>
      </div>
      <p class="io-note danger idoc-err" *ngIf="formError" role="alert">{{ formError }}</p>
      <div class="io-card-foot">
        <span class="io-total" *ngIf="lines.length">Total al costo <b>{{ money(draftTotal) }}</b></span>
        <button type="button" class="btn btn-outline-secondary" (click)="closeForm()" [disabled]="saving">Cancelar</button>
        <button type="button" class="btn" [class.btn-danger]="draftType === 'OUT'" [class.btn-success]="draftType === 'IN'" (click)="save()" [disabled]="saving || !lines.length">
          {{ saving ? 'Registrando…' : draftType === 'OUT' ? 'Registrar salida' : 'Registrar entrada' }}
        </button>
      </div>
    </section>

    <!-- Motivos -->
    <section class="io-card" *ngIf="showReasons && !draftType" aria-labelledby="idoc-reasons-title">
      <header class="io-card-head">
        <div>
          <h3 id="idoc-reasons-title">Motivos de entrada y salida</h3>
          <p>Los apagados no se ofrecen al registrar; los documentos anteriores conservan su motivo.</p>
        </div>
      </header>
      <div class="idoc-reasons">
        <div *ngFor="let t of docTypes">
          <h4><span class="io-tag" [class.danger]="t === 'OUT'" [class.ok]="t === 'IN'">{{ t === 'OUT' ? 'Salidas' : 'Entradas' }}</span></h4>
          <ul>
            <li *ngFor="let r of allReasonsOf(t)" [class.off]="!r.active">
              <span class="n">{{ r.name }} <span *ngIf="r.kind === 'EXPIRY'" class="io-tag warn">Sale de un lote vencido</span><span *ngIf="!r.active" class="io-tag">Apagado</span></span>
              <span class="btns">
                <button type="button" class="btn btn-outline-secondary btn-sm" (click)="renameReason(r)">Renombrar</button>
                <button type="button" class="btn btn-outline-secondary btn-sm" (click)="toggleReason(r)">{{ r.active ? 'Apagar' : 'Activar' }}</button>
              </span>
            </li>
          </ul>
          <button type="button" class="btn btn-outline-primary btn-sm" (click)="addReason(t)">+ Motivo de {{ t === 'OUT' ? 'salida' : 'entrada' }}</button>
        </div>
      </div>
      <div class="io-card-foot"><button type="button" class="btn btn-outline-secondary" (click)="showReasons = false">Cerrar</button></div>
    </section>

    <!-- Lista -->
    <div class="io-toolbar">
      <div class="io-seg" role="tablist" aria-label="Documentos de inventario">
        <button type="button" role="tab" *ngFor="let v of views" [class.active]="view === v.key" [attr.aria-selected]="view === v.key" (click)="setView(v.key)">{{ v.label }}</button>
      </div>
      <span class="io-spacer"></span>
      <button type="button" class="btn btn-outline-secondary btn-sm" *ngIf="isAdmin" (click)="openReasons()">Motivos</button>
      <button type="button" class="btn btn-success btn-sm" *ngIf="canOperate" (click)="openForm('IN')">+ Entrada</button>
      <button type="button" class="btn btn-danger btn-sm" *ngIf="canOperate" (click)="openForm('OUT')">+ Salida</button>
    </div>
    <div class="io-empty" *ngIf="loading">Cargando documentos…</div>
    <div class="io-note danger" *ngIf="error">{{ error }}</div>
    <div class="io-empty" *ngIf="!loading && !error && !docs.length">
      <span class="io-empty-icon" aria-hidden="true">⇅</span>
      <strong>No hay documentos en esta vista</strong>
      <small>Registra aquí las bajas, mermas, consumos internos y entradas que no son compras: cada una queda con su número y su comprobante.</small>
    </div>
    <div class="io-table-wrap" *ngIf="!loading && docs.length">
      <table class="io-table idoc-list">
        <thead><tr><th>Documento</th><th>Fecha</th><th>Motivo</th><th class="num">Ítems</th><th class="num">Total al costo</th><th>Registró</th><th></th></tr></thead>
        <tbody>
          <tr *ngFor="let d of docs" [class.muted]="d.status === 'VOIDED'">
            <td><span class="io-tag" [class.ok]="d.type === 'IN'" [class.danger]="d.type === 'OUT'">{{ d.type === 'IN' ? 'Entrada' : 'Salida' }}</span> <span class="io-code">{{ d.code }}</span></td>
            <td>{{ d.date | date:'dd/MM/yyyy' }}</td>
            <td>{{ d.reasonName }} <span class="io-tag" *ngIf="d.status === 'VOIDED'">Anulado</span></td>
            <td class="num">{{ d.items }}</td>
            <td class="num"><b>{{ money(d.total) }}</b></td>
            <td><span class="io-sub">{{ d.createdBy || '—' }}</span></td>
            <td>
              <div class="io-actions">
                <button type="button" class="btn btn-outline-primary btn-sm" (click)="print(d)">Comprobante</button>
                <button type="button" class="btn btn-outline-danger btn-sm" *ngIf="isAdmin && d.status === 'ACTIVE'" (click)="voidDoc(d)" title="Devuelve el inventario a como estaba">Anular</button>
              </div>
            </td>
          </tr>
        </tbody>
      </table>
    </div>
  </div>
  `,
  styles: [`
    .idoc-list { min-width: 780px; }
    .idoc-lines { min-width: 720px; }
    .idoc-lines select.lot { min-width: 240px; }
    .idoc-muted { color: #4b5878; }
    .idoc-err { margin: 0.75rem 0 0; }
    .idoc-reasons { display: grid; grid-template-columns: repeat(auto-fit, minmax(300px, 1fr)); gap: 1.25rem; }
    .idoc-reasons h4 { margin: 0 0 0.5rem; font-size: 1rem; }
    .idoc-reasons ul { list-style: none; padding: 0; margin: 0 0 0.75rem; }
    .idoc-reasons li { display: flex; justify-content: space-between; align-items: center; gap: 0.5rem; padding: 0.5rem 0; border-bottom: 1px solid #eef1f6; font-size: 0.92rem; }
    .idoc-reasons li.off .n { color: #9aa3b5; }
    .idoc-reasons .btns { display: flex; gap: 0.3rem; white-space: nowrap; }
  `],
})
export class InventoryDocsComponent implements OnInit {
  /** Abre el formulario con un ítem (desde «Salida» del Kardex). */
  @Input() start: { type: DocType; itemType: ItemType; itemId: string } | null = null;

  private readonly api = inject(InventoryDocumentsService);
  private readonly http = inject(HttpClient);
  private readonly materials = inject(MaterialService);
  private readonly pdf = inject(DocumentsService);
  private readonly lotsApi = inject(LotsService);
  private readonly alerts = inject(StockAlertsService);
  private readonly bm = inject(BusinessModulesService);

  readonly views = [{ key: 'all', label: 'Todos' }, { key: 'OUT', label: 'Salidas' }, { key: 'IN', label: 'Entradas' }, { key: 'VOIDED', label: 'Anulados' }];
  readonly docTypes: DocType[] = ['OUT', 'IN'];
  readonly today = todayLocal();
  view = 'all';
  docs: InventoryDoc[] = [];
  reasons: InventoryReason[] = [];
  loading = false;
  error = '';
  isAdmin = false;
  canOperate = false;
  showReasons = false;

  draftType: DocType | null = null;
  reasonId = '';
  date = todayLocal();
  notes = '';
  query = '';
  lines: DraftLine[] = [];
  items: StockItem[] = [];
  saving = false;
  formError = '';

  get lotsOn(): boolean { return this.bm.isOn('lots'); }

  ngOnInit(): void {
    const token = sessionStorage.getItem('token') || sessionStorage.getItem('authToken');
    const role = (token ? decodeJwtPayload(token)?.rol : '') || sessionStorage.getItem('user_rol') || '';
    this.isAdmin = ['adminInout', 'admin'].includes(role);
    this.canOperate = this.isAdmin || ['operatorInout', 'operator'].includes(role);
    this.loadReasons();
    this.load();
    if (this.start) {
      const s = this.start;
      this.openForm(s.type, () => {
        const it = this.items.find((x) => x.type === s.itemType && x.id === s.itemId);
        if (it) this.add(it);
      });
    }
  }

  // ── Lista ──
  setView(v: string): void { this.view = v; this.load(); }

  load(): void {
    this.loading = true;
    this.error = '';
    const f = this.view === 'VOIDED' ? { status: 'VOIDED' } : this.view === 'all' ? {} : { type: this.view, status: 'ACTIVE' };
    this.api.list(f).subscribe({
      next: (d) => { this.docs = d; this.loading = false; },
      error: (e) => { this.loading = false; this.error = e?.error?.message || 'No se pudieron cargar los documentos.'; },
    });
  }

  loadReasons(): void {
    this.api.reasons(true).subscribe({ next: (r) => (this.reasons = r), error: () => {} });
  }

  reasonsOf(t: DocType): InventoryReason[] { return this.reasons.filter((r) => r.type === t && r.active); }
  allReasonsOf(t: DocType): InventoryReason[] { return this.reasons.filter((r) => r.type === t); }

  // ── Formulario ──
  openForm(type: DocType, then?: () => void): void {
    this.showReasons = false;
    this.draftType = type;
    this.reasonId = '';
    this.date = todayLocal();
    this.notes = '';
    this.query = '';
    this.lines = [];
    this.formError = '';
    this.loadItems(then);
  }

  closeForm(): void { this.draftType = null; this.lines = []; }

  get isExpiry(): boolean {
    return this.draftType === 'OUT' && this.reasons.find((r) => r.id === this.reasonId)?.kind === 'EXPIRY';
  }

  onReason(): void {
    // Con la baja por vencimiento, el lote elegido debe ser un vencido
    if (this.isExpiry) for (const l of this.lines) if (l.lotId && !l.lots.find((o) => o.id === l.lotId)?.expired) l.lotId = '';
  }

  private loadItems(then?: () => void): void {
    if (this.items.length) { then?.(); return; }
    const products$ = this.http.get<any>(`${environment.apiUrl}/products`, { params: { limit: '5000' } }).pipe(
      map((r) => (r?.data || r || []) as any[]), catchError(() => of([])));
    forkJoin([
      this.materials.getAllMaterials().pipe(map((r) => r.data || []), catchError(() => of([]))),
      this.materials.getTransformedMaterials().pipe(catchError(() => of([]))),
      products$,
    ]).subscribe(([mats, comps, prods]) => {
      this.items = [
        ...mats.map((m: any) => ({ type: 'material' as ItemType, id: m.id, code: m.strCode || '', name: m.name, unit: m.measurementUnit || '', stock: Number(m.currentStock) || 0, cost: Number(m.price) || 0 })),
        ...comps.map((m: any) => ({ type: 'composite' as ItemType, id: m.strId, code: m.strCode || '', name: m.strName, unit: m.strUnitMeasure || '', stock: Number(m.ingQuantity) || 0, cost: Number(m.fltPrice) || 0 })),
        ...prods.map((p: any) => ({ type: 'product' as ItemType, id: p.strId, code: p.strCode || '', name: p.strName, unit: p.strMeasurementUnit || '', stock: Number(p.ingQuantity) || 0, cost: Number(p.fltCost) || 0 })),
      ];
      then?.();
    });
  }

  get results(): StockItem[] {
    const q = this.query.trim().toLowerCase();
    if (!q) return [];
    const taken = new Set(this.lines.map((l) => `${l.item.type}:${l.item.id}`));
    return this.items
      .filter((i) => !taken.has(`${i.type}:${i.id}`) && (i.name.toLowerCase().includes(q) || i.code.toLowerCase().includes(q)))
      .filter((i) => this.draftType === 'IN' || i.stock > 0)
      .slice(0, 8);
  }

  addFirst(e: Event): void {
    e.preventDefault();
    const first = this.results[0];
    if (first) this.add(first);
  }

  add(it: StockItem): void {
    const line: DraftLine = { item: it, quantity: null, unitCost: this.draftType === 'IN' ? Math.round(it.cost) : null, lotId: '', lots: [] };
    this.lines.push(line);
    this.query = '';
    if (this.draftType === 'OUT' && it.type === 'material' && this.lotsOn) {
      this.lotsApi.options(it.id, 1).subscribe({ next: (o) => (line.lots = o.lots), error: () => {} });
    }
  }

  lotChoices(l: DraftLine): MaterialLot[] {
    return this.isExpiry ? l.lots.filter((o) => o.expired) : l.lots;
  }
  lotName(o: MaterialLot): string {
    return `${lotLabel(o)}${o.code && o.expiration ? ' (vence ' + formatLotDate(o.expiration) + ')' : ''}`;
  }

  lineTotal(l: DraftLine): number {
    const cost = this.draftType === 'IN' ? Number(l.unitCost) || 0 : l.item.cost;
    return (Number(l.quantity) || 0) * cost;
  }
  get draftTotal(): number { return this.lines.reduce((s, l) => s + this.lineTotal(l), 0); }

  save(): void {
    this.formError = '';
    if (!this.reasonId) { this.formError = 'Elige el motivo.'; return; }
    for (const l of this.lines) {
      const q = Number(l.quantity);
      if (!q || q <= 0) { this.formError = `Escribe la cantidad de ${l.item.name}.`; return; }
      if (this.draftType === 'OUT' && q > l.item.stock) { this.formError = `${l.item.name}: hay ${l.item.stock} y quieres sacar ${q}.`; return; }
    }
    this.saving = true;
    this.api.create({
      type: this.draftType!,
      reasonId: this.reasonId,
      date: this.date,
      notes: this.notes.trim() || undefined,
      lines: this.lines.map((l) => ({
        itemType: l.item.type, itemId: l.item.id, quantity: Number(l.quantity),
        ...(this.draftType === 'IN' && l.unitCost !== null && l.unitCost !== undefined && `${l.unitCost}` !== '' ? { unitCost: Number(l.unitCost) } : {}),
        ...(l.lotId ? { lotId: l.lotId } : {}),
      })),
    }).subscribe({
      next: (doc) => {
        this.saving = false;
        this.closeForm();
        this.items = [];
        this.alerts.refreshAlerts();
        this.load();
        Swal.fire({
          customClass: { popup: 'io-swal' },
          icon: 'success',
          title: `${doc.type === 'IN' ? 'Entrada' : 'Salida'} ${doc.code} registrada`,
          html: `${doc.lines.length} ítem(s) · ${esc(doc.reasonName)} · ${this.money(doc.total)} al costo.`,
          showCancelButton: true,
          confirmButtonText: '📄 Comprobante',
          cancelButtonText: 'Cerrar',
        }).then((r) => { if (r.isConfirmed) this.printFull(doc); });
      },
      error: (e) => { this.saving = false; this.formError = e?.error?.message || 'No se pudo registrar el documento.'; },
    });
  }

  // ── Comprobante y anulación ──
  print(d: InventoryDoc): void {
    this.api.detail(d.id).subscribe({ next: (full) => this.printFull(full), error: () => Swal.fire('Error', 'No se pudo abrir el documento.', 'error') });
  }

  private printFull(d: InventoryDoc): void {
    this.pdf.generateInventoryDocument({
      code: d.code, type: d.type, date: d.date, reasonName: d.reasonName, createdBy: d.createdBy, notes: d.notes,
      status: d.status, voidReason: d.voidReason, voidedAt: d.voidedAt, total: d.total,
      lines: d.lines.map((l) => ({ ...l, unit: this.unitText(l.unit || '') })),
    });
  }

  async voidDoc(d: InventoryDoc): Promise<void> {
    const { value: reason } = await Swal.fire({
      customClass: { popup: 'io-swal io-swal-danger' },
      title: `Anular ${d.code}`,
      html: d.type === 'OUT'
        ? 'Las unidades vuelven al inventario (y a sus lotes).'
        : 'Las unidades salen del inventario: debe haber existencias suficientes.',
      input: 'text',
      inputLabel: '¿Por qué se anula?',
      inputAttributes: { maxlength: '255' },
      showCancelButton: true,
      confirmButtonText: 'Anular',
      cancelButtonText: 'Volver',
      inputValidator: (v) => (!v || v.trim().length < 3 ? 'Escribe el motivo de la anulación.' : null),
    });
    if (!reason) return;
    this.api.void(d.id, reason.trim()).subscribe({
      next: (doc) => {
        this.items = [];
        this.alerts.refreshAlerts();
        this.load();
        Swal.fire({ customClass: { popup: 'io-swal' }, icon: 'success', title: `${doc.code} anulado`, timer: 1600, showConfirmButton: false });
      },
      error: (e) => Swal.fire('No se pudo anular', e?.error?.message || 'Intenta de nuevo.', 'error'),
    });
  }

  // ── Motivos ──
  openReasons(): void { this.draftType = null; this.showReasons = true; this.loadReasons(); }

  async addReason(type: DocType): Promise<void> {
    const { value } = await Swal.fire({
      customClass: { popup: 'io-swal' },
      title: type === 'OUT' ? 'Nuevo motivo de salida' : 'Nuevo motivo de entrada',
      input: 'text', inputAttributes: { maxlength: '60' }, showCancelButton: true,
      confirmButtonText: 'Crear', cancelButtonText: 'Cancelar',
      inputValidator: (v) => (!v || v.trim().length < 3 ? 'Mínimo 3 caracteres.' : null),
    });
    if (!value) return;
    this.api.createReason(type, value.trim()).subscribe({
      next: () => this.loadReasons(),
      error: (e) => Swal.fire('No se pudo crear', e?.error?.message || '', 'error'),
    });
  }

  async renameReason(r: InventoryReason): Promise<void> {
    const { value } = await Swal.fire({
      customClass: { popup: 'io-swal' },
      title: 'Renombrar motivo', input: 'text', inputValue: r.name, inputAttributes: { maxlength: '60' },
      showCancelButton: true, confirmButtonText: 'Guardar', cancelButtonText: 'Cancelar',
      inputValidator: (v) => (!v || v.trim().length < 3 ? 'Mínimo 3 caracteres.' : null),
    });
    if (!value || value.trim() === r.name) return;
    this.api.updateReason(r.id, { name: value.trim() }).subscribe({
      next: () => this.loadReasons(),
      error: (e) => Swal.fire('No se pudo renombrar', e?.error?.message || '', 'error'),
    });
  }

  toggleReason(r: InventoryReason): void {
    this.api.updateReason(r.id, { active: !r.active }).subscribe({ next: () => this.loadReasons(), error: () => {} });
  }

  // ── Formato ──
  typeLabel(t: ItemType): string { return TYPE_LABEL[t]; }
  unitText(u: string): string { return u ? unitLabel(u) : ''; }
  money(n: number): string { return `$ ${Math.round(Number(n) || 0).toLocaleString('es-CO')}`; }
}
