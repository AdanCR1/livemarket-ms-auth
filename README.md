# LiveMarket — Microservicio de autenticación

Microservicio de autenticación y datos públicos de LiveMarket, una plataforma SaaS multi-inquilino. Está construido con [Hono](https://hono.dev/) y se ejecuta en [Cloudflare Workers](https://workers.cloudflare.com/); utiliza [Supabase](https://supabase.com/) para autenticación y acceso a datos.

## Funcionalidades

- Registro de comercios B2B y consumidores B2C.
- Creación de usuarios en Supabase Auth y ejecución de transacciones de registro mediante funciones RPC.
- Eliminación del usuario de Auth si falla la función RPC de registro.
- Inicio de sesión con email y contraseña y emisión de un JWT propio con vigencia de 24 horas.
- Validación sin estado de sesiones propias emitidas por el microservicio.
- Consulta y actualización de la identidad del usuario para cuentas B2B y B2C.
- Actualización del estado público Live de una tienda B2B.
- Consulta pública de tiendas, departamentos y ciudades.
- Consulta pública de disponibilidad de entregas sin exponer datos personales de repartidores.
- Middleware global de CORS y registro de solicitudes.
- Respuestas JSON con formato común de éxito (`success: true`) o error (`success: false`).

## Requisitos

- Node.js y pnpm.
- Un proyecto Supabase configurado con las tablas, relaciones y funciones RPC descritas en [Configuración de Supabase](#configuración-de-supabase).
- Una cuenta de Cloudflare para desplegar el Worker.

## Instalación y desarrollo local

Instala las dependencias:

```bash
pnpm install
```

Crea un archivo `.dev.vars` en la raíz del proyecto con las credenciales locales del Worker:

```dotenv
SUPABASE_URL=https://tu-proyecto.supabase.co
SUPABASE_ANON_KEY=tu-anon-key
SUPABASE_SERVICE_ROLE_KEY=tu-service-role-key
JWT_SECRET=un-secreto-aleatorio-y-seguro
```

No agregues `.dev.vars` ni sus valores al control de versiones. Inicia el servidor local:

```bash
pnpm dev
```

Wrangler mostrará la dirección local, normalmente `http://localhost:8787`.

## Configuración de Supabase

El servicio espera estas variables de entorno:

| Variable | Uso |
| --- | --- |
| `SUPABASE_URL` | URL del proyecto Supabase. |
| `SUPABASE_ANON_KEY` | Clave usada para el inicio de sesión y las consultas públicas. |
| `SUPABASE_SERVICE_ROLE_KEY` | Clave administrativa usada para crear y eliminar usuarios durante el registro. |
| `JWT_SECRET` | Secreto usado para firmar los JWT propios del servicio. |

La clave `SUPABASE_SERVICE_ROLE_KEY` tiene privilegios elevados y debe mantenerse secreta; configúrala solo como variable local o secreto del Worker. En Cloudflare, configura cada valor con `pnpm exec wrangler secret put NOMBRE_DE_VARIABLE` (por ejemplo, `pnpm exec wrangler secret put JWT_SECRET`).

Además de Supabase Auth, el código utiliza:

- Las tablas `profiles` (incluidas las columnas `role` y `full_name`), `b2b_stores`, `b2c_customers` y `store_drivers`.
- Las tablas `cities` y `departments`, relacionadas para obtener ciudad y departamento de cada tienda.
- La función RPC `register_b2b_transaction`, invocada con `user_id`, `s_name`, `b_model`, `cty_id`, `l_address` y `l_url`.
- La función RPC `register_b2c_transaction`, invocada con `user_id` y `d_name`.
- La función RPC `register_driver_transaction`, invocada con `p_user_id`, `p_store_id`, `p_full_name`, `p_phone` y `p_vehicle_type`.

Las funciones RPC deben crear los perfiles y datos de negocio correspondientes. Este servicio no incluye migraciones ni la definición SQL de esas tablas o funciones.

## API

Todas las respuestas se sirven en JSON. Las rutas de autenticación están bajo `/api/auth`; las rutas de gestión B2B protegidas están bajo `/api/b2b`; y las rutas de consulta pública están bajo `/api`.

| Método | Ruta | Descripción |
| --- | --- | --- |
| `GET` | `/` | Estado del servicio. |
| `POST` | `/api/auth/register/b2b` | Registro de un comercio. |
| `POST` | `/api/auth/register/b2c` | Registro de un consumidor. |
| `POST` | `/api/auth/login` | Inicio de sesión y emisión de JWT. |
| `GET` | `/api/auth/session` | Valida una sesión JWT emitida por MS1. |
| `POST` | `/api/b2b/drivers/create` | Crea un repartidor asociado a la tienda autenticada. |
| `GET` | `/api/b2b/drivers` | Lista los repartidores de la tienda autenticada. |
| `PATCH` | `/api/b2b/drivers/:driverUserId/toggle` | Activa o desactiva un repartidor de la tienda autenticada. |
| `GET` | `/api/account/me` | Obtiene la identidad de la cuenta autenticada B2B o B2C. |
| `PATCH` | `/api/account/me` | Actualiza el nombre completo de la cuenta autenticada B2B o B2C. |
| `PATCH` | `/api/account/live` | Actualiza el estado público Live de una tienda B2B. |
| `GET` | `/api/stores` | Lista tiendas públicas; admite filtros. |
| `GET` | `/api/stores/:id` | Obtiene una tienda por su ID de perfil. |
| `GET` | `/api/stores/:id/delivery` | Indica si una tienda tiene repartidores activos. |
| `GET` | `/api/departments` | Lista departamentos. |
| `GET` | `/api/departments/:deptId/cities` | Lista las ciudades de un departamento. |

### Estado del servicio

`GET /` responde `200`:

```json
{
  "service": "livemarket-ms-auth",
  "status": "ok",
  "timestamp": "2026-01-01T00:00:00.000Z"
}
```

### Registro B2B

`POST /api/auth/register/b2b`

```json
{
  "email": "tienda@example.com",
  "password": "miPassword123",
  "store_name": "Mi tienda",
  "business_model": "tecnologia",
  "city_id": 5,
  "local_address": "Calle 10 # 20-30",
  "logo_url": "https://example.com/logo.png"
}
```

`email`, `password`, `store_name`, `business_model` y `city_id` son obligatorios. El email debe tener un formato válido, la contraseña debe tener al menos 6 caracteres, los textos requeridos no pueden estar vacíos y `city_id` debe ser un entero positivo. `local_address` y `logo_url` son opcionales.

Si el registro se completa, responde `201`:

```json
{
  "success": true,
  "data": {
    "user_id": "uuid-del-usuario",
    "email": "tienda@example.com",
    "message": "Registro B2B completado exitosamente."
  }
}
```

### Registro B2C

`POST /api/auth/register/b2c`

```json
{
  "email": "cliente@example.com",
  "password": "miPassword123",
  "display_name": "Juan Pérez"
}
```

`email` y `password` son obligatorios, con las mismas reglas de formato y longitud indicadas para B2B. `display_name` es opcional. Si el registro se completa, responde `201` con `user_id`, `email` y `message` dentro de `data`.

### Inicio de sesión

`POST /api/auth/login`

```json
{
  "email": "usuario@example.com",
  "password": "miPassword123"
}
```

Al autenticar las credenciales con Supabase, el servicio consulta el rol en `profiles` y, para usuarios B2B, el modelo de negocio en `b2b_stores`. Responde con un JWT propio en `access_token`; los tokens de sesión de Supabase no se devuelven.

```json
{
  "success": true,
  "data": {
    "access_token": "jwt-personalizado",
    "user_id": "uuid-del-usuario",
    "email": "usuario@example.com",
    "role": "B2B",
    "full_name": "Nombre mostrado"
  }
}
```

El JWT vence en 24 horas. Incluye los claims `sub`, `store_id`, `role`, `iss`, `iat` y `exp`; para usuarios B2B también incluye `business_model` cuando se encuentra la tienda. El emisor (`iss`) es `ms1-auth`.

### Validación de sesión

`GET /api/auth/session` requiere `Authorization: Bearer <JWT>` y no acepta cuerpo. El servicio valida la firma HS256, el emisor `ms1-auth`, la expiración y la estructura de los claims. Los roles admitidos son `B2B`, `B2C`, `DRIVER` y `ADMIN`; para cuentas B2B exige además `store_id`.

Una sesión válida responde `200`:

```json
{
  "success": true
}
```

Una sesión ausente, inválida o expirada responde `401` con `{"success": false, "error": "Sesión inválida"}` y la cabecera `Cache-Control: no-store`.

### Repartidores B2B

Las rutas bajo `/api/b2b/drivers` requieren un JWT válido emitido para un usuario con `role: "B2B"` y se usan para gestionar los repartidores asociados a la tienda autenticada.

- `POST /api/b2b/drivers/create` crea un usuario de tipo `DRIVER` en Supabase Auth y lo asocia a la tienda actual mediante la función RPC `register_driver_transaction`.
- `GET /api/b2b/drivers` devuelve la lista de repartidores activos e inactivos de la tienda, con su `driver_user_id`, `full_name`, `phone`, `vehicle_type` y `is_active`.
- `PATCH /api/b2b/drivers/:driverUserId/toggle` alterna el estado `is_active` del repartidor indicado para esa tienda.

Ejemplo de creación:

```json
{
  "email": "driver@example.com",
  "password": "miPassword123",
  "full_name": "Ana Gómez",
  "phone": "3001234567",
  "vehicle_type": "MOTORCYCLE"
}
```

`vehicle_type` es opcional y acepta `MOTORCYCLE`, `BICYCLE` o `CAR`. Si se crea correctamente, la respuesta devuelve `201` con `driver_id`, `email`, `full_name`, `phone` y `vehicle_type` dentro de `data`.

### Identidad de la cuenta

Las rutas bajo `/api/account/me` requieren un JWT válido emitido por MS1 para una cuenta B2B o B2C.

- `GET /api/account/me` devuelve `id`, `role`, `email` y `full_name`.
- `PATCH /api/account/me` acepta el campo `full_name` y exige entre 3 y 120 caracteres.

Para cuentas B2B el nombre se guarda en `user_metadata.full_name` de Supabase Auth. Para cuentas B2C se guarda en `b2c_customers.display_name`. Ambas rutas responden con `Cache-Control: no-store`.

```json
{
  "success": true,
  "data": {
    "id": "uuid-del-usuario",
    "role": "B2C",
    "email": "cliente@example.com",
    "full_name": "Nombre Apellido"
  }
}
```

### Estado público Live

`PATCH /api/account/live` requiere un JWT B2B vigente cuyo `sub` y `store_id` identifiquen la misma tienda. El cuerpo debe contener únicamente `is_live` como valor booleano.

```json
{
  "is_live": true
}
```

La respuesta incluye el perfil y el estado persistido:

```json
{
  "success": true,
  "data": {
    "profile_id": "uuid-del-perfil",
    "is_live": true
  }
}
```

### Tiendas públicas

- `GET /api/stores` acepta los parámetros de consulta opcionales `niche` (filtra por `business_model`) y `city_id` (filtra por ciudad). Responde con `data` como una lista de tiendas; cada elemento incluye los datos de tienda y los nombres de ciudad y departamento.
- `GET /api/stores/:id` busca una tienda por `profile_id`. Responde con `data` como un objeto de tienda con esos mismos campos enriquecidos.
- `GET /api/stores/:id/delivery` consulta si existen repartidores activos asociados a la tienda. Responde con `store_id` y `delivery_available`; no expone identidades ni datos de contacto de repartidores.

Los campos de tienda son `profile_id`, `store_name`, `business_model`, `city_id`, `local_address`, `logo_url`, `is_live`, `city_name`, `department_id` y `department_name`. Los datos de ciudad o departamento pueden ser `null`.
Las respuestas de `/api/stores` y `/api/stores/:id` incluyen `Cache-Control: no-store` para evitar datos de disponibilidad y estado Live obsoletos.

Ejemplo de filtro:

```text
GET /api/stores?niche=tecnologia&city_id=5
```

### Departamentos y ciudades

- `GET /api/departments` responde con `data` como una lista de `{ "id", "name" }`.
- `GET /api/departments/:deptId/cities` requiere un `deptId` entero positivo y responde con `data` como una lista de `{ "id", "department_id", "name" }`.

### Errores

Las respuestas de error tienen la forma `{"success": false, "error": "..."}`. Los payloads inválidos responden `400`; las credenciales incorrectas, `401`; y los errores internos, de registro o de Supabase pueden responder `500`. El registro devuelve `409` si Supabase informa que el usuario ya existe; una tienda inexistente responde `404`.

## Despliegue

Una vez configurados los secretos en Cloudflare, despliega el Worker con:

```bash
pnpm deploy
```

El comando ejecuta `wrangler deploy --minify`. La configuración del Worker, incluida la fecha de compatibilidad y su punto de entrada, está en [`wrangler.jsonc`](./wrangler.jsonc).

## Estructura del proyecto

```text
livemarket-ms-auth/
├── src/
│   ├── index.ts              # Aplicación Hono, middlewares y rutas principales
│   ├── routes/
│   │   ├── auth.ts           # Registro B2B/B2C e inicio de sesión
│   │   ├── account.ts        # Identidad de cuenta y estado Live
│   │   ├── drivers.ts        # Gestión de repartidores para comercios B2B
│   │   └── public.ts         # Consultas públicas de tiendas y ubicaciones
│   ├── types/
│   │   └── index.ts          # Tipos de entorno, payloads y respuestas
│   └── utils/
│       └── supabase.ts       # Clientes Supabase público y administrativo
├── wrangler.jsonc             # Configuración de Cloudflare Workers
├── tsconfig.json              # Configuración de TypeScript
├── package.json
└── README.md
```
## Identidad de la cuenta en MarketCloud

`src/index.ts` registra `src/routes/account.ts`. Antes, `/api/account/me` devolvía 404. Ahora acepta GET sin cuerpo y PATCH con `{"full_name":"Nombre Apellido"}` (3–120 caracteres). Ambos devuelven `{"success":true,"data":{"id":"<UUID>","role":"B2C","email":"<EMAIL>","full_name":"Nombre Apellido"}}`.

Se requiere Bearer JWT de MS1 con firma HS256, emisor `ms1-auth` y expiración vigente. Solo B2B y B2C pueden operar sobre el `sub` firmado. El correo viene de Supabase Auth. Para B2B se guarda el nombre en `user_metadata.full_name` y para B2C en `b2c_customers.display_name`. Los códigos son 400 para nombre inválido, 401 para sesión inválida, 403 para perfil no autorizado, 404 al editar sin fila B2C y 503 ante fallo del servicio de datos.

Reutiliza `JWT_SECRET`, `SUPABASE_URL` y `SUPABASE_SERVICE_ROLE_KEY` desde `c.env` de Wrangler. DEV usa los bindings locales. El cambio no requiere SQL ni cron. Para revertir, retirar el montaje y el archivo de ruta. Login, registro y flota conservan sus contratos. Astro usa esta ruta para perfil y checkout.

```sh
pnpm dev --port 8787
curl -i http://localhost:8787/api/account/me
curl -i -H 'Authorization: Bearer <JWT>' http://localhost:8787/api/account/me
curl -i -X PATCH -H 'Authorization: Bearer <JWT>' -H 'Content-Type: application/json' -d '{"full_name":"Nombre Apellido"}' http://localhost:8787/api/account/me
```

Esperar 401 sin JWT y 200 en GET/PATCH con una cuenta DEV B2B o B2C. Repetir GET tras PATCH y verificar persistencia. Validar 400 con nombre corto y 403 con DRIVER.
