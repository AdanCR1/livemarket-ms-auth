import { Hono } from 'hono';
import { sign, verify } from 'hono/jwt';
import { createSupabaseClient, createSupabaseAdmin } from '../utils/supabase';
import type { Env, RegisterB2BPayload, RegisterB2CPayload, LoginPayload } from '../types';

const auth = new Hono<{ Bindings: Env }>();

auth.get('/session', async (c) => {
  c.header('Cache-Control', 'no-store');
  const token = /^Bearer (\S+)$/i.exec(c.req.header('Authorization') ?? '')?.[1];
  const claims = token ? await verify(token, c.env.JWT_SECRET, 'HS256').catch(() => null) : null;
  if (!claims || claims.iss !== 'ms1-auth' || typeof claims.exp !== 'number' ||
      claims.exp <= Date.now() / 1000 || typeof claims.sub !== 'string' || !claims.sub ||
      !['B2B', 'B2C', 'DRIVER'].includes(String(claims.role)) ||
      (claims.role === 'B2B' && (typeof claims.store_id !== 'string' || !claims.store_id))) {
    return c.json({ success: false, error: 'Sesión inválida' }, 401);
  }
  return c.json({ success: true });
});

// ─── Validadores ─────────────────────────────────────────────────────────────

function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

function validateB2BPayload(body: unknown): { valid: true; data: RegisterB2BPayload } | { valid: false; error: string } {
  const b = body as Record<string, unknown>;

  if (!b || typeof b !== 'object') return { valid: false, error: 'El cuerpo de la petición es inválido.' };

  const { email, password, store_name, business_model, city_id, local_address, logo_url } = b;

  if (typeof email !== 'string' || !isValidEmail(email)) return { valid: false, error: 'Email inválido.' };
  if (typeof password !== 'string' || password.length < 6) return { valid: false, error: 'La contraseña debe tener al menos 6 caracteres.' };
  if (typeof store_name !== 'string' || store_name.trim().length === 0) return { valid: false, error: 'El nombre de la tienda es requerido.' };
  if (typeof business_model !== 'string' || business_model.trim().length === 0) return { valid: false, error: 'El modelo de negocio es requerido.' };

  if (typeof city_id !== 'number' || !Number.isInteger(city_id) || city_id < 1) {
    return { valid: false, error: 'city_id debe ser un número entero positivo.' };
  }

  return {
    valid: true,
    data: {
      email: email.trim().toLowerCase(),
      password,
      store_name: store_name.trim(),
      business_model: business_model.trim(),
      city_id,
      local_address: typeof local_address === 'string' && local_address.trim().length > 0 ? local_address.trim() : undefined,
      logo_url: typeof logo_url === 'string' && logo_url.trim().length > 0 ? logo_url.trim() : undefined,
    },
  };
}

function validateB2CPayload(body: unknown): { valid: true; data: RegisterB2CPayload } | { valid: false; error: string } {
  const b = body as Record<string, unknown>;

  if (!b || typeof b !== 'object') {
    return { valid: false, error: 'El cuerpo de la petición es inválido.' };
  }

  const { email, password, display_name } = b;

  if (typeof email !== 'string' || !isValidEmail(email)) {
    return { valid: false, error: 'El campo "email" es obligatorio y debe ser un email válido.' };
  }
  if (typeof password !== 'string' || password.length < 6) {
    return { valid: false, error: 'El campo "password" es obligatorio y debe tener al menos 6 caracteres.' };
  }

  return {
    valid: true,
    data: {
      email: email.trim().toLowerCase(),
      password,
      display_name: typeof display_name === 'string' ? display_name.trim() : undefined,
    },
  };
}

function validateLoginPayload(body: unknown): { valid: true; data: LoginPayload } | { valid: false; error: string } {
  const b = body as Record<string, unknown>;

  if (!b || typeof b !== 'object') {
    return { valid: false, error: 'El cuerpo de la petición es inválido.' };
  }

  const { email, password } = b;

  if (typeof email !== 'string' || !isValidEmail(email)) {
    return { valid: false, error: 'El campo "email" es obligatorio y debe ser un email válido.' };
  }
  if (typeof password !== 'string' || password.length === 0) {
    return { valid: false, error: 'El campo "password" es obligatorio.' };
  }

  return {
    valid: true,
    data: { email: email.trim().toLowerCase(), password },
  };
}

// ─── POST /register/b2b ─────────────────────────────────────────────────────

auth.post('/register/b2b', async (c) => {
  const body = await c.req.json().catch(() => null);
  const validation = validateB2BPayload(body);

  if (!validation.valid) {
    return c.json({ success: false, error: validation.error }, 400);
  }

  const { email, password, store_name, business_model, city_id, local_address, logo_url } = validation.data;
  const supabase = createSupabaseAdmin(c.env);

  // 1. Crear usuario en Supabase Auth
  const { data: userData, error: createError } = await supabase.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
  });

  if (createError || !userData.user) {
    const status = createError?.message?.includes('already') ? 409 : 500;
    return c.json(
      { success: false, error: createError?.message ?? 'Error al crear el usuario.' },
      status,
    );
  }

  const userId = userData.user.id;

  // 2. Ejecutar la transacción de negocio vía RPC
  const { error: rpcError } = await supabase.rpc('register_b2b_transaction', {
    user_id: userId,
    s_name: store_name,
    b_model: business_model,
    cty_id: city_id,
    l_address: local_address ?? null,
    l_url: logo_url ?? null, // <- Pasar el valor validado
  });

  if (rpcError) {
    await supabase.auth.admin.deleteUser(userId);
    return c.json(
      { success: false, error: `Error en el registro B2B: ${rpcError.message}` },
      500,
    );
  }

  return c.json(
    {
      success: true,
      data: {
        user_id: userId,
        email,
        message: 'Registro B2B completado exitosamente.',
      },
    },
    201,
  );
});

// ─── POST /register/b2c ─────────────────────────────────────────────────────

auth.post('/register/b2c', async (c) => {
  const body = await c.req.json().catch(() => null);
  const validation = validateB2CPayload(body);

  if (!validation.valid) {
    return c.json({ success: false, error: validation.error }, 400);
  }

  const { email, password, display_name } = validation.data;
  const supabase = createSupabaseAdmin(c.env);

  // 1. Crear usuario en Supabase Auth
  const { data: userData, error: createError } = await supabase.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
  });

  if (createError || !userData.user) {
    const status = createError?.message?.includes('already') ? 409 : 500;
    return c.json(
      { success: false, error: createError?.message ?? 'Error al crear el usuario.' },
      status,
    );
  }

  const userId = userData.user.id;

  // 2. Ejecutar la transacción de negocio vía RPC
  const { error: rpcError } = await supabase.rpc('register_b2c_transaction', {
    user_id: userId,
    d_name: display_name ?? null,
  });

  if (rpcError) {
    // Rollback: eliminar el usuario creado para evitar datos huérfanos
    await supabase.auth.admin.deleteUser(userId);

    return c.json(
      { success: false, error: `Error en el registro B2C: ${rpcError.message}` },
      500,
    );
  }

  return c.json(
    {
      success: true,
      data: {
        user_id: userId,
        email,
        message: 'Registro B2C completado exitosamente.',
      },
    },
    201,
  );
});

// ─── POST /login ─────────────────────────────────────────────────────────────

auth.post('/login', async (c) => {
  const body = await c.req.json().catch(() => null);
  const validation = validateLoginPayload(body);

  if (!validation.valid) {
    return c.json({ success: false, error: validation.error }, 400);
  }

  const { email, password } = validation.data;
  const supabase = createSupabaseClient(c.env);

  // 1. Autenticar usuario con Supabase Auth
  const { data: authData, error: authError } = await supabase.auth.signInWithPassword({
    email,
    password,
  });

  if (authError || !authData.session) {
    return c.json(
      { success: false, error: authError?.message ?? 'Credenciales inválidas.' },
      401,
    );
  }

  const { user } = authData;

  // Tras autenticar la contraseña, consultar los datos internos con service_role.
  // El cliente anon puede no tener permiso RLS para leer profiles.
  const supabaseAdmin = createSupabaseAdmin(c.env);
  const { data: profile, error: profileError } = await supabaseAdmin
    .from('profiles')
    .select('*')
    .eq('id', user.id)
    .maybeSingle();

  if (profileError || !profile) {
    console.error('MS1 login profile lookup failed', {
      code: profileError?.code,
      message: profileError?.message,
      profileFound: Boolean(profile),
    });
    return c.json({ success: false, error: 'No se pudo obtener el perfil del usuario.' }, 500);
  }

  // Extraer nombre con fallback a metadata de auth o email
  const displayName = profile.display_name || profile.full_name || user.user_metadata?.full_name || user.email;

  // 3. Resolver metadatos según el rol
  let businessModel: string | undefined = undefined;
  let storeId: string | undefined = undefined;

  if (profile.role === 'B2B') {
    // Para B2B el store_id es su propio profile_id
    storeId = user.id;

    const { data: storeData } = await supabaseAdmin
      .from('b2b_stores')
      .select('business_model')
      .eq('profile_id', user.id)
      .single();

    if (storeData) {
      businessModel = storeData.business_model;
    }
  } else if (profile.role === 'DRIVER') {
    // Para DRIVER se obtiene la tienda a la que pertenece vía store_drivers
    const { data: driverRelation } = await supabaseAdmin
      .from('store_drivers')
      .select('store_id')
      .eq('driver_user_id', user.id)
      .eq('is_active', true)
      .single();

    if (driverRelation) {
      storeId = driverRelation.store_id;
    }
  }

  // 4. Fabricar y firmar el JWT personalizado (Stateless Auth)
  const now = Math.floor(Date.now() / 1000);
  const payload = {
    sub: user.id,
    name: displayName,
    store_id: storeId,
    role: profile.role,
    business_model: businessModel,
    iss: 'ms1-auth',
    iat: now,
    exp: now + (60 * 60 * 24), // Expira en 24 horas[cite: 7]
  };

  const customToken = await sign(payload, c.env.JWT_SECRET);

  // 5. Retornar el token propio y los datos del usuario
  return c.json({
    success: true,
    data: {
      access_token: customToken,
      user_id: user.id,
      email: user.email,
      role: profile.role,
      full_name: profile.display_name ?? user.email,
    },
  });
});

export default auth;
