-- Migración del 29/11/2026 para una base ya creada: la invoice guarda el margen que se aplicó.
-- El supervisor puede ajustar el margen propuesto (el vigente) antes de aprobar, así que el
-- porcentaje ya no se deduce del margen configurado. Las invoices existentes conservan el suyo.

USE trinet_invoice_ai;

ALTER TABLE invoices ADD COLUMN margen_aplicado DECIMAL(5,2) NULL AFTER id_usuario_aprueba;

UPDATE invoices i
  JOIN configuracion_margen m ON m.id_margen = i.id_margen
   SET i.margen_aplicado = m.porcentaje;

ALTER TABLE invoices
  MODIFY margen_aplicado DECIMAL(5,2) NOT NULL,
  ADD CONSTRAINT ck_invoices_margen CHECK (margen_aplicado >= 0 AND margen_aplicado <= 100);

CREATE OR REPLACE VIEW v_invoices_detalle AS
SELECT i.numero_invoice,
       c.razon_social                                        AS cliente,
       f.moneda,
       i.margen_aplicado                                     AS margen,
       d.descripcion,
       d.cantidad,
       d.costo_unitario,
       ROUND(d.costo_unitario * (1 + i.margen_aplicado / 100), 2) AS precio_unitario,
       ROUND(d.cantidad * d.costo_unitario * (1 + i.margen_aplicado / 100), 2) AS total_linea
  FROM invoices i
  JOIN facturas_costo f        ON f.id_factura_costo = i.id_factura_costo
  JOIN clientes c              ON c.id_cliente       = f.id_cliente
  JOIN detalle_factura_costo d ON d.id_factura_costo = f.id_factura_costo;
