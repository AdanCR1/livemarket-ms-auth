// MS Auth: src/routes/public.ts
import { Hono } from 'hono';
import { createSupabaseClient } from '../utils/supabase';

const publicRoutes = new Hono();

publicRoutes.get('/stores', async (c) => {
  const supabase = createSupabaseClient(c.env);
  const niche = c.req.query('niche');
  const city = c.req.query('city_id');

  let query = supabase
    .from('b2b_stores')
    .select('profile_id, store_name, business_model, city_id, local_address, logo_url, is_live');

  if (niche) query = query.eq('business_model', niche);
  if (city) query = query.eq('city_id', Number(city));

  const { data, error } = await query;

  if (error) return c.json({ success: false, error: error.message }, 400);
  return c.json({ success: true, data: data ?? [] });
});

publicRoutes.get('/stores/:id', async (c) => {
  const supabase = createSupabaseClient(c.env);
  const storeId = c.req.param('id');

  const { data, error } = await supabase
    .from('b2b_stores')
    .select('profile_id, store_name, business_model, city_id, local_address, logo_url, is_live')
    .eq('profile_id', storeId)
    .single();

  if (error || !data) {
    return c.json({ success: false, error: 'Tienda no encontrada.' }, 404);
  }

  return c.json({ success: true, data });
});

export default publicRoutes;