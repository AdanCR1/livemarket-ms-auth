import { Hono } from 'hono';
import { verify } from 'hono/jwt';
import { createSupabaseAdmin } from '../utils/supabase';
import type { AppEnv } from '../types';

const driversRoutes = new Hono<AppEnv>();

// ─── Middleware: Restringido a comercios B2B ─────────────────────────────────
driversRoutes.use('*', async (c, next) => {
  const authHeader = c.req.header('Authorization');
  const token = /^Bearer (.+)$/i.exec(authHeader || '')?.[1];
  if (!token) {
    return c.json({ success: false, error: 'Token de autorización requerido' }, 401);
  }

  try {
    const payload: any = await verify(token, c.env.JWT_SECRET, 'HS256');
    if (payload.role !== 'B2B') {
      return c.json({ success: false, error: 'Acceso restringido a comercios B2B' }, 403);
    }
    c.set('store_id' as any, payload.store_id || payload.sub);
    await next();
  } catch {
    return c.json({ success: false, error: 'Token inválido o expirado' }, 401);
  }
});

// ─── Helper de validación para creación de repartidor ────────────────────────
function validateDriverPayload(body: any): { valid: true; data: any } | { valid: false; error: string } {
  if (!body || typeof body !== 'object') {
    return { valid: false, error: 'Cuerpo de la petición inválido.' };
  }

  const { email, password, full_name, phone, vehicle_type } = body;

  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  if (typeof email !== 'string' || !emailRegex.test(email.trim())) {
    return { valid: false, error: 'Formato de email inválido.' };
  }

  if (typeof password !== 'string' || password.length < 6) {
    return { valid: false, error: 'La contraseña debe tener al menos 6 caracteres.' };
  }

  if (typeof full_name !== 'string' || full_name.trim().length < 3) {
    return { valid: false, error: 'El nombre completo debe tener al menos 3 caracteres.' };
  }

  if (typeof phone !== 'string' || phone.trim().length < 7) {
    return { valid: false, error: 'El teléfono debe tener al menos 7 caracteres.' };
  }

  const validVehicles = ['MOTORCYCLE', 'BICYCLE', 'CAR'];
  const vehicle = vehicle_type && validVehicles.includes(vehicle_type) ? vehicle_type : 'MOTORCYCLE';

  return {
    valid: true,
    data: {
      email: email.trim().toLowerCase(),
      password,
      full_name: full_name.trim(),
      phone: phone.trim(),
      vehicle_type: vehicle,
    },
  };
}

// ─── 1. POST /api/b2b/drivers/create (Registrar Repartidor) ───────────────────
driversRoutes.post('/create', async (c) => {
  const storeId = c.get('store_id' as any);
  const body = await c.req.json().catch(() => null);

  const validation = validateDriverPayload(body);
  if (!validation.valid) {
    return c.json({ success: false, error: validation.error }, 400);
  }

  const { email, password, full_name, phone, vehicle_type } = validation.data;
  const supabaseAdmin = createSupabaseAdmin(c.env);

  // A. Crear usuario en Supabase Auth
  const { data: authData, error: authError } = await supabaseAdmin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: {
      full_name,
      role: 'DRIVER',
    },
  });

  if (authError || !authData.user) {
    const isConflict = authError?.message.includes('already registered');
    return c.json(
      { success: false, error: authError?.message || 'Error al crear las credenciales' },
      isConflict ? 409 : 400
    );
  }

  const userId = authData.user.id;

  // B. Invocar función RPC transaccional
  const { data: rpcRes, error: rpcError } = await supabaseAdmin.rpc('register_driver_transaction', {
    p_user_id: userId,
    p_store_id: storeId,
    p_full_name: full_name,
    p_phone: phone,
    p_vehicle_type: vehicle_type,
  });

  if (rpcError || !rpcRes?.success) {
    // Revertir usuario creado si falla el registro en la BD
    await supabaseAdmin.auth.admin.deleteUser(userId);
    return c.json({ success: false, error: rpcError?.message || rpcRes?.error }, 500);
  }

  return c.json(
    {
      success: true,
      data: {
        driver_id: userId,
        email,
        full_name,
        phone,
        vehicle_type,
      },
    },
    201
  );
});

// ─── 2. GET /api/b2b/drivers (Listar Repartidores de la Tienda) ──────────────
driversRoutes.get('/', async (c) => {
  const storeId = c.get('store_id' as any);
  const supabaseAdmin = createSupabaseAdmin(c.env);

  const { data, error } = await supabaseAdmin
    .from('store_drivers')
    .select('id, driver_user_id, full_name, phone, vehicle_type, is_active, created_at')
    .eq('store_id', storeId)
    .order('created_at', { ascending: false });

  if (error) {
    return c.json({ success: false, error: error.message }, 500);
  }

  return c.json({ success: true, data });
});

// ─── 3. PATCH /api/b2b/drivers/:driverUserId/toggle (Habilitar / Deshabilitar) ─
driversRoutes.patch('/:driverUserId/toggle', async (c) => {
  const storeId = c.get('store_id' as any);
  const driverUserId = c.req.param('driverUserId');
  const supabaseAdmin = createSupabaseAdmin(c.env);

  const { data: current } = await supabaseAdmin
    .from('store_drivers')
    .select('is_active')
    .eq('store_id', storeId)
    .eq('driver_user_id', driverUserId)
    .single();

  if (!current) {
    return c.json({ success: false, error: 'Repartidor no encontrado en esta tienda' }, 404);
  }

  const { data, error } = await supabaseAdmin
    .from('store_drivers')
    .update({ is_active: !current.is_active, updated_at: new Date().toISOString() })
    .eq('store_id', storeId)
    .eq('driver_user_id', driverUserId)
    .select()
    .single();

  if (error) {
    return c.json({ success: false, error: error.message }, 500);
  }

  return c.json({ success: true, data });
});

export default driversRoutes;