/**
 * URL base de la API de C# (SypagoAfiliacionCuentasAPI).
 * En desarrollo: asegúrate de que la API esté corriendo (ej. en el puerto 5191).
 * Puedes definir VITE_API_URL en un archivo .env si usas otra URL.
 */
const API_BASE =
  (import.meta as unknown as { env?: { VITE_API_URL?: string } }).env?.VITE_API_URL ??
  "http://localhost:5191";

export type Credentials = {
  client_id: string;
  secret: string;
  is_constant: boolean;
};

export type SypagoConfig = {
  sypago_base_url: string;
  token_path: string;
};

async function request<T>(
  path: string,
  options?: RequestInit & { parseJson?: boolean }
): Promise<T> {
  const { parseJson = true, ...init } = options ?? {};
  const res = await fetch(`${API_BASE}${path}`, {
    headers: { "Content-Type": "application/json", ...init?.headers },
    ...init,
  });
  if (!res.ok) {
    const err = parseJson ? await res.json().catch(() => ({})) : {};
    throw new Error((err as { error?: string })?.error ?? `Error ${res.status}`);
  }
  return parseJson ? (res.json() as Promise<T>) : (undefined as unknown as T);
}

/** Obtiene las credenciales actuales (memoria o valores por defecto del backend). */
export async function getCredentials(): Promise<Credentials | null> {
  try {
    return await request<Credentials>("/api/v1/credentials");
  } catch {
    return null;
  }
}

/** Guarda credenciales en el backend (en memoria). */
export async function setCredentials(data: Credentials): Promise<void> {
  await request("/api/v1/credentials", {
    method: "POST",
    body: JSON.stringify(data),
    parseJson: false,
  });
}

/** Obtiene la configuración SyPago (URL, token path, etc.). */
export async function getConfig(): Promise<SypagoConfig> {
  return request<SypagoConfig>("/api/v1/config/sypago");
}

/** Guarda la configuración SyPago en el backend (en memoria). */
export async function setConfig(data: SypagoConfig): Promise<void> {
  await request("/api/v1/config/sypago", {
    method: "POST",
    body: JSON.stringify(data),
    parseJson: false,
  });
}

/** Obtiene el Bearer token (constante = secret; dinámico = llamada al endpoint de SyPago). */
export async function getToken(): Promise<{ access_token: string; token_type: string }> {
  return request<{ access_token: string; token_type: string }>("/api/v1/auth/token");
}

/** Guarda credenciales + config, obtiene JWT y llama a GET api/v1/user de SyPago. Devuelve el JSON del usuario. */
export async function saveAndTest(credentials: Credentials, config: SypagoConfig): Promise<unknown> {
  const res = await fetch(`${API_BASE}/api/v1/config/sypago/save-and-test`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ credentials, config }),
  });
  const text = await res.text();
  if (!res.ok) {
    const err = text ? (JSON.parse(text) as { error?: string })?.error : null;
    throw new Error(err ?? `Error ${res.status}`);
  }
  return text ? (JSON.parse(text) as unknown) : null;
}

export type SecureKeyPayload = {
  ephemeral_public_key: string;
  encrypted_symmetric_key: string;
  iv: string;
};

/** Genera una llave simétrica en claro (sin cifrar), en Base64, para copiar o usar en pruebas. */
export async function generateRawSymmetricKey(): Promise<{ raw_key_b64: string }> {
  return request<{ raw_key_b64: string }>("/api/v1/sypago/key/generate-raw");
}

/** Respuesta al obtener llave pública: llave extraída, JSON y status code que devolvió SyPago. */
export type PublicKeyResponse = {
  public_key: string;
  response_from_sypago?: unknown;
  status_code?: number;
};

/** Obtiene la llave pública del usuario desde SyPago (GET api/v1/user/key). Incluye el JSON de respuesta completo. */
export async function getPublicKey(): Promise<PublicKeyResponse> {
  return request<PublicKeyResponse>("/api/v1/sypago/user/key");
}

/** Genera llave simétrica y la cifra con la llave pública del servidor (payload para SyPago). */
export async function generateSymmetricKey(serverPublicKeyPem: string): Promise<{
  payload: SecureKeyPayload;
  raw_key_b64: string;
}> {
  return request("/api/v1/sypago/key/generate", {
    method: "POST",
    body: JSON.stringify({ server_public_key_pem: serverPublicKeyPem }),
  });
}

/** Respuesta al registrar llave: mensaje, cuerpo y status code que devolvió SyPago. */
export type RegisterKeyResponse = {
  message?: string;
  response_from_sypago?: string | null;
  status_code?: number;
};

/** Registra la llave simétrica en SyPago (POST api/v1/user/key/symetric). Devuelve mensaje y respuesta de SyPago. */
export async function registerSymmetricKey(payload: SecureKeyPayload): Promise<RegisterKeyResponse> {
  return request<RegisterKeyResponse>("/api/v1/sypago/key/register", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

/** Banco con flujo de afiliación (filtrado por HasAccountLinkingFlow desde SyPago GET api/v1/banks). */
export type BankOption = {
  code: string;
  name: string;
};

/** Respuesta explicativa: lista de bancos con flujo, status code y respuesta cruda de SyPago. */
export type BanksWithLinkingFlowResponse = {
  banks: BankOption[];
  status_code?: number;
  response_from_sypago?: unknown;
};

/** Lista de bancos con flujo de afiliación; incluye status code y respuesta de SyPago para el flujo explicativo. */
export async function getBanksWithAccountLinkingFlow(): Promise<BanksWithLinkingFlowResponse> {
  return request<BanksWithLinkingFlowResponse>("/api/v1/sypago/banks/account-linking");
}

/** Step del flujo de afiliación (next_step o elemento de steps). */
export type AffiliationStep = {
  step_name: string;
  required_data?: { name: string; [k: string]: unknown }[];
  message?: string;
  available_actions?: { action: string; link?: string; method?: string; cooldown_seconds?: number; [k: string]: unknown }[];
  link?: string;
  method?: string;
  cooldown_seconds?: number;
};

/** Definición de un campo (required_data de un step o metadata_fields). */
export type RequiredDataField = {
  name: string;
  type?: string;
  required?: boolean;
  description?: string;
  [k: string]: unknown;
};

/** initial_requirements del flow: standart ya cubiertos por el formulario base; metadata_fields son datos extra. */
export type InitialRequirements = {
  standart_required_fields?: string[];
  metadata_fields?: RequiredDataField[];
};

/** Flujo de afiliación de un banco (GET api/v1/bank/affiliate/flow). */
export type BankAffiliateFlow = {
  bank_code?: string;
  flow_type?: string;
  account_type?: string;
  initial_requirements?: InitialRequirements;
  steps?: AffiliationStep[];
};

/**
 * Solo metadata_fields y required_data del primer step son "extra" (standart_required_fields = account, document_info ya están en el formulario base).
 */
export function getExtraInitialFields(
  initial_requirements: BankAffiliateFlow["initial_requirements"],
  firstStepRequiredData: RequiredDataField[] | undefined
): RequiredDataField[] {
  const meta = initial_requirements?.metadata_fields ?? [];
  const step = firstStepRequiredData ?? [];
  const seen = new Set<string>();
  const out: RequiredDataField[] = [];
  for (const f of meta) {
    if (f.name && !seen.has(f.name)) {
      seen.add(f.name);
      out.push(f);
    }
  }
  for (const f of step) {
    if (f.name && !seen.has(f.name)) {
      seen.add(f.name);
      out.push(f);
    }
  }
  return out;
}

/** Respuesta explicativa del flow: flow, status code y respuesta cruda de SyPago. */
export type BankAffiliateFlowResponse = {
  flow?: BankAffiliateFlow | null;
  status_code?: number;
  response_from_sypago?: string | null;
};

/** Obtiene el flujo de afiliación de un banco (SyPago GET api/v1/bank/affiliate/flow). */
export async function getBankAffiliateFlow(bankCode: string, acctType = "CNTA"): Promise<BankAffiliateFlowResponse> {
  const params = new URLSearchParams({ bank_code: bankCode, acct_type: acctType });
  return request<BankAffiliateFlowResponse>(`/api/v1/sypago/bank/affiliate/flow?${params}`);
}

/** Payload inicial para POST api/v1/account/affiliate (lo que se cifra y se envía). */
export type AffiliationPayload = {
  account: { bank_code: string; type: string; number: string };
  document_info: { type: string; number: string };
  alias?: string;
  metadata?: Record<string, string>;
  [k: string]: unknown;
};

/** Request para iniciar afiliación: payload en claro + llave para que el backend cifre y envíe a SyPago. */
export type StartAffiliationRequest = {
  payload: AffiliationPayload;
  raw_key_b64: string;
};

/** Resultado de iniciar afiliación (AffiliationResult de SyPago). */
export type AffiliationResult = {
  flow_id: string | null;
  status: string;
  next_step: AffiliationStep | null;
  error?: { code: string; message: string; can_retry: boolean } | null;
  account_id?: string | null;
};

/** Inicia el flujo de afiliación: backend cifra el payload y llama a SyPago POST api/v1/account/affiliate. */
export async function startAffiliation(body: StartAffiliationRequest): Promise<AffiliationResult> {
  return request<AffiliationResult>("/api/v1/sypago/account/affiliate", {
    method: "POST",
    body: JSON.stringify(body),
  });
}

/** Procesa un step del flujo: PUT api/v1/account/affiliate/{flowId}/{stepName}. */
export async function processStep(
  flowId: string,
  stepName: string,
  body: Record<string, unknown>
): Promise<AffiliationResult> {
  return request<AffiliationResult>(`/api/v1/sypago/account/affiliate/${encodeURIComponent(flowId)}/${encodeURIComponent(stepName)}`, {
    method: "PUT",
    body: JSON.stringify(body),
  });
}

/** Ejecuta una acción del step actual: POST api/v1/account/affiliate/{flowId}/action/{actionName}. */
export async function executeAction(
  flowId: string,
  actionName: string,
  body?: Record<string, unknown>
): Promise<AffiliationResult> {
  return request<AffiliationResult>(`/api/v1/sypago/account/affiliate/${encodeURIComponent(flowId)}/action/${encodeURIComponent(actionName)}`, {
    method: "POST",
    body: JSON.stringify(body ?? {}),
  });
}
