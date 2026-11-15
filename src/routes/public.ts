import { Hono } from 'hono';
import type { Env } from '../types';
import { createSupabaseClient, createSupabaseAdmin } from '../utils/supabase';

const publicRoutes = new Hono<{Bindings:Env}>();

// Public capability only; driver identities and contact details remain private.
publicRoutes.get('/stores/:id/delivery', async c => {
  const id=c.req.param('id');
  if(!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id))return c.json({success:false},400);
  const db=createSupabaseAdmin(c.env);
  const store=await db.from('b2b_stores').select('profile_id').eq('profile_id',id).maybeSingle();
  if(store.error)return c.json({success:false},503);
  if(!store.data)return c.json({success:false},404);
  const drivers=await db.from('store_drivers').select('id',{count:'exact',head:true}).eq('store_id',id).eq('is_active',true);
  if(drivers.error)return c.json({success:false},503);
  c.header('Cache-Control','no-store');
  return c.json({success:true,data:{store_id:id,delivery_available:(drivers.count??0)>0}});
});

// ─── GET /stores ─────────────────────────────────────────────────────────────
// Lista pública de tiendas, filtrable por nicho y ciudad.
// Devuelve datos enriquecidos con ciudad y departamento (para filtros del front).

publicRoutes.get('/stores', async (c) => {
  c.header('Cache-Control', 'no-store');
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
  c.header('Cache-Control', 'no-store');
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

export default publicRoutes;
