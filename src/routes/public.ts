import { Hono } from 'hono';
import type { Env } from '../types';
import { createSupabaseClient } from '../utils/supabase';

const publicRoutes = new Hono<{ Bindings: Env }>();
const uuidRegex = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

// ─── GET /api/stores ────────────────────────────────────────────────────────
publicRoutes.get('/stores', async (c) => {
  c.header('Cache-Control', 'no-store');
  const supabase = createSupabaseClient(c.env);

  const { data, error } = await supabase
    .from('b2b_stores')
    .select('profile_id, store_name, city, local_address, logo_url, created_at')
    .order('created_at', { ascending: false });

  if (error) return c.json({ success: false, error: error.message }, 400);
  return c.json({ success: true, data: data ?? [] });
});

// ─── GET /api/stores/:id ────────────────────────────────────────────────────
publicRoutes.get('/stores/:id', async (c) => {
  c.header('Cache-Control', 'no-store');
  const storeId = c.req.param('id');
  if (!uuidRegex.test(storeId)) {
    return c.json({ success: false, error: 'ID de tienda inválido.' }, 400);
  }

  const supabase = createSupabaseClient(c.env);
  const { data, error } = await supabase
    .from('b2b_stores')
    .select('profile_id, store_name, city, local_address, logo_url, created_at')
    .eq('profile_id', storeId)
    .maybeSingle();

  if (error) return c.json({ success: false, error: error.message }, 400);
  if (!data) return c.json({ success: false, error: 'Tienda no encontrada.' }, 404);

  return c.json({ success: true, data });
});

export default publicRoutes;