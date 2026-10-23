import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { logger } from 'hono/logger';
import type { Env } from './types';
import authRoutes from './routes/auth';
import publicRoutes from './routes/public';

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

// ─── Rutas de Autenticación ──────────────────────────────────────────────────

app.route('/api/auth', authRoutes);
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

// 1. Endpoint público para logos (DEBE ir ANTES del middleware de autenticación)
app.post('/upload/store-logo', async (c) => {
  const body = await c.req.parseBody();
  const file = body['file'];

  if (!file || !(file instanceof File)) {
    return c.json({ success: false, error: 'Se requiere un archivo de imagen válido.' }, 400);
  }

  const allowedTypes = ['image/jpeg', 'image/png', 'image/webp', 'image/avif'];
  if (!allowedTypes.includes(file.type)) {
    return c.json({ success: false, error: 'Formato no soportado. Usa PNG, JPG o WebP.' }, 400);
  }

  if (file.size > 5 * 1024 * 1024) {
    return c.json({ success: false, error: 'La imagen excede el límite de 5MB.' }, 400);
  }

  const fileKey = `stores/logos/${crypto.randomUUID()}.webp`;
  const arrayBuffer = await file.arrayBuffer();

  await c.env.MEDIA_BUCKET.put(fileKey, arrayBuffer, {
    httpMetadata: { contentType: 'image/webp' },
  });

  return c.json({
    success: true,
    data: { url: fileKey },
  }, 201);
});

// 2. Middleware de autenticación para el resto de rutas privadas (ej. product-media)
app.use('/upload/product-media/*', authMiddleware);
// o si usabas app.use('*', authMiddleware), excluye el path:
// app.use('*', async (c, next) => {
//   if (c.req.path === '/upload/store-logo') return next();
//   return authMiddleware(c, next);
// });

export default app;
