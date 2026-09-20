// ─── Bindings de Cloudflare Workers ──────────────────────────────────────────
export interface Env {
  SUPABASE_URL: string;
  SUPABASE_ANON_KEY: string;
  SUPABASE_SERVICE_ROLE_KEY: string;
  JWT_SECRET: string;
}

// ─── Payloads de Registro ────────────────────────────────────────────────────

export interface RegisterB2BPayload {
  email: string;
  password: string;
  store_name: string;
  business_model: string;
  city_id: number;           // <- FK a la tabla cities
  local_address?: string;    // opcional, puede ser null
}

export interface RegisterB2CPayload {
  email: string;
  password: string;
  display_name?: string;
}

// ─── Payload de Login ────────────────────────────────────────────────────────

export interface LoginPayload {
  email: string;
  password: string;
}

// ─── Respuestas de la API ────────────────────────────────────────────────────

export interface ApiSuccessResponse<T = unknown> {
  success: true;
  data: T;
}

export interface ApiErrorResponse {
  success: false;
  error: string;
}

export type ApiResponse<T = unknown> = ApiSuccessResponse<T> | ApiErrorResponse;