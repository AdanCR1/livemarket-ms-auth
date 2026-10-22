import { Hono } from 'hono';
import { createSupabaseClient } from '../utils/supabase';

const publicRoutes = new Hono();

// ─── GET /stores ─────────────────────────────────────────────────────────────
// Lista pública de tiendas, filtrable por nicho y ciudad.
// Devuelve datos enriquecidos con ciudad y departamento (para filtros del front).

publicRoutes.get('/stores', async (c) => {
  const supabase = createSupabaseClient(c.env);
  const niche = c.req.query('niche');
  const cityId = c.req.query('city_id');

  let query = supabase.from('b2b_stores').select(`
    profile_id,
    store_name,
    business_model,
    city_id,
    local_address,
    logo_url,
    is_live,
    cities (
      id,
      name,
      department_id,
      departments ( id, name )
    )
  `);

  if (niche) query = query.eq('business_model', niche);
  if (cityId) query = query.eq('city_id', Number(cityId));

  const { data, error } = await query;

  if (error) return c.json({ success: false, error: error.message }, 400);

  // Aplanar la estructura anidada para que coincida con el tipo B2BStore
  const stores = (data ?? []).map((row: any) => ({
    profile_id: row.profile_id,
    store_name: row.store_name,
    business_model: row.business_model,
    city_id: row.city_id,
    local_address: row.local_address,
    logo_url: row.logo_url,
    is_live: row.is_live,
    city_name: row.cities?.name ?? null,
    department_id: row.cities?.department_id ?? null,
    department_name: row.cities?.departments?.name ?? null,
  }));

  return c.json({ success: true, data: stores });
});

// ─── GET /stores/:id ─────────────────────────────────────────────────────────
// Metadatos de una tienda específica (para detalle público).

publicRoutes.get('/stores/:id', async (c) => {
  const storeId = c.req.param('id');
  const supabase = createSupabaseClient(c.env);

  const { data, error } = await supabase
    .from('b2b_stores')
    .select(`
      profile_id,
      store_name,
      business_model,
      city_id,
      local_address,
      logo_url,
      is_live,
      cities (
        id,
        name,
        department_id,
        departments ( id, name )
      )
    `)
    .eq('profile_id', storeId)
    .single();

  if (error) {
    const status = error.code === 'PGRST116' ? 404 : 400;
    return c.json({ success: false, error: error.message }, status);
  }

  const store = {
    profile_id: data.profile_id,
    store_name: data.store_name,
    business_model: data.business_model,
    city_id: data.city_id,
    local_address: data.local_address,
    logo_url: data.logo_url,
    is_live: data.is_live,
    city_name: (data as any).cities?.name ?? null,
    department_id: (data as any).cities?.department_id ?? null,
    department_name: (data as any).cities?.departments?.name ?? null,
  };

  return c.json({ success: true, data: store });
});

// ─── GET /departments ────────────────────────────────────────────────────────

publicRoutes.get('/departments', async (c) => {
  const supabase = createSupabaseClient(c.env);
  const { data, error } = await supabase
    .from('departments')
    .select('id, name')
    .order('id');

  if (error) return c.json({ success: false, error: error.message }, 400);
  return c.json({ success: true, data });
});

// ─── GET /departments/:deptId/cities ─────────────────────────────────────────

publicRoutes.get('/departments/:deptId/cities', async (c) => {
  const deptId = Number(c.req.param('deptId'));
  if (!Number.isInteger(deptId) || deptId < 1) {
    return c.json({ success: false, error: 'department_id inválido.' }, 400);
  }

  const supabase = createSupabaseClient(c.env);
  const { data, error } = await supabase
    .from('cities')
    .select('id, department_id, name')
    .eq('department_id', deptId)
    .order('name');

  if (error) return c.json({ success: false, error: error.message }, 400);
  return c.json({ success: true, data });
});

// En livemarket-ms-media (Worker de Hono)
app.post('/upload/store-logo', async (c) => {
  const body = await c.req.parseBody();
  const file = body['file'];

  if (!file || !(file instanceof File)) {
    return c.json({ success: false, error: 'Se requiere un archivo de imagen válido.' }, 400);
  }

  // Validar formato permitido
  const allowedTypes = ['image/jpeg', 'image/png', 'image/webp', 'image/avif'];
  if (!allowedTypes.includes(file.type)) {
    return c.json({ success: false, error: 'Formato no soportado. Usa PNG, JPG o WebP.' }, 400);
  }

  // Máximo 5MB para logos
  if (file.size > 5 * 1024 * 1024) {
    return c.json({ success: false, error: 'La imagen excede los 5MB.' }, 400);
  }

  const fileKey = `stores/logos/${crypto.randomUUID()}.webp`;
  const arrayBuffer = await file.arrayBuffer();

  // Guardar en el bucket R2
  await c.env.MEDIA_BUCKET.put(fileKey, arrayBuffer, {
    httpMetadata: { contentType: 'image/webp' },
  });

  return c.json({
    success: true,
    data: {
      url: fileKey, // Guardamos la key relativa
    },
  }, 201);
});

export default publicRoutes;