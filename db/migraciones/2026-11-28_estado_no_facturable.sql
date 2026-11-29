-- Migración del 28/11/2026 para una base ya creada: agrega el estado "No facturable",
-- con el que el supervisor deja una factura sin invoice. No es definitivo: se puede reabrir.

USE trinet_invoice_ai;

INSERT INTO estados (id_estado, nombre, descripcion)
SELECT 5, 'No facturable', 'Sin invoice por decisión del supervisor; se puede reabrir para facturarla'
 WHERE NOT EXISTS (SELECT 1 FROM estados WHERE id_estado = 5);

-- Si el estado ya existía con el nombre anterior, se actualiza.
UPDATE estados
   SET nombre = 'No facturable', descripcion = 'Sin invoice por decisión del supervisor; se puede reabrir para facturarla'
 WHERE id_estado = 5;
