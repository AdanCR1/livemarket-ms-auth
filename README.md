# LiveMarket — Microservicio de Autenticación (MS-Auth)

Microservicio de autenticación para la plataforma SaaS multi-inquilino **LiveMarket**. Construido con **Hono.js** sobre **Cloudflare Workers**, utilizando **Supabase** como backend de autenticación y base de datos.

## Características

- Registro de comercios B2B con creación transaccional de tienda, modelo de negocio y plan.
- Registro de consumidores B2C con perfil simplificado.
- Login con autenticación por email/password y retorno de JWT + rol del usuario.
- Rollback automático de usuario en caso de fallo en las transacciones RPC.
- Validación estricta de payloads en cada endpoint.
- CORS y logging habilitados por defecto.

## Estructura del Proyecto

```
livemarket-ms-auth/
├── src/
│   ├── index.ts              # Entry point — Hono app, middlewares y rutas
│   ├── routes/
│   │   └── auth.ts           # Controladores de /api/auth/*
│   ├── types/
│   │   └── index.ts          # Interfaces TypeScript (Env, Payloads, Responses)
│   └── utils/
│       └── supabase.ts       # Helpers para instanciar el cliente de Supabase
├── wrangler.jsonc             # Configuración de Cloudflare Workers
├── tsconfig.json              # Configuración de TypeScript
├── package.json
└── README.md
```

## Endpoints

| Método | Ruta                       | Descripción                          |
| ------ | -------------------------- | ------------------------------------ |
| GET    | `/`                        | Health check del servicio            |
| POST   | `/api/auth/register/b2b`   | Registro de comercio (B2B)           |
| POST   | `/api/auth/register/b2c`   | Registro de consumidor (B2C)         |
| POST   | `/api/auth/login`          | Inicio de sesión con email/password  |

### POST `/api/auth/register/b2b`

```json
{
  "email": "tecno@tienda.com",
  "password": "miPassword123",
  "store_name": "Mi tecno Tienda",
  "business_model": "tecnologia",
  "city_id": 5 
}
```

### POST `/api/auth/register/b2c`

```json
{
  "email": "cliente@email.com",
  "password": "miPassword123",
  "display_name": "Juan Pérez"
}
```

### POST `/api/auth/login`

```json
{
  "email": "usuario@email.com",
  "password": "miPassword123"
}
```

**Respuesta exitosa:**

```json
{
  "success": true,
  "data": {
    "access_token": "eyJhbGciOiJIUzI1NiIs...",
    "refresh_token": "v1.MTA...",
    "expires_in": 3600,
    "user_id": "uuid-del-usuario",
    "email": "usuario@email.com",
    "role": "b2b_owner"
  }
}
```

## Configuración del Entorno Local

### 1. Variables de entorno (`.dev.vars`)

Crea un archivo `.dev.vars` en la raíz del proyecto. Este archivo es leído automáticamente por `wrangler dev` y **no debe versionarse** (ya está en `.gitignore`).

```env
SUPABASE_URL=https://tu-proyecto.supabase.co
SUPABASE_ANON_KEY=eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...
SUPABASE_SERVICE_ROLE_KEY=eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...
```

> ⚠️ Obtén estos valores desde el dashboard de tu proyecto en [Supabase](https://app.supabase.com/) → **Settings** → **API**.

### 2. Funciones RPC en Supabase

Este microservicio asume que existen las siguientes funciones RPC en tu base de datos Supabase:

- `register_b2b_transaction(user_id UUID, s_name TEXT, b_model TEXT, p_type TEXT)` — Crea la tienda, perfil y asignaciones de plan dentro de una transacción.
- `register_b2c_transaction(user_id UUID, d_name TEXT)` — Crea el perfil de consumidor dentro de una transacción.

Además, debe existir una tabla `profiles` con al menos las columnas `id` (UUID, FK a `auth.users`) y `role` (TEXT), con RLS configurado para lectura pública.

## Comandos

### Instalar dependencias

```bash
pnpm install
```

### Levantar el entorno de desarrollo

```bash
pnpm dev
```

El worker estará disponible en `http://localhost:8787`.

### Desplegar a Cloudflare

```bash
pnpm deploy
```

> Asegúrate de configurar los secrets en Cloudflare antes del deploy:
>
> ```bash
> npx wrangler secret put SUPABASE_URL
> npx wrangler secret put SUPABASE_ANON_KEY
> npx wrangler secret put SUPABASE_SERVICE_ROLE_KEY
> ```

## Tecnologías

- [Hono.js](https://hono.dev/) — Framework ultraligero para edge runtimes
- [Cloudflare Workers](https://workers.cloudflare.com/) — Plataforma serverless en el edge
- [Supabase](https://supabase.com/) — Auth + PostgreSQL como servicio
