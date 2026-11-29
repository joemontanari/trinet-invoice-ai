// Pruebas de integración contra la base MySQL real (ver README).
// La base se recrea con los scripts de db/ antes de ejecutar.
import { readFile } from 'node:fs/promises';
import ExcelJS from 'exceljs';
import mysql from 'mysql2/promise';
import request from 'supertest';
import { crearApp } from '../../src/app.js';
import { pool } from '../../src/config/db.js';

// Tokens de prueba: reemplazan a Google Identity Platform solo en estas pruebas.
const tokens = { 'token-operador': 'uid-dev-crojas', 'token-supervisor': 'uid-dev-rfuentes' };
const verificarToken = async (token) => {
  if (!tokens[token]) throw new Error('token inválido');
  return tokens[token];
};
// Extractor simulado: devuelve lo que "leería" la IA, sin llamar a Anthropic.
let respuestaIA;
const extraer = async () => respuestaIA;
const app = crearApp({ verificarToken, extraer });
const comoOperador = { Authorization: 'Bearer token-operador' };
const comoSupervisor = { Authorization: 'Bearer token-supervisor' };
const pdf = Buffer.from('%PDF-1.4\n% factura de prueba\n');

const facturaIA = {
  es_factura: true, es_logistica: true, rubro: 'naviera', es_consolidada: false,
  proveedor: { razon_social: 'Pacific Container Line Inc.', identificador_fiscal: 'SG-201733455K', pais: 'Singapur' },
  numero_factura: 'PCL-77812', fecha_emision: '2026-11-18', moneda: 'USD', referencia_embarque: 'EMB-2026-1102',
  detalle: [
    { descripcion: 'Ocean freight 40HC', cantidad: 2, costo_unitario: 2380 },
    { descripcion: 'THC origin', cantidad: 2, costo_unitario: 175 },
    { descripcion: 'B/L fee', cantidad: 1, costo_unitario: 70 },
    { descripcion: 'Courier', cantidad: 1, costo_unitario: 35 },
  ],
  monto_impuesto: 0, total_declarado: 5215,
};

beforeAll(async () => {
  const admin = await mysql.createConnection({
    host: process.env.DB_HOST, port: Number(process.env.DB_PORT),
    user: 'root', password: process.env.DB_ROOT_PASSWORD, multipleStatements: true, charset: 'utf8mb4',
  });
  for (const archivo of ['01_esquema.sql', '02_documentos.sql', '03_datos_prueba.sql']) {
    await admin.query(await readFile(new URL(`../../../db/${archivo}`, import.meta.url), 'utf8'));
  }
  await admin.end();
});

afterAll(() => pool.end());

describe('sesión y permisos', () => {
  test('la API y la base de datos responden', async () => {
    const res = await request(app).get('/api/v1/salud');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ api: 'ok', baseDeDatos: 'ok' });
  });

  test('sin token o con token alterado la API responde 401 (CP15)', async () => {
    expect((await request(app).get('/api/v1/facturas')).status).toBe(401);
    expect((await request(app).get('/api/v1/facturas').set({ Authorization: 'Bearer alterado' })).status).toBe(401);
  });

  test('auth/me devuelve el perfil del usuario autenticado (RF01)', async () => {
    const res = await request(app).get('/api/v1/auth/me').set(comoSupervisor);
    expect(res.body).toMatchObject({ nombre: 'Rodrigo', rol: 'Supervisor' });
  });

  test('un operador no puede aprobar ni gestionar usuarios (CP03)', async () => {
    expect((await request(app).post('/api/v1/facturas/2/aprobar').set(comoOperador)).status).toBe(403);
    expect((await request(app).get('/api/v1/usuarios').set(comoOperador)).status).toBe(403);
  });
});

describe('panel y flujo de facturas', () => {
  test('el panel lista las facturas con sus indicadores (RF12)', async () => {
    const res = await request(app).get('/api/v1/facturas').set(comoOperador);
    expect(res.body.facturas).toHaveLength(6);
    expect(res.body.indicadores).toContainEqual({ estado: 'En aprobación', cantidad: 2 });
  });

  test('el panel filtra por estado (CP13)', async () => {
    const res = await request(app).get('/api/v1/facturas?estado=Rechazada').set(comoOperador);
    expect(res.body.facturas.map((f) => f.numero_factura)).toEqual(['WH-2026-311']);
  });

  test('rechaza archivos que no son PDF (CP07)', async () => {
    const res = await request(app).post('/api/v1/facturas').set(comoOperador)
      .field('id_cliente', '1').attach('pdf', Buffer.from('hola'), { filename: 'x.txt', contentType: 'text/plain' });
    expect(res.status).toBe(400);
  });

  test('cargar un PDF guarda los datos extraídos por la IA en estado Por validar (RF05, RF06)', async () => {
    respuestaIA = facturaIA;
    const res = await request(app).post('/api/v1/facturas').set(comoOperador)
      .field('id_cliente', '1').attach('pdf', pdf, { filename: 'pcl.pdf', contentType: 'application/pdf' });
    expect(res.status).toBe(201);
    const detalle = await request(app).get(`/api/v1/facturas/${res.body.id_factura_costo}`).set(comoOperador);
    expect(detalle.body.factura).toMatchObject({ numero_factura: 'PCL-77812', estado: 'Por validar', moneda: 'USD' });
    expect(detalle.body.detalle).toHaveLength(4);
    expect(detalle.body.verificacion.coincide).toBe(true);
    const archivo = await request(app).get(`/api/v1/facturas/${res.body.id_factura_costo}/pdf`).set(comoOperador);
    expect(archivo.headers['content-type']).toBe('application/pdf');
  });

  test('no permite cargar dos veces la misma factura del mismo proveedor', async () => {
    respuestaIA = facturaIA;
    const res = await request(app).post('/api/v1/facturas').set(comoOperador)
      .field('id_cliente', '1').attach('pdf', pdf, { filename: 'pcl.pdf', contentType: 'application/pdf' });
    expect(res.status).toBe(409);
  });

  test('rechaza facturas consolidadas, fuera del alcance', async () => {
    respuestaIA = { ...facturaIA, numero_factura: 'PCL-CONS-1', es_consolidada: true };
    const res = await request(app).post('/api/v1/facturas').set(comoOperador)
      .field('id_cliente', '1').attach('pdf', pdf, { filename: 'c.pdf', contentType: 'application/pdf' });
    expect(res.status).toBe(422);
  });

  test('una factura de otro rubro se guarda marcada como no logística', async () => {
    respuestaIA = {
      ...facturaIA, es_logistica: false, rubro: 'restaurante', numero_factura: 'B-10233', referencia_embarque: null,
      proveedor: { razon_social: 'Restaurant Le Vieux Port', identificador_fiscal: 'QC-1203345678', pais: 'Canadá' },
      moneda: 'CAD', detalle: [{ descripcion: 'Almuerzo de trabajo', cantidad: 1, costo_unitario: 86.5 }],
      monto_impuesto: 12.94, total_declarado: 99.44,
    };
    const res = await request(app).post('/api/v1/facturas').set(comoOperador)
      .field('id_cliente', '1').attach('pdf', pdf, { filename: 'resto.pdf', contentType: 'application/pdf' });
    expect(res.status).toBe(201);
    const detalle = await request(app).get(`/api/v1/facturas/${res.body.id_factura_costo}`).set(comoOperador);
    expect(detalle.body.factura).toMatchObject({ estado: 'Por validar', es_logistica: false, rubro: 'restaurante' });
    const panel = await request(app).get('/api/v1/facturas').set(comoOperador);
    const fila = panel.body.facturas.find((f) => f.numero_factura === 'B-10233');
    expect(fila).toMatchObject({ rubro: 'restaurante' });
    expect(Boolean(fila.es_logistica)).toBe(false);
    const logistica = panel.body.facturas.find((f) => f.numero_factura === 'PCL-77812');
    expect(Boolean(logistica.es_logistica)).toBe(true);
  });

  test('guarda costos unitarios con más de 2 decimales y los totales cuadran', async () => {
    respuestaIA = {
      ...facturaIA, es_logistica: false, rubro: 'electricidad', numero_factura: 'EL-2026-11', referencia_embarque: null,
      proveedor: { razon_social: 'Compañía Eléctrica de Prueba', identificador_fiscal: 'QC-998877', pais: 'Canadá' },
      moneda: 'CAD',
      detalle: [
        { descripcion: 'Energía (kWh)', cantidad: 866, costo_unitario: 0.07065 },
        { descripcion: 'Acceso a la red (días)', cantidad: 61, costo_unitario: 0.46154 },
      ],
      monto_impuesto: 13.38, total_declarado: 102.71,
    };
    const res = await request(app).post('/api/v1/facturas').set(comoOperador)
      .field('id_cliente', '1').attach('pdf', pdf, { filename: 'luz.pdf', contentType: 'application/pdf' });
    expect(res.status).toBe(201);
    const detalle = await request(app).get(`/api/v1/facturas/${res.body.id_factura_costo}`).set(comoOperador);
    expect(detalle.body.detalle.map((d) => d.costo_unitario)).toEqual(['0.07065', '0.46154']);
    expect(detalle.body.verificacion).toEqual({ calculado: '102.71', declarado: '102.71', coincide: true });
    const panel = await request(app).get('/api/v1/facturas').set(comoOperador);
    expect(Number(panel.body.facturas.find((f) => f.numero_factura === 'EL-2026-11').total_calculado)).toBe(102.71);
  });

  test('exporta el registro de facturas a Excel respetando el filtro de estado', async () => {
    const res = await request(app).get('/api/v1/facturas/exportar').set(comoOperador)
      .buffer(true).parse((r, cb) => { const partes = []; r.on('data', (d) => partes.push(d)); r.on('end', () => cb(null, Buffer.concat(partes))); });
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toContain('spreadsheetml');
    const libro = new ExcelJS.Workbook();
    await libro.xlsx.load(res.body);
    const hoja = libro.getWorksheet('Facturas');
    expect(hoja.getRow(1).getCell(1).value).toBe('N° factura');
    const panel = await request(app).get('/api/v1/facturas').set(comoOperador);
    expect(hoja.rowCount - 1).toBe(panel.body.facturas.length);
    const numeros = hoja.getColumn(1).values.slice(2);
    expect(numeros).toContain('B-10233');
    const filtrado = await request(app).get('/api/v1/facturas/exportar?estado=Facturada').set(comoOperador)
      .buffer(true).parse((r, cb) => { const partes = []; r.on('data', (d) => partes.push(d)); r.on('end', () => cb(null, Buffer.concat(partes))); });
    const libro2 = new ExcelJS.Workbook();
    await libro2.xlsx.load(filtrado.body);
    const estados = libro2.getWorksheet('Facturas').getColumn(16).values.slice(2);
    expect(estados.length).toBeGreaterThan(0);
    expect(new Set(estados)).toEqual(new Set(['Facturada']));
  });

  test('no se puede enviar si el detalle no cuadra con el total; al corregirlo sí (CP09, RF07, RF08)', async () => {
    const id = 7;
    const actual = (await request(app).get(`/api/v1/facturas/${id}`).set(comoOperador)).body;
    const datos = { ...actual.factura, total_declarado: 5300, detalle: actual.detalle };
    expect((await request(app).put(`/api/v1/facturas/${id}`).set(comoOperador).send(datos)).body.verificacion.coincide).toBe(false);
    expect((await request(app).post(`/api/v1/facturas/${id}/enviar`).set(comoOperador)).status).toBe(409);
    await request(app).put(`/api/v1/facturas/${id}`).set(comoOperador).send({ ...datos, total_declarado: 5215 });
    const res = await request(app).post(`/api/v1/facturas/${id}/enviar`).set(comoOperador);
    expect(res.body).toEqual({ estado: 'En aprobación' });
  });

  test('aprobar genera la invoice con margen, cambia el estado y registra el historial (CP11)', async () => {
    const res = await request(app).post('/api/v1/facturas/2/aprobar').set(comoSupervisor);
    expect(res.status).toBe(201);
    expect(res.body.numeroInvoice).toBe(`INV-${new Date().getFullYear()}-000184`);
    expect(res.body.total).toBe('971750.00');
    const detalle = await request(app).get('/api/v1/facturas/2').set(comoSupervisor);
    expect(detalle.body.factura.estado).toBe('Facturada');
    expect(detalle.body.historial.at(-1)).toMatchObject({ estado: 'Facturada', usuario: 'Rodrigo Fuentes' });
    const archivo = await request(app).get('/api/v1/facturas/2/invoice/pdf').set(comoSupervisor);
    expect(archivo.headers['content-type']).toBe('application/pdf');
  });

  test('no se puede aprobar dos veces la misma factura (CP12)', async () => {
    expect((await request(app).post('/api/v1/facturas/2/aprobar').set(comoSupervisor)).status).toBe(409);
  });

  test('rechazar exige comentario y devuelve la factura al operador (CP10)', async () => {
    expect((await request(app).post('/api/v1/facturas/5/rechazar').set(comoSupervisor).send({})).status).toBe(400);
    const res = await request(app).post('/api/v1/facturas/5/rechazar').set(comoSupervisor).send({ comentario: 'Falta el detalle del BAF' });
    expect(res.body).toEqual({ estado: 'Rechazada' });
  });

  test('el supervisor también puede corregir una factura y aprobarla directamente, sin enviarla', async () => {
    const panel = await request(app).get('/api/v1/facturas').set(comoSupervisor);
    const idFactura = panel.body.facturas.find((f) => f.numero_factura === 'EL-2026-11').id_factura_costo;
    const actual = (await request(app).get(`/api/v1/facturas/${idFactura}`).set(comoSupervisor)).body;
    const datos = {
      numero_factura: actual.factura.numero_factura, referencia_embarque: 'EMB-SUP-1',
      fecha_emision: String(actual.factura.fecha_emision).slice(0, 10), moneda: actual.factura.moneda,
      monto_impuesto: actual.factura.monto_impuesto, total_declarado: actual.factura.total_declarado,
      proveedor: actual.factura.proveedor, detalle: actual.detalle,
    };
    const guardado = await request(app).put(`/api/v1/facturas/${idFactura}`).set(comoSupervisor).send(datos);
    expect(guardado.status).toBe(200);
    expect(guardado.body.factura.referencia_embarque).toBe('EMB-SUP-1');
    // Enviar a aprobación es del operador; el supervisor decide directamente.
    expect((await request(app).post(`/api/v1/facturas/${idFactura}/enviar`).set(comoSupervisor)).status).toBe(403);
    // Puede rechazarla sin que pase por aprobación, y luego corregirla él mismo.
    const rechazo = await request(app).post(`/api/v1/facturas/${idFactura}/rechazar`).set(comoSupervisor).send({ comentario: 'Falta la referencia' });
    expect(rechazo.body).toEqual({ estado: 'Rechazada' });
    // No se puede aprobar si el detalle no cuadra con el total.
    await request(app).put(`/api/v1/facturas/${idFactura}`).set(comoSupervisor).send({ ...datos, total_declarado: 999 });
    expect((await request(app).post(`/api/v1/facturas/${idFactura}/aprobar`).set(comoSupervisor)).status).toBe(409);
    await request(app).put(`/api/v1/facturas/${idFactura}`).set(comoSupervisor).send(datos);
    const aprobacion = await request(app).post(`/api/v1/facturas/${idFactura}/aprobar`).set(comoSupervisor);
    expect(aprobacion.status).toBe(201);
    const despues = await request(app).get(`/api/v1/facturas/${idFactura}`).set(comoSupervisor);
    expect(despues.body.factura.estado).toBe('Facturada');
    expect(despues.body.invoice.numero_invoice).toBe(aprobacion.body.numeroInvoice);
  });

  test('el supervisor puede hacer lo mismo que el operador: cargar facturas y mantener clientes', async () => {
    respuestaIA = { ...facturaIA, numero_factura: 'PCL-SUP-1', referencia_embarque: 'EMB-SUP-2' };
    const carga = await request(app).post('/api/v1/facturas').set(comoSupervisor)
      .field('id_cliente', '1').attach('pdf', pdf, { filename: 'sup.pdf', contentType: 'application/pdf' });
    expect(carga.status).toBe(201);
    const cargada = await request(app).get(`/api/v1/facturas/${carga.body.id_factura_costo}`).set(comoSupervisor);
    expect(cargada.body.factura.estado).toBe('Por validar');
    const cliente = await request(app).post('/api/v1/clientes').set(comoSupervisor)
      .send({ razon_social: 'Exportadora Norte SpA', rut: '76.086.428-5', email: 'pagos@norte.test' });
    expect(cliente.status).toBe(201);
  });

  test('el supervisor marca una factura como No facturable y después puede reabrirla', async () => {
    const panel = await request(app).get('/api/v1/facturas').set(comoOperador);
    const idFactura = panel.body.facturas.find((f) => f.numero_factura === 'B-10233').id_factura_costo;
    expect((await request(app).post(`/api/v1/facturas/${idFactura}/enviar`).set(comoOperador)).status).toBe(200);
    const ruta = `/api/v1/facturas/${idFactura}/no-facturar`;
    expect((await request(app).post(ruta).set(comoOperador).send({ comentario: 'x' })).status).toBe(403);
    // A diferencia del rechazo, no exige comentario.
    const res = await request(app).post(ruta).set(comoSupervisor).send({});
    expect(res.body).toEqual({ estado: 'No facturable' });
    const detalle = await request(app).get(`/api/v1/facturas/${idFactura}`).set(comoSupervisor);
    expect(detalle.body.factura.estado).toBe('No facturable');
    expect(detalle.body.invoice).toBeNull();
    expect(detalle.body.historial.at(-1)).toMatchObject({ estado: 'No facturable', comentario: null });
    // Mientras está No facturable no se aprueba ni tiene invoice.
    expect((await request(app).post(`/api/v1/facturas/${idFactura}/aprobar`).set(comoSupervisor)).status).toBe(409);
    expect((await request(app).get(`/api/v1/facturas/${idFactura}/invoice/pdf`).set(comoSupervisor)).status).toBe(409);
    const indicadores = (await request(app).get('/api/v1/facturas').set(comoOperador)).body.indicadores;
    expect(indicadores).toContainEqual({ estado: 'No facturable', cantidad: 1 });
    // El supervisor puede reabrirla para facturarla después.
    expect((await request(app).post(`/api/v1/facturas/${idFactura}/reabrir`).set(comoOperador)).status).toBe(403);
    const reabierta = await request(app).post(`/api/v1/facturas/${idFactura}/reabrir`).set(comoSupervisor);
    expect(reabierta.body).toEqual({ estado: 'En aprobación' });
    expect((await request(app).post(`/api/v1/facturas/${idFactura}/reabrir`).set(comoSupervisor)).status).toBe(409);
    // Al aprobar puede ajustar el margen propuesto; la invoice guarda el que se aplicó.
    expect((await request(app).post(`/api/v1/facturas/${idFactura}/aprobar`).set(comoSupervisor).send({ margen: 150 })).status).toBe(400);
    const aprobada = await request(app).post(`/api/v1/facturas/${idFactura}/aprobar`).set(comoSupervisor).send({ margen: 20 });
    expect(aprobada.status).toBe(201);
    expect(aprobada.body).toMatchObject({ margen: '20.00', total: '103.80' });
    const facturada = await request(app).get(`/api/v1/facturas/${idFactura}`).set(comoSupervisor);
    expect(Number(facturada.body.invoice.margen)).toBe(20);
    expect(facturada.body.invoice.total).toBe('103.80');
    expect(facturada.body.historial.at(-1).comentario).toContain('Margen ajustado a 20 %');
  });
});

describe('clientes, usuarios, perfil y margen', () => {
  test('valida el RUT del cliente y evita duplicados (CP06, RF04)', async () => {
    const base = { razon_social: 'Importadora Sur SpA', email: 'pagos@sur.test' };
    expect((await request(app).post('/api/v1/clientes').set(comoOperador).send({ ...base, rut: '76.123.456-1' })).status).toBe(400);
    expect((await request(app).post('/api/v1/clientes').set(comoOperador).send({ ...base, rut: '76.123.456-0' })).status).toBe(201);
    expect((await request(app).post('/api/v1/clientes').set(comoOperador).send({ ...base, rut: '76.123.456-0' })).status).toBe(409);
  });

  test('el supervisor crea un usuario y no se repite el correo (CP05, RF03)', async () => {
    const nuevo = { nombre: 'Ignacio', apellido: 'Vera', email: 'ivera@trinet.test', id_rol: 1, password_temporal: 'temporal123' };
    const res = await request(app).post('/api/v1/usuarios').set(comoSupervisor).send(nuevo);
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ email: 'ivera@trinet.test', rol: 'Operador', activo: true });
    expect((await request(app).post('/api/v1/usuarios').set(comoSupervisor).send(nuevo)).status).toBe(409);
  });

  test('un usuario desactivado pierde el acceso', async () => {
    await request(app).put('/api/v1/usuarios/2').set(comoSupervisor).send({ nombre: 'Matías', apellido: 'Pérez', id_rol: 1, activo: false });
    tokens['token-mperez'] = 'uid-dev-mperez';
    expect((await request(app).get('/api/v1/facturas').set({ Authorization: 'Bearer token-mperez' })).status).toBe(401);
  });

  test('el usuario edita su perfil (RF02)', async () => {
    const res = await request(app).put('/api/v1/perfil').set(comoOperador).send({ nombre: 'Camila Andrea', apellido: 'Rojas' });
    expect(res.body).toMatchObject({ nombre: 'Camila Andrea', apellido: 'Rojas' });
  });

  test('el supervisor cambia el margen y la siguiente invoice lo usa (RF10)', async () => {
    const res = await request(app).post('/api/v1/margen').set(comoSupervisor).send({ porcentaje: 18 });
    expect(Number(res.body.vigente.porcentaje)).toBe(18);
    expect((await request(app).post('/api/v1/margen').set(comoSupervisor).send({ porcentaje: 120 })).status).toBe(400);
  });
});
