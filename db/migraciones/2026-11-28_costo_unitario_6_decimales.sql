-- Migración del 28/11/2026 para una base ya creada con 01_esquema.sql anterior.
-- El costo unitario pasa a 6 decimales (tarifas como 0,07065 $/kWh) y el total
-- calculado del panel redondea cada línea a centavos, igual que la factura.
-- Ampliar la columna no altera los valores ya guardados.

USE trinet_invoice_ai;

ALTER TABLE detalle_factura_costo MODIFY costo_unitario DECIMAL(18,6) NOT NULL;

CREATE OR REPLACE VIEW v_panel_facturas AS
SELECT f.id_factura_costo,
       f.numero_factura,
       p.razon_social                         AS proveedor,
       c.razon_social                         AS cliente,
       e.nombre                               AS estado,
       f.moneda,
       COUNT(d.id_detalle)                    AS lineas,
       COALESCE(SUM(ROUND(d.cantidad * d.costo_unitario, 2)), 0) + f.monto_impuesto AS total_calculado,
       f.total_declarado,
       (SELECT CONCAT(u.nombre, ' ', u.apellido)
          FROM historial_estados h
          JOIN usuarios u ON u.id_usuario = h.id_usuario
         WHERE h.id_factura_costo = f.id_factura_costo
         ORDER BY h.fecha DESC, h.id_historial DESC
         LIMIT 1)                             AS modificado_por,
       f.fecha_carga
  FROM facturas_costo f
  JOIN proveedores p ON p.id_proveedor = f.id_proveedor
  JOIN clientes    c ON c.id_cliente   = f.id_cliente
  JOIN estados     e ON e.id_estado    = f.id_estado
  LEFT JOIN detalle_factura_costo d ON d.id_factura_costo = f.id_factura_costo
 GROUP BY f.id_factura_costo;
