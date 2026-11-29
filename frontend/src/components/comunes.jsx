import { useEffect, useRef, useState } from 'react';
import { api } from '../api.js';
import { calcularInvoice, claseEstado, fecha, monto } from '../formato.js';

export function Estado({ valor }) {
  return <span className={`st ${claseEstado[valor] ?? ''}`}>{valor}</span>;
}

// Pide confirmación antes de una acción que cambia el estado de la factura.
// El foco parte en "Cancelar" y Escape cierra, para que un clic o un Enter de más no ejecute nada.
export function Confirmar({ titulo, detalle, boton, clase = '', bloqueado = false, alConfirmar, alCancelar, children }) {
  const cancelar = useRef(null);
  useEffect(() => {
    // Si hay un campo (el comentario) el foco va ahí; si no, en Cancelar.
    if (!children) cancelar.current?.focus();
    const tecla = (e) => { if (e.key === 'Escape') alCancelar(); };
    document.addEventListener('keydown', tecla);
    return () => document.removeEventListener('keydown', tecla);
  }, [alCancelar]);
  return (
    <div className="modal-fondo" onClick={alCancelar}>
      <div className="modal" role="alertdialog" aria-modal="true" aria-labelledby="modal-titulo" onClick={(e) => e.stopPropagation()}>
        <h2 id="modal-titulo">{titulo}</h2>
        <p>{detalle}</p>
        {children}
        <div className="acciones">
          <button type="button" className="btn g" ref={cancelar} onClick={alCancelar}>Cancelar</button>
          <button type="button" className={`btn ${clase}`} disabled={bloqueado} onClick={alConfirmar}>{boton}</button>
        </div>
      </div>
    </div>
  );
}

// Costo + margen = total de la invoice. Muestra el margen (markup) en porcentaje y en monto.
// Con "alCambiar" el porcentaje se puede editar: parte en el margen vigente y el supervisor lo ajusta.
export function ResumenMargen({ detalle, porcentaje, moneda, titulo, nota, alCambiar, vigente }) {
  if (porcentaje === null || porcentaje === undefined || !detalle?.length) return null;
  const numero = Number(String(porcentaje).replace(',', '.'));
  const valido = String(porcentaje).trim() !== '' && numero >= 0 && numero <= 100;
  const c = calcularInvoice(detalle, valido ? numero : 0);
  const ajustado = alCambiar && vigente !== undefined && vigente !== null && valido && numero !== Number(vigente);
  return (
    <section className="margen-resumen" aria-label={titulo}>
      <header>
        <h3>{titulo}</h3>
        {nota && <span className="tenue">{nota}</span>}
      </header>
      <dl>
        <div><dt>Costo del proveedor</dt><dd>{monto(c.costoTotal, moneda)}</dd></div>
        <div className="mk">
          <dt>
            {alCambiar ? <label htmlFor="margen-pct">Margen (markup)</label> : 'Margen (markup)'}
            {alCambiar ? (
              <span className="pct-campo">
                <input id="margen-pct" className="n" type="number" min="0" max="100" step="0.01" inputMode="decimal" value={porcentaje} onChange={(e) => alCambiar(e.target.value)} aria-invalid={!valido} />
                <span>%</span>
              </span>
            ) : (
              <em>{numero.toLocaleString('es-CL')} %</em>
            )}
          </dt>
          <dd>+ {monto(c.margen, moneda)}</dd>
        </div>
        {alCambiar && !valido && <p className="mal">El margen debe estar entre 0 y 100 %.</p>}
        {ajustado && (
          <p className="pct-nota">
            Ajustado para esta factura. El margen vigente es {Number(vigente).toLocaleString('es-CL')} %.
            <button type="button" onClick={() => alCambiar(String(Number(vigente)))}>Volver al vigente</button>
          </p>
        )}
        <div className="tot"><dt>Total invoice</dt><dd>{monto(c.total, moneda)}</dd></div>
      </dl>
    </section>
  );
}

export function Aviso({ tipo = 'error', children }) {
  if (!children) return null;
  return <div className={`aviso ${tipo}`}>{children}</div>;
}

// Carga un PDF protegido con el token y lo muestra en un iframe.
export function VisorPdf({ ruta, titulo }) {
  const [url, setUrl] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    let objeto;
    let vigente = true;
    api(ruta, { blob: true })
      .then((archivo) => {
        if (!vigente) return;
        objeto = URL.createObjectURL(archivo);
        setUrl(objeto);
      })
      .catch((e) => vigente && setError(e.message));
    return () => {
      vigente = false;
      if (objeto) URL.revokeObjectURL(objeto);
    };
  }, [ruta]);

  if (error) return <div className="pdf vacio">No se pudo cargar el PDF: {error}</div>;
  if (!url) return <div className="pdf vacio">Cargando PDF…</div>;
  // view=Fit ajusta la página completa al alto disponible; navpanes=0 oculta las miniaturas.
  return <iframe className="pdf" src={`${url}#navpanes=0&view=Fit`} title={titulo} />;
}

// Línea de tiempo de la factura: el estado actual va arriba y los anteriores debajo.
export function Historial({ items }) {
  if (!items?.length) return null;
  const recientes = [...items].reverse();
  return (
    <div className="caja">
      <h3>Historial de estados</h3>
      <p className="historial-nota">Del más reciente al más antiguo</p>
      <ol className="historial">
        {recientes.map((h, i) => (
          <li key={i} className={i === 0 ? 'actual' : ''}>
            <div className="linea1">
              <Estado valor={h.estado} />
              {i === 0 && <span className="actual-txt">Estado actual</span>}
            </div>
            <div className="linea2"><b>{h.usuario}</b> · {fecha(h.fecha, true)}</div>
            {h.comentario && <div className="comentario">{h.comentario}</div>}
          </li>
        ))}
      </ol>
    </div>
  );
}

export function NoLogistica({ rubro }) {
  return (
    <span className="no-log" title="La IA identificó un proveedor que no es logístico; revise si corresponde refacturarlo al cliente">
      No logística{rubro ? ` · ${rubro}` : ''}
    </span>
  );
}
