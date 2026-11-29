-- Migración del 28/11/2026 para una base ya creada: agrega el estado final
-- "No refacturable", con el que el supervisor cierra una factura sin generar invoice.

USE trinet_invoice_ai;

INSERT INTO estados (id_estado, nombre, descripcion)
SELECT 5, 'No refacturable', 'Cerrada por el supervisor sin invoice; no se refactura al cliente'
 WHERE NOT EXISTS (SELECT 1 FROM estados WHERE id_estado = 5);
