/** Tailwind CSS: la paleta y las medidas del sistema se definen aquí y se usan en src/estilos.css. */
export default {
  content: ['./index.html', './src/**/*.{js,jsx}'],
  theme: {
    extend: {
      colors: {
        // Los valores viven en src/estilos.css como variables: una paleta para el tema claro y otra para el oscuro.
        tinta: 'var(--tinta)',
        fondo: 'var(--fondo)',
        sup: { DEFAULT: 'var(--sup)', 2: 'var(--sup-2)', 3: 'var(--sup-3)' },
        borde: { DEFAULT: 'var(--borde)', 2: 'var(--borde-2)', 3: 'var(--borde-3)' },
        texto: { DEFAULT: 'var(--texto)', 2: 'var(--texto-2)', tenue: 'var(--tenue)' },
        acento: { DEFAULT: 'var(--acento)', borde: 'var(--acento-borde)', suave: 'var(--acento-suave)' },
        marca: { DEFAULT: '#3b2a94', 2: 'var(--marca-2)', oscuro: 'var(--marca-oscuro)', texto: 'var(--marca-texto)', suave: 'var(--marca-suave)', borde: 'var(--marca-borde)' },
        // Estados: texto, fondo y borde
        ok: { DEFAULT: 'var(--ok)', solido: 'var(--ok-solido)', f: 'var(--ok-f)', b: 'var(--ok-b)' },
        mal: { DEFAULT: 'var(--mal)', f: 'var(--mal-f)', b: 'var(--mal-b)' },
        alerta: { DEFAULT: 'var(--alerta)', f: 'var(--alerta-f)', b: 'var(--alerta-b)' },
        neutro: { DEFAULT: 'var(--neutro)', f: 'var(--neutro-f)', b: 'var(--neutro-b)' },
      },
      fontFamily: {
        sans: ['system-ui', '-apple-system', '"Segoe UI"', 'Roboto', '"Helvetica Neue"', 'Arial', 'sans-serif'],
      },
      borderRadius: { caja: '14px', control: '10px' },
      boxShadow: { caja: 'var(--sombra)' },
      screens: { tableta: { max: '1199px' }, movil: { max: '760px' } },
    },
  },
  plugins: [],
};
