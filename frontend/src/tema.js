// Apariencia de la interfaz. Se guarda en este navegador y se aplica con el atributo
// data-tema del documento; "sistema" lo quita para que decida el equipo de la persona.
export const TEMAS = [
  { valor: 'oscuro', nombre: 'Oscuro', detalle: 'Fondo oscuro siempre' },
  { valor: 'claro', nombre: 'Claro', detalle: 'Fondo claro siempre' },
  { valor: 'sistema', nombre: 'Del sistema', detalle: 'Según tu equipo' },
];
const CLAVE = 'tia-tema';
const POR_DEFECTO = 'oscuro';

export function leerTema() {
  try {
    const guardado = localStorage.getItem(CLAVE);
    return TEMAS.some((t) => t.valor === guardado) ? guardado : POR_DEFECTO;
  } catch {
    return POR_DEFECTO;
  }
}

export function aplicarTema(tema) {
  if (tema === 'sistema') delete document.documentElement.dataset.tema;
  else document.documentElement.dataset.tema = tema;
}

export function guardarTema(tema) {
  try { localStorage.setItem(CLAVE, tema); } catch { /* sin almacenamiento: vale solo para esta sesión */ }
  aplicarTema(tema);
}
