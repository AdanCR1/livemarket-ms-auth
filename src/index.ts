import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { logger } from 'hono/logger';
import type { Env } from './types';
import authRoutes from './routes/auth';
import publicRoutes from './routes/public';
import driversRoutes from './routes/drivers';
import accountRoutes from './routes/account';

const app = new Hono<{ Bindings: Env }>();

// ─── Middlewares Globales ────────────────────────────────────────────────────
app.use('*', logger());
app.use('*', cors());

// ─── Health Check ────────────────────────────────────────────────────────────
app.get('/', (c) => {
  return c.json({
    service: 'livemarket-ms-auth',
    status: 'ok',
    timestamp: new Date().toISOString(),
  });
});

// ─── Rutas ───────────────────────────────────────────────────────────────────
app.route('/api/auth', authRoutes);
app.route('/api/b2b/drivers', driversRoutes);
app.route('/api/account', accountRoutes);
app.route('/api', publicRoutes);

// ─── 404 Catch-all ───────────────────────────────────────────────────────────
app.notFound((c) => {
  return c.json({ success: false, error: 'Recurso no encontrado.' }, 404);
});

// ─── Error Handler Global ────────────────────────────────────────────────────
app.onError((err, c) => {
  console.error(`[Error] ${err.message}`);
  return c.json({ success: false, error: 'Error interno del servidor.' }, 500);
});

export default app;
