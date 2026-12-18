import { Injectable } from '@angular/core';
import { taxLabelFor } from './tax.service';
import { TenantBrandingService, drawPdfLogo } from './tenant-branding.service';
import { todayLocal } from '../utils/local-date';
import { firstValueFrom } from 'rxjs';
import { BillingProfile, BillingProfileService } from './billing-profile.service';
import type { PurchaseInvoice } from './payables.service';
import type { AppliedWithholding, WithholdingCertificate } from './withholdings.service';
import type { Supplier } from '../models/supplier.model';

/**
 * Servicio unificado de generación de documentos PDF para InOut.
 * Todos los documentos usan import dinámico de jsPDF para compatibilidad SSR.
 * 
 * Documentos disponibles:
 * - Factura de venta (desde pedido)
 * - Comprobante de compra
 * - Orden de pedido / Comanda
 * - Remisión / Nota de entrega
 * - Reporte de inventario valorizado
 * - Cotización
 * - Nota de ajuste de inventario
 * - Documento soporte (compra a quien no factura)
 * - Certificado de retenciones
 */
@Injectable({
  providedIn: 'root'
})
export class DocumentsService {

  private businessName = 'Mi Negocio';
  private businessNit = '';
  private businessAddress = '';
  private businessPhone = '';

  constructor(private branding: TenantBrandingService, private billing: BillingProfileService) {
    // Cargar datos del negocio desde sessionStorage si están disponibles
    if (typeof window !== 'undefined') {
      this.businessName = sessionStorage.getItem('user_displayName') || sessionStorage.getItem('user_name') || 'Mi Negocio';
    }
  }

  // ═══════════════════════════════════════════════════════
  // COMPROBANTE DE COMPRA
  // ═══════════════════════════════════════════════════════
  async generatePurchaseReceipt(data: {
    document: string;
    date: string;
    supplier: string;
    items: { materialName: string; materialCode: string; quantity: number; unitPrice: number; total: number }[];
    grandTotal: number;
  }): Promise<void> {
    const { default: jsPDF } = await import('jspdf');
    const { default: autoTable } = await import('jspdf-autotable');

    const doc = new jsPDF();
    const pageWidth = doc.internal.pageSize.getWidth();

    await this.drawHeader(doc, 'COMPROBANTE DE COMPRA', data.document);

    // Info
    let y = 55;
    doc.setFontSize(9);
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(55, 65, 81);
    doc.text(`Proveedor: ${data.supplier}`, 15, y);
    doc.text(`Fecha: ${this.formatDate(data.date)}`, pageWidth - 15, y, { align: 'right' });
    y += 6;
    doc.text(`Factura del proveedor: ${data.document}`, 15, y);

    // Table
    const tableData = data.items.map((item, i) => [
      (i + 1).toString(),
      item.materialCode,
      item.materialName,
      item.quantity.toString(),
      this.formatCurrency(item.unitPrice),
      this.formatCurrency(item.total)
    ]);

    autoTable(doc, {
      startY: y + 10,
      head: [['#', 'Código', 'Material', 'Cantidad', 'V. Unitario', 'Total']],
      body: tableData,
      ...this.getTableStyles(),
    });

    this.drawTotals(doc, [
      { label: 'Total Compra:', value: this.formatCurrency(data.grandTotal) }
    ]);

    this.drawFooter(doc);
    doc.save(`Compra_${data.document}.pdf`);
  }

  // ═══════════════════════════════════════════════════════
  // ORDEN DE PEDIDO / COMANDA
  // ═══════════════════════════════════════════════════════
  async generateOrderTicket(data: {
    orderCode: string;
    customerName: string;
    date: string;
    deliveryDate?: string;
    items: { productName: string; quantity: number; notes?: string }[];
    notes?: string;
    status: string;
  }): Promise<void> {
    const { default: jsPDF } = await import('jspdf');
    const { default: autoTable } = await import('jspdf-autotable');

    const doc = new jsPDF();
    const pageWidth = doc.internal.pageSize.getWidth();

    await this.drawHeader(doc, 'ORDEN DE PEDIDO', data.orderCode);

    let y = 55;
    doc.setFontSize(9);
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(55, 65, 81);
    doc.text(`Cliente: ${data.customerName}`, 15, y);
    doc.text(`Fecha: ${this.formatDate(data.date)}`, pageWidth - 15, y, { align: 'right' });
    y += 6;
    if (data.deliveryDate) {
      doc.text(`Fecha de entrega: ${this.formatDate(data.deliveryDate)}`, 15, y);
      y += 6;
    }
    doc.text(`Estado: ${data.status}`, 15, y);

    // Items table (simplified for kitchen/production)
    const tableData = data.items.map((item, i) => [
      (i + 1).toString(),
      item.productName,
      `x${item.quantity}`,
      item.notes || ''
    ]);

    autoTable(doc, {
      startY: y + 10,
      head: [['#', 'Producto', 'Cant.', 'Observaciones']],
      body: tableData,
      theme: 'grid',
      headStyles: { fillColor: [0, 102, 204], textColor: [255, 255, 255], fontStyle: 'bold', fontSize: 10 },
      bodyStyles: { fontSize: 10, cellPadding: 4 },
      columnStyles: {
        0: { halign: 'center', cellWidth: 15 },
        2: { halign: 'center', cellWidth: 25, fontStyle: 'bold' },
      },
      margin: { left: 15, right: 15 }
    });

    // Notes
    if (data.notes) {
      const finalY = (doc as any).lastAutoTable.finalY + 10;
      doc.setFontSize(9);
      doc.setFont('helvetica', 'bold');
      doc.text('Notas:', 15, finalY);
      doc.setFont('helvetica', 'normal');
      const splitNotes = doc.splitTextToSize(data.notes, pageWidth - 30);
      doc.text(splitNotes, 15, finalY + 6);
    }

    this.drawFooter(doc);
    doc.save(`Pedido_${data.orderCode}.pdf`);
  }

  // ═══════════════════════════════════════════════════════
  // REMISIÓN / NOTA DE ENTREGA
  // ═══════════════════════════════════════════════════════
  async generateDeliveryNote(data: {
    orderCode: string;
    customerName: string;
    date: string;
    items: { productName: string; quantity: number; unitPrice: number; subtotal: number }[];
    subtotal: number;
    tax: number;
    total: number;
  }): Promise<void> {
    const { default: jsPDF } = await import('jspdf');
    const { default: autoTable } = await import('jspdf-autotable');

    const doc = new jsPDF();
    const pageWidth = doc.internal.pageSize.getWidth();

    await this.drawHeader(doc, 'REMISIÓN', data.orderCode);

    let y = 55;
    doc.setFontSize(9);
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(55, 65, 81);
    doc.text(`Cliente: ${data.customerName}`, 15, y);
    doc.text(`Fecha despacho: ${this.formatDate(data.date)}`, pageWidth - 15, y, { align: 'right' });

    const tableData = data.items.map((item, i) => [
      (i + 1).toString(),
      item.productName,
      item.quantity.toString(),
      this.formatCurrency(item.unitPrice),
      this.formatCurrency(item.subtotal)
    ]);

    autoTable(doc, {
      startY: y + 10,
      head: [['#', 'Producto', 'Cantidad', 'Precio Unit.', 'Subtotal']],
      body: tableData,
      ...this.getTableStyles(),
    });

    this.drawTotals(doc, [
      { label: 'Subtotal:', value: this.formatCurrency(data.subtotal) },
      { label: taxLabelFor(data.subtotal, data.tax) + ':', value: this.formatCurrency(data.tax) },
      { label: 'TOTAL:', value: this.formatCurrency(data.total), bold: true },
    ]);

    // Signature lines
    const sigY = doc.internal.pageSize.getHeight() - 40;
    doc.setDrawColor(0, 0, 0);
    doc.line(15, sigY, 85, sigY);
    doc.line(pageWidth - 85, sigY, pageWidth - 15, sigY);
    doc.setFontSize(8);
    doc.text('Entregado por', 50, sigY + 5, { align: 'center' });
    doc.text('Recibido por', pageWidth - 50, sigY + 5, { align: 'center' });

    this.drawFooter(doc);
    doc.save(`Remision_${data.orderCode}.pdf`);
  }

  // ═══════════════════════════════════════════════════════
  // COTIZACIÓN
  // ═══════════════════════════════════════════════════════
  async generateQuote(data: {
    quoteNumber: string;
    customerName: string;
    date: string;
    validUntil: string;
    items: { productName: string; quantity: number; unitPrice: number; subtotal: number }[];
    subtotal: number;
    tax: number;
    discount: number;
    total: number;
    notes?: string;
  }): Promise<void> {
    const { default: jsPDF } = await import('jspdf');
    const { default: autoTable } = await import('jspdf-autotable');

    const doc = new jsPDF();
    const pageWidth = doc.internal.pageSize.getWidth();

    await this.drawHeader(doc, 'COTIZACIÓN', data.quoteNumber);

    let y = 55;
    doc.setFontSize(9);
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(55, 65, 81);
    doc.text(`Cliente: ${data.customerName}`, 15, y);
    doc.text(`Fecha: ${this.formatDate(data.date)}`, pageWidth - 15, y, { align: 'right' });
    y += 6;
    doc.text(`Válida hasta: ${this.formatDate(data.validUntil)}`, 15, y);

    const tableData = data.items.map((item, i) => [
      (i + 1).toString(),
      item.productName,
      item.quantity.toString(),
      this.formatCurrency(item.unitPrice),
      this.formatCurrency(item.subtotal)
    ]);

    autoTable(doc, {
      startY: y + 10,
      head: [['#', 'Producto', 'Cantidad', 'Precio Unit.', 'Subtotal']],
      body: tableData,
      ...this.getTableStyles(),
    });

    const totals = [
      { label: 'Subtotal:', value: this.formatCurrency(data.subtotal) },
      { label: taxLabelFor(data.subtotal, data.tax) + ':', value: this.formatCurrency(data.tax) },
    ];
    if (data.discount > 0) {
      totals.push({ label: 'Descuento:', value: `-${this.formatCurrency(data.discount)}` });
    }
    totals.push({ label: 'TOTAL:', value: this.formatCurrency(data.total), bold: true } as any);

    this.drawTotals(doc, totals);

    if (data.notes) {
      const finalY = (doc as any).lastAutoTable.finalY + 55;
      doc.setFontSize(8);
      doc.setFont('helvetica', 'italic');
      doc.setTextColor(107, 114, 128);
      doc.text('Condiciones: ' + data.notes, 15, finalY);
    }

    this.drawFooter(doc);
    doc.save(`Cotizacion_${data.quoteNumber}.pdf`);
  }

  // ═══════════════════════════════════════════════════════
  // REPORTE DE INVENTARIO VALORIZADO
  // ═══════════════════════════════════════════════════════
  async generateInventoryReport(data: {
    date: string;
    items: { code: string; name: string; category: string; stock: number; unit: string; unitPrice: number; totalValue: number }[];
    totalValue: number;
    totalItems: number;
  }): Promise<void> {
    const { default: jsPDF } = await import('jspdf');
    const { default: autoTable } = await import('jspdf-autotable');

    const doc = new jsPDF('landscape');
    const pageWidth = doc.internal.pageSize.getWidth();

    // Header for landscape
    doc.setFillColor(0, 102, 204);
    doc.rect(0, 0, pageWidth, 30, 'F');
    doc.setTextColor(255, 255, 255);
    doc.setFontSize(16);
    doc.setFont('helvetica', 'bold');
    doc.text('REPORTE DE INVENTARIO VALORIZADO', 15, 15);
    doc.setFontSize(9);
    doc.setFont('helvetica', 'normal');
    doc.text(`Fecha de corte: ${this.formatDate(data.date)}`, 15, 23);
    const logoWidth = drawPdfLogo(doc, await this.branding.getPdfLogo(), pageWidth - 15, 3, 24);
    doc.setTextColor(255, 255, 255);
    doc.text(`${this.businessName}`, pageWidth - 15 - logoWidth, 15, { align: 'right' });
    doc.text(`Total items: ${data.totalItems} | Valor total: ${this.formatCurrency(data.totalValue)}`, pageWidth - 15 - logoWidth, 23, { align: 'right' });

    const tableData = data.items.map((item, i) => [
      (i + 1).toString(),
      item.code,
      item.name,
      item.category || '-',
      `${item.stock} ${item.unit}`,
      this.formatCurrency(item.unitPrice),
      this.formatCurrency(item.totalValue)
    ]);

    autoTable(doc, {
      startY: 35,
      head: [['#', 'Código', 'Nombre', 'Categoría', 'Stock', 'Valor Unit.', 'Valor Total']],
      body: tableData,
      theme: 'striped',
      headStyles: { fillColor: [0, 102, 204], textColor: [255, 255, 255], fontSize: 8 },
      bodyStyles: { fontSize: 7.5 },
      columnStyles: {
        0: { halign: 'center', cellWidth: 12 },
        5: { halign: 'right' },
        6: { halign: 'right', fontStyle: 'bold' },
      },
      margin: { left: 10, right: 10 }
    });

    // Footer with total
    const finalY = (doc as any).lastAutoTable.finalY + 8;
    doc.setFontSize(10);
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(0, 102, 204);
    doc.text(`VALOR TOTAL DEL INVENTARIO: ${this.formatCurrency(data.totalValue)}`, pageWidth - 10, finalY, { align: 'right' });

    doc.setFontSize(7);
    doc.setTextColor(156, 163, 175);
    doc.text(`Generado: ${new Date().toLocaleString('es-CO')} | InOut by CycloNet`, pageWidth / 2, doc.internal.pageSize.getHeight() - 8, { align: 'center' });

    doc.save(`Inventario_Valorizado_${data.date}.pdf`);
  }

  // ═══════════════════════════════════════════════════════
  // NOTA DE AJUSTE DE INVENTARIO
  // ═══════════════════════════════════════════════════════
  async generateAdjustmentNote(data: {
    adjustmentCode: string;
    date: string;
    reason: string;
    items: { code: string; name: string; previousStock: number; newStock: number; difference: number; unit: string }[];
    authorizedBy: string;
    notes?: string;
  }): Promise<void> {
    const { default: jsPDF } = await import('jspdf');
    const { default: autoTable } = await import('jspdf-autotable');

    const doc = new jsPDF();
    const pageWidth = doc.internal.pageSize.getWidth();

    await this.drawHeader(doc, 'NOTA DE AJUSTE DE INVENTARIO', data.adjustmentCode);

    let y = 55;
    doc.setFontSize(9);
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(55, 65, 81);
    doc.text(`Fecha: ${this.formatDate(data.date)}`, 15, y);
    doc.text(`Autorizado por: ${data.authorizedBy}`, pageWidth - 15, y, { align: 'right' });
    y += 6;
    doc.text(`Motivo: ${data.reason}`, 15, y);

    const tableData = data.items.map((item, i) => [
      (i + 1).toString(),
      item.code,
      item.name,
      `${item.previousStock} ${item.unit}`,
      `${item.newStock} ${item.unit}`,
      `${item.difference > 0 ? '+' : ''}${item.difference} ${item.unit}`
    ]);

    autoTable(doc, {
      startY: y + 10,
      head: [['#', 'Código', 'Material', 'Stock Anterior', 'Stock Nuevo', 'Diferencia']],
      body: tableData,
      theme: 'striped',
      headStyles: { fillColor: [0, 102, 204], textColor: [255, 255, 255], fontStyle: 'bold', fontSize: 9 },
      bodyStyles: { fontSize: 9 },
      columnStyles: {
        0: { halign: 'center', cellWidth: 12 },
        3: { halign: 'center' },
        4: { halign: 'center' },
        5: { halign: 'center', fontStyle: 'bold' },
      },
      margin: { left: 15, right: 15 }
    });

    if (data.notes) {
      const finalY = (doc as any).lastAutoTable.finalY + 10;
      doc.setFontSize(9);
      doc.setFont('helvetica', 'bold');
      doc.text('Observaciones:', 15, finalY);
      doc.setFont('helvetica', 'normal');
      doc.text(data.notes, 15, finalY + 6);
    }

    // Signature
    const sigY = doc.internal.pageSize.getHeight() - 35;
    doc.setDrawColor(0, 0, 0);
    doc.line(15, sigY, 95, sigY);
    doc.setFontSize(8);
    doc.text('Firma del responsable', 55, sigY + 5, { align: 'center' });

    this.drawFooter(doc);
    doc.save(`Ajuste_${data.adjustmentCode}.pdf`);
  }

  /** Comprobante de una entrada o salida de inventario (ENT-00001 / SAL-00001). */
  async generateInventoryDocument(d: {
    code: string; type: 'IN' | 'OUT'; date: string; reasonName: string; createdBy?: string | null; notes?: string | null;
    status: string; voidReason?: string | null; voidedAt?: string | null; total: number;
    lines: { code: string | null; name: string; unit: string | null; quantity: number; unitCost: number; total: number; lots?: { code: string | null; expiration: string | null; quantity: number }[] }[];
  }): Promise<void> {
    const { default: jsPDF } = await import('jspdf');
    const { default: autoTable } = await import('jspdf-autotable');
    const doc = new jsPDF();
    const pageWidth = doc.internal.pageSize.getWidth();
    await this.drawHeader(doc, d.type === 'IN' ? 'ENTRADA DE INVENTARIO' : 'SALIDA DE INVENTARIO', d.code);

    let y = 55;
    doc.setFontSize(9);
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(55, 65, 81);
    doc.text(`Motivo: ${d.reasonName}`, 15, y);
    doc.text(`Fecha: ${this.formatDate(d.date)}`, pageWidth - 15, y, { align: 'right' });
    y += 6;
    if (d.createdBy) doc.text(`Registrado por: ${d.createdBy}`, 15, y);
    if (d.status === 'VOIDED') {
      doc.setTextColor(185, 28, 28);
      doc.setFont('helvetica', 'bold');
      doc.text('ANULADO', pageWidth - 15, y, { align: 'right' });
      doc.setFont('helvetica', 'normal');
      doc.setTextColor(55, 65, 81);
      if (d.voidReason) { y += 6; doc.text(`Anulado: ${d.voidReason}`, 15, y); }
    }

    const lotText = (l: { code: string | null; expiration: string | null; quantity: number }[] | undefined) =>
      (l || []).filter((x) => x.code || x.expiration)
        .map((x) => `${x.code || 'sin N°'}${x.expiration ? ' (vence ' + this.formatDate(x.expiration) + ')' : ''}${l!.length > 1 ? ': ' + x.quantity : ''}`).join(', ') || '—';
    autoTable(doc, {
      startY: y + 8,
      head: [['#', 'Código', 'Ítem', 'Lote', 'Cantidad', 'Costo unit.', 'Total']],
      body: d.lines.map((l, i) => [
        String(i + 1), l.code || '—', l.name, lotText(l.lots), `${l.quantity} ${l.unit || ''}`.trim(),
        this.formatCurrency(l.unitCost), this.formatCurrency(l.total),
      ]),
      ...this.getTableStyles(),
    });
    this.drawTotals(doc, [{ label: 'Total al costo:', value: this.formatCurrency(d.total) }]);

    if (d.notes) {
      const finalY = (doc as any).lastAutoTable.finalY + 22;
      doc.setFontSize(9);
      doc.setFont('helvetica', 'bold');
      doc.text('Observaciones:', 15, finalY);
      doc.setFont('helvetica', 'normal');
      doc.text(doc.splitTextToSize(d.notes, pageWidth - 30), 15, finalY + 6);
    }
    const sigY = doc.internal.pageSize.getHeight() - 35;
    doc.setDrawColor(0, 0, 0);
    doc.line(15, sigY, 95, sigY);
    doc.line(pageWidth - 95, sigY, pageWidth - 15, sigY);
    doc.setFontSize(8);
    doc.text('Elaboró', 55, sigY + 5, { align: 'center' });
    doc.text('Autorizó', pageWidth - 55, sigY + 5, { align: 'center' });
    this.drawFooter(doc);
    doc.save(`${d.type === 'IN' ? 'Entrada' : 'Salida'}_${d.code}.pdf`);
  }

  // ═══════════════════════════════════════════════════════
  // HELPERS COMPARTIDOS
  // ═══════════════════════════════════════════════════════

  // ═══════════════════════════════════════════════════════
  // PLAN DE PRODUCCIÓN / VENTA DEL PERÍODO
  // ═══════════════════════════════════════════════════════
  async generateProductionPlan(data: {
    periodName: string;
    filterSummary?: string;
    rows: {
      type: string; name: string; code: string; category: string; unit: string;
      stock: number; unitPrice: number; plannedUnits: number; plannedValue: number;
    }[];
  }): Promise<void> {
    const { default: jsPDF } = await import('jspdf');
    const { default: autoTable } = await import('jspdf-autotable');

    // Horizontal: la tabla tiene muchas columnas
    const doc = new jsPDF({ orientation: 'landscape' });
    const pageWidth = doc.internal.pageSize.getWidth();

    await this.drawHeader(doc, 'PLAN DE PRODUCCIÓN Y VENTA', data.periodName);

    const totalUnits = data.rows.reduce((sum, r) => sum + (r.plannedUnits || 0), 0);
    const totalValue = data.rows.reduce((sum, r) => sum + (r.plannedValue || 0), 0);
    const planned = data.rows.filter((r) => r.plannedUnits > 0).length;

    let y = 50;
    doc.setFontSize(9);
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(55, 65, 81);
    doc.text(`Período: ${data.periodName}`, 15, y);
    doc.text(`Ítems con plan: ${planned} de ${data.rows.length}`, pageWidth - 15, y, { align: 'right' });
    if (data.filterSummary) {
      y += 6;
      doc.setTextColor(107, 114, 128);
      doc.text(`Filtros: ${data.filterSummary}`, 15, y);
    }

    autoTable(doc, {
      startY: y + 6,
      head: [['#', 'Tipo', 'Código', 'Ítem', 'Categoría', 'Unidad', 'Stock', 'Precio', 'Unid. / mes', 'Valor planeado']],
      body: data.rows.map((r, i) => [
        (i + 1).toString(),
        r.type,
        r.code || '-',
        r.name,
        r.category || '-',
        r.unit || '-',
        this.formatNumber(r.stock),
        this.formatCurrency(r.unitPrice),
        this.formatNumber(r.plannedUnits),
        this.formatCurrency(r.plannedValue),
      ]),
      ...this.getTableStyles(),
      columnStyles: {
        0: { cellWidth: 10, halign: 'center' },
        6: { halign: 'right' },
        7: { halign: 'right' },
        8: { halign: 'right', fontStyle: 'bold' },
        9: { halign: 'right' },
      },
    });

    this.drawTotals(doc, [
      { label: 'Unidades planeadas:', value: this.formatNumber(totalUnits) },
      { label: 'Valor planeado / mes:', value: this.formatCurrency(totalValue), bold: true },
    ]);

    this.drawFooter(doc);
    const safeName = (data.periodName || 'periodo').replace(/[^A-Za-z0-9_-]+/g, '_');
    doc.save(`Plan_Produccion_${safeName}.pdf`);
  }

  // ═══════════════════════════════════════════════════════
  // ESTADO DE CUENTA DE CLIENTE (cartera)
  // ═══════════════════════════════════════════════════════
  async generateAccountStatement(data: {
    customerName: string;
    credit?: { approvedLimit: number; available: number; termDays: number; outstanding: number; suspended?: boolean } | null;
    lateInterestMonthlyRate?: number;
    receivables: {
      documentCode: string; sourceType: string; issueDate: string; dueDate: string; amount: number;
      paidAmount: number; balance: number; interestPending: number; status: string; daysOverdue: number;
    }[];
    payments: { paymentDate: string; documentCode: string; method: string; reference?: string | null; amount: number; interestPortion: number; capitalPortion: number }[];
  }): Promise<void> {
    const { default: jsPDF } = await import('jspdf');
    const { default: autoTable } = await import('jspdf-autotable');

    const doc = new jsPDF();
    const today = todayLocal();
    await this.drawHeader(doc, 'ESTADO DE CUENTA', today);

    let y = 50;
    doc.setFontSize(10);
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(31, 41, 55);
    doc.text(`Cliente: ${data.customerName}`, 15, y);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    doc.setTextColor(55, 65, 81);
    if (data.credit && data.credit.approvedLimit > 0) {
      y += 6;
      doc.text(
        `Cupo: ${this.formatCurrency(data.credit.approvedLimit)} · Disponible: ${this.formatCurrency(data.credit.available)} · ` +
        `Condición de pago: ${data.credit.termDays} días${data.credit.suspended ? ' · CRÉDITO SUSPENDIDO' : ''}`,
        15, y,
      );
    }
    if (data.lateInterestMonthlyRate) {
      y += 6;
      doc.text(`Interés de mora: ${data.lateInterestMonthlyRate}% mensual sobre saldos vencidos.`, 15, y);
    }

    const statusText = (r: any) =>
      r.status === 'PAGADA' ? 'Pagada' : r.status === 'ANULADA' ? 'Anulada'
        : r.daysOverdue > 0 ? `Vencida ${r.daysOverdue} d` : r.status === 'PARCIAL' ? 'Abonada' : 'Pendiente';

    autoTable(doc, {
      startY: y + 8,
      head: [['Documento', 'Origen', 'Emisión', 'Vence', 'Valor', 'Abonado', 'Saldo', 'Interés', 'Estado']],
      body: data.receivables.map((r) => [
        r.documentCode,
        r.sourceType === 'SALE' ? 'Venta' : 'Pedido',
        this.formatDate(r.issueDate),
        this.formatDate(r.dueDate),
        this.formatCurrency(r.amount),
        this.formatCurrency(r.paidAmount),
        this.formatCurrency(r.balance),
        this.formatCurrency(r.interestPending),
        statusText(r),
      ]),
      ...this.getTableStyles(),
      columnStyles: { 4: { halign: 'right' }, 5: { halign: 'right' }, 6: { halign: 'right', fontStyle: 'bold' }, 7: { halign: 'right' } },
      styles: { fontSize: 7.5 },
    });

    const open = data.receivables.filter((r) => r.status === 'PENDIENTE' || r.status === 'PARCIAL');
    const capital = open.reduce((s, r) => s + r.balance, 0);
    const interest = open.reduce((s, r) => s + r.interestPending, 0);
    const overdue = open.filter((r) => r.daysOverdue > 0).reduce((s, r) => s + r.balance, 0);
    this.drawTotals(doc, [
      { label: 'Saldo capital:', value: this.formatCurrency(capital) },
      { label: 'De ello vencido:', value: this.formatCurrency(overdue) },
      { label: 'Intereses de mora:', value: this.formatCurrency(interest) },
      { label: 'Total a pagar:', value: this.formatCurrency(capital + interest), bold: true },
    ]);

    if (data.payments.length) {
      const startY = (doc as any).lastAutoTable.finalY + 45;
      doc.setFontSize(10);
      doc.setFont('helvetica', 'bold');
      doc.setTextColor(31, 41, 55);
      doc.text('Abonos recibidos', 15, startY - 4);
      autoTable(doc, {
        startY,
        head: [['Fecha', 'Documento', 'Medio', 'Referencia', 'A intereses', 'A capital', 'Valor']],
        body: data.payments.map((p) => [
          this.formatDate(p.paymentDate), p.documentCode, p.method, p.reference || '-',
          this.formatCurrency(p.interestPortion), this.formatCurrency(p.capitalPortion), this.formatCurrency(p.amount),
        ]),
        ...this.getTableStyles(),
        columnStyles: { 4: { halign: 'right' }, 5: { halign: 'right' }, 6: { halign: 'right', fontStyle: 'bold' } },
        styles: { fontSize: 7.5 },
      });
    }

    this.drawFooter(doc);
    const safe = (data.customerName || 'cliente').replace(/[^A-Za-z0-9_-]+/g, '_');
    doc.save(`Estado_de_cuenta_${safe}_${today}.pdf`);
  }

  // ═══════════════════════════════════════════════════════
  // DOCUMENTO SOPORTE (compra a quien no está obligado a facturar)
  // ═══════════════════════════════════════════════════════
  async generateSupportDocument(data: {
    invoice: PurchaseInvoice;
    supplier: Pick<Supplier, 'name' | 'documentType' | 'documentNumber' | 'address' | 'city' | 'contactPhone'>;
    lines: { name: string; code: string; quantity: number; unitPrice: number; total: number }[];
  }): Promise<void> {
    const { default: jsPDF } = await import('jspdf');
    const { default: autoTable } = await import('jspdf-autotable');
    const inv = data.invoice;
    const doc = new jsPDF();
    const code = inv.supportDocCode || inv.supplierInvoiceNumber;
    await this.drawHeader(doc, 'DOCUMENTO SOPORTE', code);

    const agent = await this.agent();
    const y = this.drawParties(doc, 'Adquiriente', agent, 'Vendedor no obligado a facturar', {
      name: data.supplier.name, id: this.docId(data.supplier.documentType, data.supplier.documentNumber),
      place: [data.supplier.address, data.supplier.city].filter(Boolean).join(' · '), extra: data.supplier.contactPhone || '',
    }, [
      `Fecha: ${this.formatDate(inv.date)}`,
      inv.supplierInvoiceNumber && inv.supplierInvoiceNumber !== code ? `Cuenta de cobro: ${inv.supplierInvoiceNumber}` : '',
      `Compra interna: ${inv.code}`,
    ]);

    autoTable(doc, {
      startY: y,
      head: [['#', 'Código', 'Descripción', 'Cantidad', 'V. Unitario', 'Total']],
      body: data.lines.map((l, i) => [String(i + 1), l.code || '-', l.name, this.formatNumber(l.quantity), this.formatCurrency(l.unitPrice), this.formatCurrency(l.total)]),
      ...this.getTableStyles(),
      columnStyles: { 0: { halign: 'center', cellWidth: 12 }, 3: { halign: 'right' }, 4: { halign: 'right' }, 5: { halign: 'right' } },
    });

    const withheld = Number(inv.withheldTotal) || 0;
    this.drawTotals(doc, [
      { label: 'Subtotal:', value: this.formatCurrency(inv.subtotal) },
      ...(inv.discount ? [{ label: 'Descuento:', value: '− ' + this.formatCurrency(inv.discount) }] : []),
      ...(inv.tax ? [{ label: 'IVA:', value: this.formatCurrency(inv.tax) }] : []),
      ...(inv.charges ? [{ label: 'Otros cargos:', value: this.formatCurrency(inv.charges) }] : []),
      { label: 'Total:', value: this.formatCurrency(inv.total) },
      ...(withheld ? [{ label: 'Retenciones:', value: '− ' + this.formatCurrency(withheld) }] : []),
      { label: 'Neto a pagar:', value: this.formatCurrency(inv.netTotal ?? inv.total - withheld), bold: true },
    ]);
    this.drawWithholdingDetail(doc, inv.withholdings || []);

    const pageHeight = doc.internal.pageSize.getHeight();
    doc.setFontSize(7.5);
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(107, 114, 128);
    doc.text(doc.splitTextToSize('Documento soporte en adquisiciones efectuadas a sujetos no obligados a expedir factura o documento equivalente '
      + '(art. 1.6.1.4.12 del Decreto 1625 de 2016). Generado por el adquiriente; su transmisión electrónica a la DIAN se hace por aparte.', 180), 15, pageHeight - 26);
    this.drawFooter(doc);
    doc.save(`Documento_soporte_${code}.pdf`);
  }

  // ═══════════════════════════════════════════════════════
  // CERTIFICADO DE RETENCIONES
  // ═══════════════════════════════════════════════════════
  async generateWithholdingCertificate(cert: WithholdingCertificate): Promise<void> {
    const { default: jsPDF } = await import('jspdf');
    const { default: autoTable } = await import('jspdf-autotable');
    const doc = new jsPDF();
    await this.drawHeader(doc, 'CERTIFICADO DE RETENCIONES', `${this.formatDate(cert.from)} a ${this.formatDate(cert.to)}`, 'Período: ');

    const agent = await this.agent();
    const s = cert.supplier;
    let y = this.drawParties(doc, 'Agente retenedor', agent, 'Retenido', {
      name: s.name, id: this.docId(s.documentType, s.documentNumber), place: [s.address, s.city].filter(Boolean).join(' · '), extra: '',
    }, [`Año gravable ${cert.to.slice(0, 4)}`, `Expedido: ${this.formatDate(todayLocal())}`]);

    autoTable(doc, {
      startY: y,
      head: [['Concepto', 'Código', 'Tarifa', 'Base', 'Retenido']],
      body: cert.byConcept.map((c) => [`${c.typeLabel} · ${c.name}`, c.dianCode || '-', `${this.formatRate(c.rate)} %`, this.formatCurrency(c.base), this.formatCurrency(c.amount)]),
      ...this.getTableStyles(),
      columnStyles: { 0: { halign: 'left' }, 2: { halign: 'right' }, 3: { halign: 'right' }, 4: { halign: 'right', fontStyle: 'bold' } },
    });
    this.drawTotals(doc, [{ label: 'Total retenido:', value: this.formatCurrency(cert.total), bold: true }]);

    y = (doc as any).lastAutoTable.finalY + 38;
    if (cert.documents.length) {
      doc.setFontSize(10);
      doc.setFont('helvetica', 'bold');
      doc.setTextColor(31, 41, 55);
      doc.text('Documentos del período', 15, y - 4);
      autoTable(doc, {
        startY: y,
        head: [['Fecha', 'Compra', 'Factura / documento', 'Retenido']],
        body: cert.documents.map((d) => [this.formatDate(d.date), d.code, d.supplierInvoiceNumber, this.formatCurrency(d.withheld)]),
        ...this.getTableStyles(),
        columnStyles: { 3: { halign: 'right' } },
        styles: { fontSize: 8 },
      });
    }

    const pageHeight = doc.internal.pageSize.getHeight();
    doc.setFontSize(7.5);
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(107, 114, 128);
    doc.text(doc.splitTextToSize('Valores retenidos, declarados y consignados por el agente retenedor. '
      + 'Certificado expedido sin firma autógrafa (art. 10 del Decreto 836 de 1991).', 180), 15, pageHeight - 24);
    this.drawFooter(doc);
    const safe = (s.name || 'proveedor').replace(/[^A-Za-z0-9_-]+/g, '_');
    doc.save(`Certificado_retenciones_${safe}_${cert.from}_${cert.to}.pdf`);
  }

  /** Datos del negocio (los de «Datos de facturación»); null si no están o no se pueden leer. */
  private async agent(): Promise<BillingProfile | null> {
    try { const p = await firstValueFrom(this.billing.get()); return p?.documentNumber ? p : null; } catch { return null; }
  }

  private docId(type: string | null | undefined, num: string | null | undefined, dv?: number | null): string {
    if (!num) return 'Sin documento registrado';
    return `${type || 'Doc.'} ${num}${dv !== null && dv !== undefined ? '-' + dv : ''}`;
  }

  /** Dos recuadros (negocio y la otra parte) y una línea de datos; devuelve dónde sigue la página. */
  private drawParties(
    doc: any, leftTitle: string, agent: BillingProfile | null, rightTitle: string,
    other: { name: string; id: string; place: string; extra: string }, info: string[],
  ): number {
    const pageWidth = doc.internal.pageSize.getWidth();
    const w = (pageWidth - 36) / 2;
    const name = agent ? (agent.businessName || `${agent.firstNames} ${agent.lastNames}`.trim()) : this.businessName;
    const left = {
      name,
      id: agent ? this.docId(agent.documentType, agent.documentNumber, agent.documentType === 'NIT' ? agent.checkDigit : null) : 'Completa «Datos de facturación» en Configuración',
      place: agent ? [agent.address, agent.city].filter(Boolean).join(' · ') : '',
      extra: agent?.phone || '',
    };
    const box = (x: number, title: string, p: typeof left) => {
      doc.setDrawColor(229, 231, 235);
      doc.setFillColor(248, 249, 250);
      doc.roundedRect(x, 48, w, 30, 3, 3, 'FD');
      doc.setFontSize(7.5); doc.setFont('helvetica', 'bold'); doc.setTextColor(0, 102, 204);
      doc.text(title.toUpperCase(), x + 4, 54);
      doc.setFontSize(9.5); doc.setTextColor(31, 41, 55);
      doc.text(doc.splitTextToSize(p.name || '-', w - 8)[0], x + 4, 60);
      doc.setFontSize(8.5); doc.setFont('helvetica', 'normal'); doc.setTextColor(75, 85, 99);
      doc.text(p.id, x + 4, 66);
      if (p.place) doc.text(doc.splitTextToSize(p.place, w - 8)[0], x + 4, 71);
      if (p.extra) doc.text(p.extra, x + 4, 76);
    };
    box(15, leftTitle, left);
    box(21 + w, rightTitle, other);
    doc.setFontSize(9); doc.setFont('helvetica', 'normal'); doc.setTextColor(55, 65, 81);
    doc.text(info.filter(Boolean).join('   ·   '), 15, 86);
    return 92;
  }

  /** Detalle de las retenciones bajo los totales del documento. */
  private drawWithholdingDetail(doc: any, rows: AppliedWithholding[]): void {
    if (!rows.length) return;
    let y = (doc as any).lastAutoTable.finalY + 10;
    doc.setFontSize(8.5); doc.setFont('helvetica', 'bold'); doc.setTextColor(31, 41, 55);
    doc.text('Retenciones practicadas', 15, y + 4);
    doc.setFont('helvetica', 'normal'); doc.setTextColor(75, 85, 99);
    for (const w of rows) {
      y += 6;
      doc.text(`${w.name}${w.dianCode ? ' (' + w.dianCode + ')' : ''}: ${this.formatRate(w.rate)} % de ${this.formatCurrency(w.base)} = ${this.formatCurrency(w.amount)}`, 15, y + 4);
    }
  }

  /** Tarifas con hasta 4 decimales (ICA: 0,414 %). */
  private formatRate(value: number): string {
    return new Intl.NumberFormat('es-CO', { maximumFractionDigits: 4 }).format(value || 0);
  }

  private formatNumber(value: number): string {
    return new Intl.NumberFormat('es-CO', { maximumFractionDigits: 2 }).format(value || 0);
  }

  private async drawHeader(doc: any, title: string, code: string, prefix = 'N° '): Promise<void> {
    const pageWidth = doc.internal.pageSize.getWidth();

    doc.setFillColor(0, 102, 204);
    doc.rect(0, 0, pageWidth, 40, 'F');

    // Logo del negocio a la derecha; los datos se corren a su izquierda
    const logoWidth = drawPdfLogo(doc, await this.branding.getPdfLogo(), pageWidth - 15, 5, 30);
    const textRight = pageWidth - 15 - logoWidth;

    doc.setTextColor(255, 255, 255);
    doc.setFontSize(18);
    doc.setFont('helvetica', 'bold');
    doc.text(title, 15, 18);

    doc.setFontSize(10);
    doc.setFont('helvetica', 'normal');
    doc.text(`${prefix}${code}`, 15, 28);

    doc.setFontSize(9);
    doc.setTextColor(255, 255, 255);
    doc.text(this.businessName, textRight, 15, { align: 'right' });
    doc.text('InOut - Sistema de Gestión', textRight, 23, { align: 'right' });
    doc.text(`Generado: ${new Date().toLocaleDateString('es-CO')}`, textRight, 31, { align: 'right' });
  }

  private drawTotals(doc: any, rows: { label: string; value: string; bold?: boolean }[]): void {
    const pageWidth = doc.internal.pageSize.getWidth();
    const finalY = (doc as any).lastAutoTable.finalY + 10;
    const boxX = pageWidth - 90;
    const boxWidth = 75;

    doc.setDrawColor(229, 231, 235);
    doc.setFillColor(248, 249, 250);
    doc.roundedRect(boxX, finalY, boxWidth, 10 + rows.length * 12, 3, 3, 'FD');

    let yPos = finalY + 10;
    rows.forEach(row => {
      doc.setFontSize(row.bold ? 11 : 9);
      doc.setFont('helvetica', row.bold ? 'bold' : 'normal');
      doc.setTextColor(row.bold ? 0 : 107, row.bold ? 102 : 114, row.bold ? 204 : 128);
      doc.text(row.label, boxX + 5, yPos);
      doc.text(row.value, boxX + boxWidth - 5, yPos, { align: 'right' });
      yPos += 12;
    });
  }

  private drawFooter(doc: any): void {
    const pageWidth = doc.internal.pageSize.getWidth();
    const footerY = doc.internal.pageSize.getHeight() - 12;
    doc.setFontSize(7);
    doc.setTextColor(156, 163, 175);
    doc.setFont('helvetica', 'normal');
    doc.text('Documento generado por InOut | CycloNet S.A.S.', pageWidth / 2, footerY, { align: 'center' });
  }

  private getTableStyles(): any {
    return {
      theme: 'striped',
      headStyles: { fillColor: [0, 102, 204], textColor: [255, 255, 255], fontStyle: 'bold', fontSize: 9 },
      bodyStyles: { fontSize: 9, textColor: [55, 65, 81] },
      alternateRowStyles: { fillColor: [248, 249, 250] },
      columnStyles: { 0: { halign: 'center', cellWidth: 15 } },
      margin: { left: 15, right: 15 }
    };
  }

  private formatCurrency(amount: number): string {
    return new Intl.NumberFormat('es-CO', { style: 'currency', currency: 'COP', minimumFractionDigits: 0, maximumFractionDigits: 0 }).format(amount || 0);
  }

  private formatDate(dateStr: string): string {
    if (!dateStr) return '-';
    // Una fecha sin hora (2026-12-18) se lee como medianoche UTC: en Colombia quedaba el día anterior
    const d = /^\d{4}-\d{2}-\d{2}$/.test(dateStr) ? new Date(`${dateStr}T12:00:00`) : new Date(dateStr);
    return d.toLocaleDateString('es-CO', { day: '2-digit', month: 'short', year: 'numeric' });
  }
}
