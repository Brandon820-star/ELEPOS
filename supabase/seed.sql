-- =====================================================================
-- Primer socio (se hace una sola vez)
-- 1. Supabase → Authentication → Users → "Add user" (correo + contraseña,
--    marca "Auto Confirm User").
-- 2. Reemplaza el correo y el nombre, y ejecuta esto en el SQL Editor:
-- =====================================================================
insert into public.profiles (id, email, full_name, role)
select id, email, 'Nombre del socio', 'socio'
from auth.users
where email = 'socio@ejemplo.com';

-- 3. Desactiva el registro público: Authentication → Providers → Email →
--    desmarca "Allow new users to sign up".
