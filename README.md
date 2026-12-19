# Inventario del bar — Fases 0 y 1

Incluye: PWA base (modo oscuro, mobile-first), login, roles (socio / bartender),
gestión de usuarios, RLS y auditoría inmutable con hash encadenado.

## Puesta en marcha
1. Crea un proyecto en Supabase (plan gratuito).
2. En **SQL Editor** ejecuta las migraciones en orden: `0001_core_auth_audit.sql`, `0002_products_stock.sql` y `0003_roles_sale_price.sql`.
3. Crea el primer socio siguiendo `supabase/seed.sql` y desactiva el registro público.
4. Copia `.env.example` a `.env.local` y completa las 3 claves (Project Settings → API).
5. `npm install` y `npm run dev`. Para producción, sube a Vercel con las mismas variables.

## Cómo verificar la auditoría
- Entra como socio, crea un usuario y cambia su rol: aparecerá en **Auditoría** con antes → después.
- En el SQL Editor: `update audit_log set user_name='x';` debe fallar con "audit_log es inmutable".
- `select verify_audit_chain();` devuelve `null` si la cadena está íntegra, o el id del primer registro alterado.

## Para las siguientes fases
Cada tabla nueva se audita con una línea: `select public.attach_audit('public.products');`

## Fase 2 — Productos, stock e importación
Orden en un Supabase que ya tenga tablas de pruebas:
1. `supabase/cleanup_gemini.sql` (solo si existen tablas products/categories/inventory_movements/stock_counts ajenas a este diseño).
2. `supabase/migrations/0002_products_stock.sql`.
3. Reemplaza la carpeta del proyecto por esta (borra cualquier `src/app/(app)/inventario` anterior) y `npm install`.
4. Entra como socio → Productos → Importar Excel/CSV → revisa → Importar.

Reglas: el stock es la suma de `inventory_movements` (inmutable, nunca negativo); los costos viven en `product_costs` (solo socios);
los productos se archivan, no se borran.


## Nota de compatibilidad de ELEPOS
La migración `0003_roles_sale_price.sql` agrega los roles `mesero` y `cajero`
y el campo `products.sale_price`, que ya son utilizados por el código de la app.
Las pantallas de caja, mesas, créditos y facturas también dependen de tablas y
funciones de fases posteriores. Antes de instalar en una base nueva o actualizar
una base en producción, compara el esquema real de Supabase con todas las consultas
de `src/`; no ejecutes limpieza ni recrees tablas con datos reales.
