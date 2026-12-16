import * as ExcelJS from 'exceljs';
import { NO_SELLER, SellerReport } from '../services/sellers.service';

const MONEY = '"$"#,##0';

/** Ventas y comisiones por vendedor del período, en Excel (para la nómina). */
export function buildSellersWorkbook(r: SellerReport, businessName = ''): ExcelJS.Workbook {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'InOut';
  const ws = wb.addWorksheet('Comisiones', { views: [{ state: 'frozen', ySplit: 4 }] });
  ws.getCell('A1').value = `${businessName ? businessName + ' · ' : ''}Ventas y comisiones por vendedor`;
  ws.getCell('A1').font = { bold: true, size: 14 };
  ws.getCell('A2').value = `Del ${r.from} al ${r.to}. Comisión sobre lo vendido sin IVA/INC; las anuladas no cuentan.`;
  ws.getCell('A2').font = { italic: true, color: { argb: 'FF6B7280' } };
  const head = ['Vendedor', 'Ventas', 'Vendido', 'Base comisión', '% comisión', 'Comisión', 'Meta', 'Avance meta', 'Unidades', 'A crédito', 'Anuladas'];
  const hr = ws.getRow(4);
  head.forEach((h, i) => { const c = hr.getCell(i + 1); c.value = h; c.font = { bold: true, color: { argb: 'FFFFFFFF' } }; c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0057B8' } }; });
  let n = 5;
  for (const x of r.rows) {
    const row = ws.getRow(n++);
    row.values = [x.sellerName, x.count, x.total, x.commissionBase ?? null, x.commissionPercent === null ? null : x.commissionPercent / 100,
      x.commission, x.goal, x.goalProgress === null ? null : x.goalProgress / 100, x.units, x.creditTotal, x.voidedCount];
    if (x.sellerId === NO_SELLER) row.font = { italic: true, color: { argb: 'FF6B7280' } };
  }
  const t = ws.getRow(n);
  t.values = ['Total', r.totals.count, r.totals.total, null, null, r.totals.commission, r.totals.goal, r.totals.goalProgress === null ? null : r.totals.goalProgress / 100, r.totals.units, null, r.totals.voidedCount];
  t.font = { bold: true };
  if (r.totals.goal) ws.getCell(`A${n + 1}`).value = 'La meta de la fila Total es la meta del negocio.';
  [3, 4, 6, 7, 10].forEach((c) => (ws.getColumn(c).numFmt = MONEY));
  [5, 8].forEach((c) => (ws.getColumn(c).numFmt = '0.0%'));
  ws.columns.forEach((c, i) => (c.width = i === 0 ? 28 : 14));
  return wb;
}

export async function downloadSellersXlsx(r: SellerReport, businessName = ''): Promise<void> {
  const buffer = await buildSellersWorkbook(r, businessName).xlsx.writeBuffer();
  const blob = new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `Comisiones_${r.from}_a_${r.to}.xlsx`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
