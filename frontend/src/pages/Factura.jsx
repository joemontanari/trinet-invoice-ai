import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api, descargar } from '../api.js';
import { useAuth } from '../auth/AuthContext.jsx';
import { Aviso, Confirmar, Estado, Historial, NoLogistica, ResumenMargen, VisorPdf } from '../components/comunes.jsx';
import { calcularInvoice, costo, fecha, monto, verificarTotales } from '../formato.js';

// Decide qué vista mostrar según el perfil y el estado de la factura.
export default function Factura() {
  const { id } = useParams();
  const { usuario } = useAuth();
  const [datos, setDatos] = useState(null);
  const [error, setError] = useState('');

  const cargar = useCallback(() => {
    api(`/facturas/${id}`).then(setDatos).catch((e) => setError(e.message));
  }, [id]);
  useEffect(cargar, [cargar]);

  if (error) return <Aviso>{error}</Aviso>;
  if (!datos) return <div className="tenue">Cargando factura…</div>;

  const { estado } = datos.factura;
  // Validar y corregir: lo hace el operador y también puede hacerlo el supervisor.
  if (estado === 'Por validar' || estado === 'Rechazada') {
    return <Validacion datos={datos} alGuardar={setDatos} recargar={cargar} esSupervisor={usuario.rol === 'Supervisor'} />;
  }
  if (usuario.rol === 'Supervisor' && estado === 'En aprobación') {
    return <Revision datos={datos} recargar={cargar} />;
  }
  return <Detalle datos={datos} recargar={cargar} esSupervisor={usuario.rol === 'Supervisor'} />;
}

function Titulo({ factura, children }) {
  return (
    <div className="encabezado">
      <div>
        <h1>
          {children} {factura.numero_factura} <Estado valor={factura.estado} />
          {factura.es_logistica === false && <NoLogistica rubro={factura.rubro} />}
        </h1>
        <div className="sub">
          {factura.proveedor?.razon_social}, cliente {factura.cliente}
          {factura.referencia_embarque ? `, embarque ${factura.referencia_embarque}` : ''}
        </div>
      </div>
      <Link className="btn g" to="/">Volver al panel</Link>
    </div>
  );
}

const lineaVacia = { descripcion: '', cantidad: 1, costo_unitario: 0 };

// Un porcentaje de margen es válido si es un número entre 0 y 100.
const margenValido = (v) => String(v ?? '').trim() !== '' && Number(v) >= 0 && Number(v) <= 100;

// Estructura común de las pantallas de una factura: a la izquierda el PDF original a página
// completa (queda fijo al desplazarse) y a la derecha las tarjetas, siempre en el mismo orden:
// datos y detalle, cálculo del margen, acciones e historial.
function Plantilla({ factura, titulo, avisos, children }) {
  return (
    <>
      <Titulo factura={factura}>{titulo}</Titulo>
      {avisos}
      <div className="ficha">
        <div className="ficha-pdf">
          <VisorPdf ruta={`/facturas/${factura.id_factura_costo}/pdf`} titulo="PDF original" />
        </div>
        <div className="ficha-datos">{children}</div>
      </div>
    </>
  );
}

// Datos de la factura de costo en modo lectura. Con "porcentaje" agrega el monto de cada línea con margen.
function DatosFactura({ datos, porcentaje }) {
  const f = datos.factura;
  const calculo = porcentaje === null || porcentaje === undefined ? null : calcularInvoice(datos.detalle, porcentaje);
  return (
    <div className="caja">
      <h3>Datos de la factura</h3>
      <dl className="datos">
        <dt>Proveedor</dt><dd>{f.proveedor?.razon_social} ({f.proveedor?.identificador_fiscal})</dd>
        <dt>Cliente</dt><dd>{f.cliente}</dd>
        <dt>Fecha de emisión</dt><dd>{fecha(f.fecha_emision)}</dd>
        <dt>Moneda</dt><dd>{f.moneda}</dd>
        <dt>Impuesto</dt><dd>{monto(f.monto_impuesto, f.moneda)}</dd>
        <dt>Total declarado</dt><dd>{monto(f.total_declarado, f.moneda)}</dd>
      </dl>
      <div className="tabla-scroll">
        <table className="tabla">
          <thead>
            <tr><th>Descripción</th><th className="n">Cant.</th><th className="n">Costo unit.</th>{calculo && <th className="n">Con margen</th>}</tr>
          </thead>
          <tbody>
            {datos.detalle.map((d, i) => (
              <tr key={i}>
                <td>{d.descripcion}</td>
                <td className="n">{Number(d.cantidad)}</td>
                <td className="n">{costo(d.costo_unitario)}</td>
                {calculo && <td className="n">{monto(calculo.lineas[i].total_linea)}</td>}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

// Textos de la confirmación de cada acción.
const CONFIRMACION = {
  aprobar: { titulo: '¿Aprobar y generar la invoice?', detalle: 'Se emitirá la invoice al cliente con el margen vigente. Después no se puede modificar.', boton: 'Sí, aprobar', clase: 'v' },
  rechazar: { titulo: '¿Rechazar la factura?', detalle: 'Vuelve al operador con tu comentario para que la corrija.', boton: 'Sí, rechazar', clase: 'r' },
  'no-facturar': { titulo: '¿Marcar como No facturable?', detalle: 'No se generará invoice. Si después corresponde facturarla, podrás reabrirla.', boton: 'Sí, no facturar', clase: '' },
  reabrir: { titulo: '¿Reabrir la factura?', detalle: 'Vuelve a quedar En aprobación para que puedas aprobarla y generar la invoice.', boton: 'Sí, reabrir', clase: '' },
  enviar: { titulo: '¿Enviar a aprobación?', detalle: 'El supervisor la revisará. Mientras esté en aprobación no podrás editarla.', boton: 'Sí, enviar', clase: 'v' },
};

// Íconos de las acciones del supervisor (trazo simple, heredan el color del botón).
const ICONO = {
  aprobar: <path d="M5 12.5l4.5 4.5L19 7.5" />,
  rechazar: <path d="M7 7l10 10M17 7L7 17" />,
  'no-facturar': <><circle cx="12" cy="12" r="8" /><path d="M6.5 17.5l11-11" /></>,
};

// Decisión del supervisor: tres botones redondos arriba de los datos. Al elegir uno se abre
// una ventana que confirma la acción y pide el comentario (obligatorio solo al rechazar).
// "antes" permite guardar los cambios del formulario antes de ejecutar la acción.
function Decision({ factura, puedeAprobar, antes, recargar, margen }) {
  const [comentario, setComentario] = useState('');
  const [pendiente, setPendiente] = useState(null);
  const [error, setError] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const opciones = [
    { tipo: 'aprobar', texto: 'Aprobar', ayuda: 'Genera la invoice con el margen vigente', inactivo: !puedeAprobar },
    { tipo: 'rechazar', texto: 'Rechazar', ayuda: 'Vuelve al operador con un comentario', oculto: factura.estado === 'Rechazada' },
    { tipo: 'no-facturar', texto: 'No facturar', ayuda: 'No genera invoice; se puede reabrir después' },
  ].filter((o) => !o.oculto);

  function abrir(tipo) {
    setError('');
    setComentario('');
    setPendiente(tipo);
  }

  async function ejecutar() {
    const tipo = pendiente;
    setPendiente(null);
    setOcupado(true);
    try {
      if (antes && !(await antes())) return setOcupado(false);
      await api(`/facturas/${factura.id_factura_costo}/${tipo}`, { method: 'POST', body: tipo === 'aprobar' ? { margen } : { comentario: comentario.trim() } });
      recargar();
    } catch (e) {
      setError(e.message);
      setOcupado(false);
    }
  }

  const exigeComentario = pendiente === 'rechazar';
  return (
    <>
      <div className="decision" role="group" aria-label="Decisión del supervisor">
        {opciones.map((o) => (
          <button key={o.tipo} type="button" className={`ronda ${o.tipo}`} title={o.ayuda} disabled={ocupado || o.inactivo} onClick={() => abrir(o.tipo)}>
            <span className="circulo">
              <svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{ICONO[o.tipo]}</svg>
            </span>
            <span className="rotulo">{o.texto}</span>
          </button>
        ))}
      </div>
      <Aviso>{error}</Aviso>
      {pendiente && (
        <Confirmar {...CONFIRMACION[pendiente]} detalle={pendiente === 'aprobar' ? `Se emitirá la invoice al cliente con un margen de ${Number(margen).toLocaleString('es-CL')} %. Después no se puede modificar.` : CONFIRMACION[pendiente].detalle} bloqueado={exigeComentario && !comentario.trim()} alConfirmar={ejecutar} alCancelar={() => setPendiente(null)}>
          {pendiente !== 'aprobar' && (
            <>
              <label htmlFor="comentario">Comentario {exigeComentario ? '(obligatorio)' : '(opcional)'}</label>
              <textarea id="comentario" rows="3" maxLength={255} autoFocus value={comentario} onChange={(e) => setComentario(e.target.value)}
                placeholder={exigeComentario ? 'Ej.: el n° de factura no coincide con el PDF' : 'Ej.: gasto interno, no se cobra al cliente'} />
            </>
          )}
        </Confirmar>
      )}
    </>
  );
}

function Validacion({ datos, alGuardar, recargar, esSupervisor }) {
  const navegar = useNavigate();
  const f = datos.factura;
  const [form, setForm] = useState(() => ({
    numero_factura: f.numero_factura ?? '',
    fecha_emision: f.fecha_emision ? String(f.fecha_emision).slice(0, 10) : '',
    moneda: f.moneda ?? 'USD',
    monto_impuesto: f.monto_impuesto ?? 0,
    total_declarado: f.total_declarado ?? 0,
    referencia_embarque: f.referencia_embarque ?? '',
    proveedor: {
      razon_social: f.proveedor?.razon_social ?? '',
      identificador_fiscal: f.proveedor?.identificador_fiscal ?? '',
      pais: f.proveedor?.pais ?? '',
    },
    detalle: datos.detalle.length ? datos.detalle.map((d) => ({ ...d })) : [{ ...lineaVacia }],
  }));
  const [mensaje, setMensaje] = useState({ tipo: '', texto: '' });
  const [ocupado, setOcupado] = useState(false);
  const [margenVigente, setMargenVigente] = useState(null);
  const [margenAjustado, setMargenAjustado] = useState('');
  const [confirmarEnvio, setConfirmarEnvio] = useState(false);

  useEffect(() => {
    api('/margen').then((m) => {
      setMargenVigente(m.vigente?.porcentaje ?? null);
      setMargenAjustado(m.vigente ? String(Number(m.vigente.porcentaje)) : '');
    }).catch(() => setMargenVigente(null));
  }, []);

  const rechazo = [...(datos.historial ?? [])].reverse().find((h) => h.estado === 'Rechazada');
  const verificacion = verificarTotales(form.detalle, form.monto_impuesto, form.total_declarado);

  const campo = (k) => (e) => setForm({ ...form, [k]: e.target.value });
  const campoProv = (k) => (e) => setForm({ ...form, proveedor: { ...form.proveedor, [k]: e.target.value } });
  const campoLinea = (i, k) => (e) => {
    const detalle = form.detalle.map((d, j) => (j === i ? { ...d, [k]: e.target.value } : d));
    setForm({ ...form, detalle });
  };

  async function guardar() {
    setOcupado(true);
    try {
      const actualizado = await api(`/facturas/${f.id_factura_costo}`, { method: 'PUT', body: form });
      alGuardar(actualizado);
      setMensaje({ tipo: 'ok', texto: 'Cambios guardados.' });
      return true;
    } catch (e) {
      setMensaje({ tipo: 'error', texto: e.message });
      return false;
    } finally {
      setOcupado(false);
    }
  }

  async function enviar() {
    setConfirmarEnvio(false);
    if (!(await guardar())) return;
    setOcupado(true);
    try {
      await api(`/facturas/${f.id_factura_costo}/enviar`, { method: 'POST' });
      navegar('/');
    } catch (e) {
      setMensaje({ tipo: 'error', texto: e.message });
      setOcupado(false);
    }
  }

  return (
    <Plantilla
      factura={f}
      titulo="Validación de"
      avisos={rechazo && <Aviso tipo="alerta">Rechazada por {rechazo.usuario}: {rechazo.comentario}</Aviso>}
    >
        {esSupervisor && (
          <Decision factura={f} puedeAprobar={verificacion.coincide && margenVigente !== null && margenValido(margenAjustado)} antes={guardar} recargar={recargar} margen={margenAjustado} />
        )}
        <div className="caja">
          <h3>Datos de la factura</h3>
          <Aviso tipo={mensaje.tipo}>{mensaje.texto}</Aviso>
          <div className="f2">
            <div><label>Proveedor</label><input value={form.proveedor.razon_social} onChange={campoProv('razon_social')} /></div>
            <div><label>Identificador fiscal</label><input value={form.proveedor.identificador_fiscal} onChange={campoProv('identificador_fiscal')} /></div>
            <div><label>País</label><input value={form.proveedor.pais} onChange={campoProv('pais')} /></div>
            <div><label>N° de factura</label><input value={form.numero_factura} onChange={campo('numero_factura')} /></div>
            <div><label>Fecha de emisión</label><input type="date" value={form.fecha_emision} onChange={campo('fecha_emision')} /></div>
            <div>
              <label>Moneda</label>
              <input value={form.moneda} maxLength={3} onChange={(e) => setForm({ ...form, moneda: e.target.value.toUpperCase() })} />
            </div>
            <div><label>Impuesto</label><input type="number" step="0.01" min="0" value={form.monto_impuesto} onChange={campo('monto_impuesto')} /></div>
            <div><label>Total declarado</label><input type="number" step="0.01" min="0" value={form.total_declarado} onChange={campo('total_declarado')} /></div>
          </div>
          <label>Detalle</label>
          <div className="tabla-scroll">
            <table className="tabla editable">
              <thead>
                <tr><th>Descripción</th><th className="n">Cant.</th><th className="n">Costo unit.</th><th /></tr>
              </thead>
              <tbody>
                {form.detalle.map((d, i) => (
                  <tr key={i}>
                    <td><input value={d.descripcion} onChange={campoLinea(i, 'descripcion')} /></td>
                    <td><input className="n" type="number" step="0.01" min="0" value={d.cantidad} onChange={campoLinea(i, 'cantidad')} /></td>
                    <td><input className="n" type="number" step="any" min="0" value={d.costo_unitario} onChange={campoLinea(i, 'costo_unitario')} /></td>
                    <td>
                      <button type="button" className="quitar" aria-label="Quitar línea" disabled={form.detalle.length === 1}
                        onClick={() => setForm({ ...form, detalle: form.detalle.filter((_, j) => j !== i) })}>×</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <button type="button" className="btn g chico" onClick={() => setForm({ ...form, detalle: [...form.detalle, { ...lineaVacia }] })}>
            + Agregar línea
          </button>
          <p className={verificacion.coincide ? 'ok' : 'mal'}>
            {verificacion.coincide ? '✓' : '✕'} La suma del detalle más el impuesto ({monto(verificacion.calculado, form.moneda)})
            {verificacion.coincide ? ' coincide con ' : ' no coincide con '} el total declarado ({monto(verificacion.declarado, form.moneda)})
          </p>
          {esSupervisor ? (
            <div className="acciones">
              <button type="button" className="btn g" onClick={guardar} disabled={ocupado}>Guardar cambios</button>
            </div>
          ) : (
            <div className="acciones">
              <button type="button" className="btn g" onClick={guardar} disabled={ocupado}>Guardar</button>
              <button type="button" className="btn v" onClick={() => setConfirmarEnvio(true)} disabled={ocupado || !verificacion.coincide}>
                Enviar a aprobación
              </button>
            </div>
          )}
        </div>
        <ResumenMargen
          detalle={form.detalle.filter((d) => Number(d.cantidad) > 0)}
          porcentaje={esSupervisor && margenVigente !== null ? margenAjustado : margenVigente}
          moneda={form.moneda}
          titulo={esSupervisor ? 'Invoice a generar' : 'Invoice estimada'}
          nota={esSupervisor ? 'Puedes ajustar el margen' : 'Con el margen vigente; el supervisor puede ajustarlo'}
          alCambiar={esSupervisor ? setMargenAjustado : undefined}
          vigente={margenVigente}
        />
        <Historial items={datos.historial} />
        {confirmarEnvio && <Confirmar {...CONFIRMACION.enviar} alConfirmar={enviar} alCancelar={() => setConfirmarEnvio(false)} />}
    </Plantilla>
  );
}

function Revision({ datos, recargar }) {
  const f = datos.factura;
  const [margen, setMargen] = useState(null);
  const [ajustado, setAjustado] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    api('/margen').then((m) => {
      setMargen(m.vigente);
      setAjustado(m.vigente ? String(Number(m.vigente.porcentaje)) : '');
    }).catch((e) => setError(e.message));
  }, []);
  const aplicar = margenValido(ajustado) ? Number(ajustado) : null;

  return (
    <Plantilla factura={f} titulo="Revisión de" avisos={<Aviso>{error}</Aviso>}>
      <Decision factura={f} puedeAprobar={Boolean(margen) && aplicar !== null} recargar={recargar} margen={ajustado} />
      <DatosFactura datos={datos} porcentaje={margen ? aplicar : null} />
      <ResumenMargen detalle={datos.detalle} porcentaje={margen ? ajustado : null} moneda={f.moneda} titulo="Invoice a generar" nota="Puedes ajustar el margen"
        alCambiar={setAjustado} vigente={margen?.porcentaje} />
      <Historial items={datos.historial} />
    </Plantilla>
  );
}

function Detalle({ datos, recargar, esSupervisor }) {
  const f = datos.factura;
  const inv = datos.invoice;
  const [error, setError] = useState('');
  const [confirmarReabrir, setConfirmarReabrir] = useState(false);

  async function reabrir() {
    setConfirmarReabrir(false);
    try {
      await api(`/facturas/${f.id_factura_costo}/reabrir`, { method: 'POST' });
      recargar();
    } catch (e) {
      setError(e.message);
    }
  }

  return (
    <Plantilla
      factura={f}
      titulo="Factura"
      avisos={(
        <>
          <Aviso>{error}</Aviso>
          {f.estado === 'No facturable' && (
            <div className="aviso info con-accion">
              <span>Esta factura está marcada como No facturable: no se generó invoice.{esSupervisor ? ' Si corresponde facturarla, puedes reabrirla.' : ''}</span>
              {esSupervisor && <button type="button" className="btn chico" onClick={() => setConfirmarReabrir(true)}>Reabrir para facturar</button>}
            </div>
          )}
        </>
      )}
    >
      <DatosFactura datos={datos} />
      {inv && <ResumenMargen detalle={datos.detalle} porcentaje={inv.margen} moneda={f.moneda} titulo="Cómo se calculó"
        nota={Number(inv.margen) === Number(inv.margen_vigente) ? 'Margen vigente al aprobar' : `Margen ajustado al aprobar (el vigente era ${Number(inv.margen_vigente).toLocaleString('es-CL')} %)`} />}
      {inv && (
        <div className="caja">
          <div className="encabezado-invoice">
            <div>
              <h3>Invoice {inv.numero_invoice}</h3>
              <div className="tenue">Emitida al cliente {f.cliente}</div>
            </div>
            <button className="btn" onClick={() => descargar(`/facturas/${f.id_factura_costo}/invoice/pdf`, `${inv.numero_invoice}.pdf`).catch((e) => setError(e.message))}>
              ⬇ Descargar PDF
            </button>
          </div>
          <div className="tabla-scroll">
            <table className="tabla">
              <thead><tr><th>Descripción</th><th className="n">Cant.</th><th className="n">Precio unit.</th><th className="n">Total</th></tr></thead>
              <tbody>
                {inv.lineas.map((l, i) => (
                  <tr key={i}>
                    <td>{l.descripcion}</td>
                    <td className="n">{Number(l.cantidad)}</td>
                    <td className="n">{monto(l.precio_unitario)}</td>
                    <td className="n">{monto(l.total_linea)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot><tr><td colSpan="3"><b>Total {f.moneda}</b></td><td className="n"><b>{monto(inv.total)}</b></td></tr></tfoot>
            </table>
          </div>
        </div>
      )}
      <Historial items={datos.historial} />
      {confirmarReabrir && <Confirmar {...CONFIRMACION.reabrir} alConfirmar={reabrir} alCancelar={() => setConfirmarReabrir(false)} />}
    </Plantilla>
  );
}
