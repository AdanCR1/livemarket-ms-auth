import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { logger } from 'hono/logger';
import type { Env } from './types';
import authRoutes from './routes/auth';
import publicRoutes from './routes/public';
import accountRoutes from './routes/account';
import internalRoutes from './routes/internal';

const app = new Hono<{ Bindings: Env }>();

app.use('*', logger());
app.use('*', cors());

app.get('/', (c) => {
  return c.json({
    service: 'livemarket-ms-auth',
    version: '2.0',
    status: 'ok',
    timestamp: new Date().toISOString(),
  });
});

app.route('/api/auth', authRoutes);
app.route('/api/account', accountRoutes);
app.route('/api/internal', internalRoutes);
app.route('/api', publicRoutes);

app.notFound((c) => {
  return c.json({ success: false, error: 'Recurso no encontrado.' }, 404);
});

app.onError((err, c) => {
  console.error(`[Error] ${err.message}`);
  return c.json({ success: false, error: 'Error interno del servidor.' }, 500);
});

export default app;