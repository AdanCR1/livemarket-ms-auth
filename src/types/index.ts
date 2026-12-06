export interface Env {
  SUPABASE_URL: string;
  SUPABASE_ANON_KEY: string;
  SUPABASE_SERVICE_ROLE_KEY: string;
  JWT_SECRET: string;
  MS1_INTERNAL_KEY: string;
}

export interface RegisterB2BPayload {
  email: string;
  password: string;
  store_name: string;
  local_address?: string;
  logo_url?: string;
}

export interface RegisterB2CPayload {
  email: string;
  password: string;
  display_name?: string;
}

export interface LoginPayload {
  email: string;
  password: string;
}

export interface BankPayoutPayload {
  password: string;
  bank_name: string;
  account_number: string;
  account_holder: string;
  document_id: string;
  account_type: 'AHORRO' | 'CORRIENTE';
}

export interface ApiSuccessResponse<T = unknown> {
  success: true;
  data: T;
}

export interface ApiErrorResponse {
  success: false;
  error: string;
}

export type ApiResponse<T = unknown> = ApiSuccessResponse<T> | ApiErrorResponse;