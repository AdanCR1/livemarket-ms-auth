import { Hono } from 'hono';
import { createSupabaseAdmin } from '../utils/supabase';
import type { Env } from '../types';

const internalRoutes = new Hono<{ Bindings: Env }>();
const uuidRegex = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

internalRoutes.use('*', async (c, next) => {
  const expected = c.env.MS1_INTERNAL_KEY;
  const provided = c.req.header('X-Internal-Key') ?? '';
  if (!expected || !provided || !safeEqual(provided, expected)) {
    return c.json({ success: false, error: 'No autorizado' }, 401);
  }
  await next();
});

// ─── GET /api/internal/users/:userId/bank-info ──────────────────────────────
internalRoutes.get('/users/:userId/bank-info', async (c) => {
  c.header('Cache-Control', 'no-store');
  const userId = c.req.param('userId');
  if (!uuidRegex.test(userId)) {
    return c.json({ success: false, error: 'ID de usuario inválido' }, 400);
  }

  const db = createSupabaseAdmin(c.env);
  const { data, error } = await db
    .from('bank_payout_accounts')
    .select('user_id, bank_name, account_number, account_holder, document_id, account_type, updated_at')
    .eq('user_id', userId)
    .maybeSingle();

  if (error) return c.json({ success: false, error: 'Error al consultar cuenta bancaria' }, 503);
  if (!data) return c.json({ success: false, error: 'El usuario no tiene cuenta bancaria registrada' }, 404);

  return c.json({ success: true, data });
});

export default internalRoutes;