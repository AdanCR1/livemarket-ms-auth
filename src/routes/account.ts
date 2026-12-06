import { Hono } from 'hono';
import { verify } from 'hono/jwt';
import { createSupabaseAdmin, createSupabaseClient } from '../utils/supabase';
import type { Env, BankPayoutPayload } from '../types';

const account = new Hono<{ Bindings: Env }>();

async function verifySession(authHeader: string | undefined, secret: string) {
  const token = /^Bearer (\S+)$/i.exec(authHeader ?? '')?.[1];
  if (!token) return null;
  const claims = await verify(token, secret, 'HS256').catch(() => null);
  if (
    !claims ||
    claims.iss !== 'ms1-auth' ||
    typeof claims.sub !== 'string' ||
    typeof claims.exp !== 'number' ||
    claims.exp <= Date.now() / 1000
  ) {
    return null;
  }
  return claims as { sub: string; role: string; store_id?: string };
}

// ─── GET / PATCH /api/account/me ────────────────────────────────────────────
account.on(['GET', 'PATCH'], '/me', async (c) => {
  c.header('Cache-Control', 'no-store');
  const claims = await verifySession(c.req.header('Authorization'), c.env.JWT_SECRET);
  if (!claims) return c.json({ success: false, error: 'Sesión inválida o expirada' }, 401);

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
      const result = await db
        .from('b2c_customers')
        .update({ display_name: name })
        .eq('profile_id', id)
        .select('display_name')
        .maybeSingle();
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

// ─── GET /api/account/bank-info (Consultar mi cuenta bancaria destino) ──────
account.get('/bank-info', async (c) => {
  c.header('Cache-Control', 'no-store');
  const claims = await verifySession(c.req.header('Authorization'), c.env.JWT_SECRET);
  if (!claims) return c.json({ success: false, error: 'Sesión inválida o expirada' }, 401);
  if (!['B2B', 'B2C'].includes(claims.role)) {
    return c.json({ success: false, error: 'Cuenta no autorizada' }, 403);
  }

  const db = createSupabaseAdmin(c.env);
  const { data, error } = await db
    .from('bank_payout_accounts')
    .select('bank_name, account_number, account_holder, document_id, account_type, updated_at')
    .eq('user_id', claims.sub)
    .maybeSingle();

  if (error) return c.json({ success: false, error: 'No se pudo consultar la cuenta bancaria' }, 503);
  return c.json({ success: true, data: data ?? null });
});

// ─── PUT /api/account/bank-info (Registrar / actualizar con contraseña) ─────
account.put('/bank-info', async (c) => {
  c.header('Cache-Control', 'no-store');
  const claims = await verifySession(c.req.header('Authorization'), c.env.JWT_SECRET);
  if (!claims) return c.json({ success: false, error: 'Sesión inválida o expirada' }, 401);
  if (!['B2B', 'B2C'].includes(claims.role)) {
    return c.json({ success: false, error: 'Cuenta no autorizada' }, 403);
  }

  const body = (await c.req.json().catch(() => null)) as Partial<BankPayoutPayload> | null;
  if (!body || typeof body !== 'object') {
    return c.json({ success: false, error: 'Cuerpo inválido' }, 400);
  }

  const password = typeof body.password === 'string' ? body.password : '';
  const bank_name = typeof body.bank_name === 'string' ? body.bank_name.trim() : '';
  const account_number = typeof body.account_number === 'string' ? body.account_number.trim() : '';
  const account_holder = typeof body.account_holder === 'string' ? body.account_holder.trim() : '';
  const document_id = typeof body.document_id === 'string' ? body.document_id.trim() : '';
  const account_type = body.account_type === 'CORRIENTE' ? 'CORRIENTE' : 'AHORRO';

  if (!password) return c.json({ success: false, error: 'Contraseña actual requerida' }, 400);
  if (bank_name.length < 2 || bank_name.length > 100) {
    return c.json({ success: false, error: 'Nombre de banco inválido' }, 400);
  }
  if (!/^[A-Za-z0-9-]{6,32}$/.test(account_number)) {
    return c.json({ success: false, error: 'Número de cuenta inválido (6 a 32 caracteres)' }, 400);
  }
  if (account_holder.length < 3 || account_holder.length > 160) {
    return c.json({ success: false, error: 'Nombre del titular inválido' }, 400);
  }
  if (document_id.length < 5 || document_id.length > 25) {
    return c.json({ success: false, error: 'CI / NIT inválido' }, 400);
  }

  const dbAdmin = createSupabaseAdmin(c.env);
  const { data: { user }, error: userErr } = await dbAdmin.auth.admin.getUserById(claims.sub);
  if (userErr || !user?.email) {
    return c.json({ success: false, error: 'Identidad no disponible' }, 503);
  }

  // Reautenticación obligatoria para proteger el destino bancario ante robo de JWT
  const dbClient = createSupabaseClient(c.env);
  const { error: authErr } = await dbClient.auth.signInWithPassword({
    email: user.email,
    password,
  });
  if (authErr) {
    return c.json({ success: false, error: 'Contraseña incorrecta' }, 403);
  }

  const { data, error } = await dbAdmin
    .from('bank_payout_accounts')
    .upsert(
      {
        user_id: claims.sub,
        bank_name,
        account_number,
        account_holder,
        document_id,
        account_type,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'user_id' }
    )
    .select('bank_name, account_number, account_holder, document_id, account_type, updated_at')
    .single();

  if (error) return c.json({ success: false, error: 'No se pudo guardar la cuenta bancaria' }, 503);
  return c.json({ success: true, data });
});

export default account;