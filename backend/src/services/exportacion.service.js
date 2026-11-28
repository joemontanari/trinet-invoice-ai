import ExcelJS from 'exceljs';
import * as facturasRepo from '../repositories/facturas.repository.js';

// Columnas del archivo: encabezado, campo y formato de Excel.
const COLUMNAS = [
  ['N° factura', 'numero_factura', 16],
  ['Proveedor', 'proveedor', 32],
  ['Identificador fiscal', 'identificador_fiscal', 18],
  ['País', 'pais', 14],
  ['Rubro', 'rubro', 20],
  ['Logística', 'logistica', 10],
  ['Cliente', 'cliente', 30],
  ['RUT cliente', 'rut_cliente', 14],
  ['Referencia embarque', 'referencia_embarque', 18],
  ['Fecha emisión', 'fecha_emision', 13, 'dd-mm-yyyy'],
  ['Fecha carga', 'fecha_carga', 16, 'dd-mm-yyyy hh:mm'],
  ['Moneda', 'moneda', 8],
  ['Neto', 'neto', 14, '#,##0.00'],
  ['Impuesto', 'monto_impuesto', 14, '#,##0.00'],
  ['Total', 'total_declarado', 14, '#,##0.00'],
  ['Estado', 'estado', 14],
  ['N° invoice', 'numero_invoice', 16],
  ['Fecha invoice', 'fecha_invoice', 13, 'dd-mm-yyyy'],
  ['Margen %', 'margen', 10, '0.00'],
];

// Exporta el registro de facturas a Excel (.xlsx), respetando el filtro de estado del panel.
export async function exportarExcel({ estado }) {
  const filas = await facturasRepo.listarExportacion({ estado });
  const libro = new ExcelJS.Workbook();
  libro.creator = 'Trinet Invoice AI';
  const hoja = libro.addWorksheet('Facturas', { views: [{ state: 'frozen', ySplit: 1 }] });
  hoja.columns = COLUMNAS.map(([header, key, width, numFmt]) => ({ header, key, width, style: numFmt ? { numFmt } : {} }));
  for (const f of filas) {
    hoja.addRow({
      ...f,
      logistica: f.es_logistica ? 'Sí' : 'No',
      neto: Number(f.neto), monto_impuesto: Number(f.monto_impuesto), total_declarado: Number(f.total_declarado),
      margen: f.margen === null ? null : Number(f.margen),
    });
  }
  const encabezado = hoja.getRow(1);
  encabezado.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  encabezado.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1F3A68' } };
  hoja.autoFilter = { from: 'A1', to: { row: 1, column: COLUMNAS.length } };
  return { contenido: Buffer.from(await libro.xlsx.writeBuffer()), cantidad: filas.length };
}
