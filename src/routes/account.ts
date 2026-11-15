import { Hono } from 'hono';
import { verify } from 'hono/jwt';
import { createSupabaseAdmin } from '../utils/supabase';
import type { Env } from '../types';

const account = new Hono<{ Bindings: Env }>();

account.on(['GET', 'PATCH'], '/me', async (c) => {
  c.header('Cache-Control', 'no-store');
  const token = /^Bearer (\S+)$/i.exec(c.req.header('Authorization') ?? '')?.[1];
  if (!token) return c.json({ success: false, error: 'Sesión requerida' }, 401);
  const claims = await verify(token, c.env.JWT_SECRET, 'HS256').catch(() => null);
  if (!claims || claims.iss !== 'ms1-auth' || typeof claims.sub !== 'string' ||
      typeof claims.exp !== 'number') {
    return c.json({ success: false, error: 'Sesión inválida o expirada' }, 401);
  }

  const id = claims.sub;
  const db = createSupabaseAdmin(c.env);
  const { data: profile, error } = await db.from('profiles').select('role').eq('id', id).maybeSingle();
  if (error) return c.json({ success: false, error: 'Perfil no disponible' }, 503);
  if (!profile || profile.role !== claims.role || !['B2B', 'B2C'].includes(profile.role)) {
    return c.json({ success: false, error: 'Cuenta no autorizada' }, 403);
  }
  const { data: { user }, error: authError } = await db.auth.admin.getUserById(id);
  if (authError || !user) return c.json({ success: false, error: 'Identidad no disponible' }, 503);

  let fullName = typeof user.user_metadata.full_name === 'string' ? user.user_metadata.full_name : null;
  if (c.req.method === 'PATCH') {
    const input = await c.req.json().catch(() => null);
    const name = typeof input?.full_name === 'string' ? input.full_name.trim() : '';
    if (name.length < 3 || name.length > 120) {
      return c.json({ success: false, error: 'El nombre debe tener entre 3 y 120 caracteres' }, 400);
    }
    if (profile.role === 'B2B') {
      const result = await db.auth.admin.updateUserById(id, { user_metadata: { full_name: name } });
      if (result.error) return c.json({ success: false, error: 'No se pudo actualizar el nombre' }, 503);
      fullName = name;
    } else {
      const result = await db.from('b2c_customers').update({ display_name: name })
        .eq('profile_id', id).select('display_name').maybeSingle();
      if (result.error) return c.json({ success: false, error: 'No se pudo actualizar el nombre' }, 503);
      if (!result.data) return c.json({ success: false, error: 'Perfil de comprador no encontrado' }, 404);
      fullName = result.data.display_name;
    }
  } else if (profile.role === 'B2C') {
    const result = await db.from('b2c_customers').select('display_name').eq('profile_id', id).maybeSingle();
    if (result.error) return c.json({ success: false, error: 'Nombre de comprador no disponible' }, 503);
    fullName = result.data?.display_name ?? fullName;
  }
  return c.json({ success: true, data: { id, role: profile.role, email: user.email ?? null, full_name: fullName } });
});

account.patch('/live', async c => {
  c.header('Cache-Control', 'no-store');
  const token = /^Bearer (\S+)$/i.exec(c.req.header('Authorization') ?? '')?.[1];
  const claims = token && await verify(token, c.env.JWT_SECRET, 'HS256').catch(() => null);
  if (!claims || claims.iss !== 'ms1-auth' || typeof claims.exp !== 'number' ||
      claims.exp <= Date.now() / 1000 || typeof claims.sub !== 'string')
    return c.json({ success: false, error: 'Sesión inválida' }, 401);
  if (claims.role !== 'B2B' || claims.store_id !== claims.sub)
    return c.json({ success: false, error: 'Tienda no autorizada' }, 403);
  const body = await c.req.json().catch(() => null);
  if (typeof body?.is_live !== 'boolean' || Object.keys(body).length !== 1)
    return c.json({ success: false, error: 'Estado Live inválido' }, 400);
  const db = createSupabaseAdmin(c.env);
  const profile = await db.from('profiles').select('role').eq('id', claims.sub).maybeSingle();
  if (profile.error) return c.json({ success: false, error: 'Perfil no disponible' }, 503);
  if (profile.data?.role !== 'B2B') return c.json({ success: false, error: 'Cuenta no autorizada' }, 403);
  const { data, error } = await db.from('b2b_stores').update({ is_live: body.is_live })
    .eq('profile_id', claims.sub).select('profile_id,is_live').maybeSingle();
  if (error) return c.json({ success: false, error: 'No se pudo guardar el estado Live' }, 503);
  if (!data) return c.json({ success: false, error: 'Tienda no encontrada' }, 404);
  return c.json({ success: true, data });
});

export default account;
