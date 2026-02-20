import { useState } from "react";
import {
  getPublicKey,
  generateRawSymmetricKey,
  generateSymmetricKey,
  registerSymmetricKey,
  type SecureKeyPayload,
  type PublicKeyResponse,
  type RegisterKeyResponse,
} from "../lib/api";

function SubSection({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <div className="rounded-lg border border-gray-200 bg-gray-50/50 p-3 sm:p-4">
      <h3 className="mb-3 text-base font-semibold text-sypago-text md:text-lg">{title}</h3>
      {children}
    </div>
  );
}

function TechNote({ children }: { children: React.ReactNode }) {
  return (
    <div className="mb-4 rounded-md border border-[#4FC3F7]/40 bg-[#4FC3F7]/5 p-3 text-sm text-gray-700 md:text-base">
      {children}
    </div>
  );
}

export default function LlaveCifrado() {
  const [symmetricKey, setSymmetricKey] = useState("");
  const [publicKeyPem, setPublicKeyPem] = useState("");
  const [publicKeySypagoResponse, setPublicKeySypagoResponse] = useState<{
    response_from_sypago?: unknown;
    status_code?: number;
  } | null>(null);
  const [payload, setPayload] = useState<SecureKeyPayload | null>(null);
  const [requestJsonVisible, setRequestJsonVisible] = useState(false);
  const [registerSypagoResponse, setRegisterSypagoResponse] = useState<RegisterKeyResponse | null>(null);
  const [loadingRawKey, setLoadingRawKey] = useState(false);
  const [loadingKey, setLoadingKey] = useState(false);
  const [loadingGenerate, setLoadingGenerate] = useState(false);
  const [loadingRegister, setLoadingRegister] = useState(false);
  const [message, setMessage] = useState<{ type: "ok" | "error"; text: string } | null>(null);

  const fetchPublicKey = async () => {
    setLoadingKey(true);
    setMessage(null);
    setPublicKeyPem("");
    setPublicKeySypagoResponse(null);
    try {
      const res = await getPublicKey();
      setPublicKeyPem(res.public_key ?? "");
      setPublicKeySypagoResponse({
        response_from_sypago: res.response_from_sypago,
        status_code: res.status_code,
      });
      if (res.public_key) setMessage({ type: "ok", text: "Llave pública obtenida. Abajo se muestra la respuesta de SyPago (status code y cuerpo)." });
    } catch (e) {
      setMessage({ type: "error", text: e instanceof Error ? e.message : "Error al obtener llave." });
    } finally {
      setLoadingKey(false);
    }
  };

  const handleGenerateRawKey = async () => {
    setLoadingRawKey(true);
    setMessage(null);
    try {
      const res = await generateRawSymmetricKey();
      setSymmetricKey(res.raw_key_b64);
      try {
        sessionStorage.setItem("sypago_raw_key_b64", res.raw_key_b64);
      } catch {
        /* ignore */
      }
      setMessage({ type: "ok", text: "Llave simétrica generada." });
    } catch (e) {
      setMessage({ type: "error", text: e instanceof Error ? e.message : "Error al generar." });
    } finally {
      setLoadingRawKey(false);
    }
  };

  const handleGenerateEncryptedPayload = async () => {
    if (!publicKeyPem.trim()) {
      setMessage({ type: "error", text: "Obtén primero la llave pública (paso 1)." });
      return;
    }
    setLoadingGenerate(true);
    setMessage(null);
    setRequestJsonVisible(false);
    try {
      const res = await generateSymmetricKey(publicKeyPem.trim());
      setPayload(res.payload);
      setSymmetricKey(res.raw_key_b64);
      try {
        sessionStorage.setItem("sypago_raw_key_b64", res.raw_key_b64);
      } catch {
        /* ignore */
      }
      setMessage({ type: "ok", text: "Payload cifrado generado. Puedes ver el JSON del request y registrarlo en SyPago (paso 3)." });
    } catch (e) {
      setMessage({ type: "error", text: e instanceof Error ? e.message : "Error al generar payload." });
    } finally {
      setLoadingGenerate(false);
    }
  };

  const handleRegister = async () => {
    if (payload) {
      setLoadingRegister(true);
      setMessage(null);
      setRegisterSypagoResponse(null);
      try {
        const res = await registerSymmetricKey(payload);
        setRegisterSypagoResponse(res);
        setMessage({ type: "ok", text: "Llave simétrica registrada en SyPago. Abajo se muestra la respuesta de SyPago (status code y cuerpo)." });
      } catch (e) {
        setMessage({ type: "error", text: e instanceof Error ? e.message : "Error al registrar." });
      } finally {
        setLoadingRegister(false);
      }
      return;
    }
    if (!symmetricKey.trim()) {
      setMessage({ type: "error", text: "Genera una llave o pega una existente para poder registrar." });
      return;
    }
    setMessage({ type: "error", text: "Si ingresaste la llave manualmente, primero obtén la llave pública y genera el payload desde el backend." });
  };

  const showRequestJson = () => {
    if (payload) setRequestJsonVisible(true);
  };

  return (
    <div className="space-y-6">
      <SubSection title="1. Llave Pública">
        <TechNote>
          <strong>Endpoint de SyPago:</strong> <code>GET api/v1/user/key</code>. Sin cuerpo; header <code>Authorization: Bearer &lt;token&gt;</code>.
          <br />
          <strong>Response (200 OK):</strong>
          <pre className="mt-1 overflow-x-auto rounded bg-white p-2 text-xs md:text-sm">{`{ "public_key": "<cadena Base64 o PEM>" }`}</pre>
          Se usa para generar el payload cifrado en el paso 2.
        </TechNote>
        <button
          type="button"
          onClick={fetchPublicKey}
          disabled={loadingKey}
          className="mb-3 rounded-lg bg-[#1976D2] px-4 py-2.5 text-base font-medium text-white hover:bg-[#1565c0] disabled:opacity-50 md:py-3 md:text-lg"
        >
          {loadingKey ? "Obteniendo…" : "Obtener llave pública"}
        </button>
        {publicKeyPem && (
          <>
            <p className="mb-2 text-sm font-medium text-gray-700 md:text-base">Llave pública extraída (para uso en el paso 2):</p>
            <pre className="max-h-48 overflow-auto rounded border border-gray-200 bg-white p-3 text-left font-mono text-sm text-gray-700 whitespace-pre-wrap break-all md:text-base">
              {publicKeyPem}
            </pre>
          </>
        )}
        {publicKeySypagoResponse && (
          <details open className="mt-4 rounded-lg border border-gray-200 bg-white">
            <summary className="cursor-pointer list-none px-4 py-3 text-base font-medium text-sypago-text md:text-lg">
              Respuesta de SyPago — GET api/v1/user/key
            </summary>
            <div className="border-t border-gray-200">
              {publicKeySypagoResponse.status_code != null && (
                <p className="border-b border-gray-200 bg-gray-100 px-4 py-2 font-mono text-sm font-medium text-gray-800 md:text-base">
                  Status code: <span className="text-[#1976D2]">{publicKeySypagoResponse.status_code}</span>
                </p>
              )}
              <pre className="max-h-80 overflow-auto bg-gray-900 p-4 font-mono text-sm text-gray-100 md:text-base">
                {publicKeySypagoResponse.response_from_sypago !== undefined &&
                publicKeySypagoResponse.response_from_sypago !== null
                  ? typeof publicKeySypagoResponse.response_from_sypago === "object"
                    ? JSON.stringify(publicKeySypagoResponse.response_from_sypago, null, 2)
                    : String(publicKeySypagoResponse.response_from_sypago)
                  : "—"}
              </pre>
            </div>
          </details>
        )}
      </SubSection>

      <SubSection title="2. Gestión de Llave Simétrica">
        <TechNote>
          <strong>Formato de la llave:</strong> Base64 de exactamente <strong>32 bytes (256 bits)</strong>. Se usará después para cifrar el cuerpo del inicio de afiliación (POST api/v1/account/affiliate). Puedes generar una aquí y copiarla para probar, o pegar una que ya tengas.
        </TechNote>
        <textarea
          value={symmetricKey}
          onChange={(e) => setSymmetricKey(e.target.value)}
          placeholder="Llave simétrica en Base64 (32 bytes). Genera una con el botón o pégala aquí."
          rows={3}
          className="mb-3 w-full rounded-lg border border-gray-300 px-3 py-2.5 font-mono text-sm text-sypago-text placeholder-gray-400 focus:border-[#1976D2] focus:outline-none focus:ring-1 focus:ring-[#1976D2] md:text-base"
        />
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={handleGenerateRawKey}
            disabled={loadingRawKey}
            className="rounded-lg bg-[#1976D2] px-4 py-2.5 text-base font-medium text-white hover:bg-[#1565c0] disabled:opacity-50 md:py-3 md:text-lg"
          >
            {loadingRawKey ? "Generando…" : "Generar y ver llave simétrica"}
          </button>
          <button
            type="button"
            onClick={handleGenerateEncryptedPayload}
            disabled={loadingGenerate || !publicKeyPem.trim()}
            className="rounded-lg border border-[#1976D2] bg-white px-4 py-2.5 text-base font-medium text-[#1976D2] hover:bg-[#1976D2]/10 disabled:opacity-50 md:py-3 md:text-lg"
          >
            {loadingGenerate ? "Generando…" : "Generar payload cifrado para SyPago"}
          </button>
        </div>
        {!publicKeyPem && (
          <p className="mt-2 text-sm text-amber-600 md:text-base">Para el payload cifrado, obtén antes la llave pública (paso 1).</p>
        )}
      </SubSection>

      <SubSection title="3. Ejecución de Request">
        <TechNote>
          <strong>Endpoint de SyPago:</strong> <code>POST api/v1/user/key/symetric</code>. Recibe la llave simétrica cifrada y la asocia al usuario.
          <br />
          <strong>Body (JSON) enviado a SyPago:</strong>
          <pre className="mt-1 overflow-x-auto rounded bg-white p-2 text-xs md:text-sm">{`{
  "ephemeral_public_key": "<string Base64>",
  "encrypted_symmetric_key": "<string Base64>",
  "iv": "<string Base64, 16-32 caracteres>"
}`}</pre>
          Todos los campos obligatorios y en Base64 válido. <strong>Response 200 OK:</strong> llave guardada (cuerpo vacío o mensaje). <strong>400:</strong> cuerpo vacío o formato inválido. <strong>403:</strong> no autorizado.
        </TechNote>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={showRequestJson}
            disabled={!payload}
            className="rounded-lg border border-[#1976D2] bg-white px-4 py-2.5 text-base font-medium text-[#1976D2] hover:bg-[#1976D2]/10 disabled:opacity-50 md:py-3 md:text-lg"
          >
            Generar y ver JSON del request
          </button>
          <button
            type="button"
            onClick={handleRegister}
            disabled={loadingRegister || (!payload && !symmetricKey.trim())}
            className="rounded-lg bg-[#1976D2] px-4 py-2.5 text-base font-medium text-white hover:bg-[#1565c0] disabled:opacity-50 md:py-3 md:text-lg"
          >
            {loadingRegister ? "Enviando…" : "Registrar llave simétrica en SyPago"}
          </button>
        </div>
        {!payload && (
          <p className="mt-2 text-sm text-amber-600 md:text-base">Genera el payload cifrado en el paso 2 (segundo botón) para ver el JSON y registrar.</p>
        )}

        {requestJsonVisible && payload && (
          <details open className="mt-4 rounded-lg border border-gray-200 bg-white">
            <summary className="cursor-pointer list-none px-4 py-3 text-base font-medium text-sypago-text md:text-lg">
              Request enviado a SyPago — Body de POST api/v1/user/key/symetric
            </summary>
            <pre className="max-h-80 overflow-auto border-t border-gray-200 bg-gray-900 p-4 text-left font-mono text-sm text-gray-100 md:text-base">
              {JSON.stringify(payload, null, 2)}
            </pre>
          </details>
        )}
        {registerSypagoResponse && (
          <details open className="mt-4 rounded-lg border border-emerald-200 bg-emerald-50/50">
            <summary className="cursor-pointer list-none px-4 py-3 text-base font-medium text-sypago-text md:text-lg">
              Respuesta de SyPago — POST api/v1/user/key/symetric
            </summary>
            <div className="border-t border-emerald-200">
              {registerSypagoResponse.status_code != null && (
                <p className="border-b border-emerald-200 bg-emerald-100/80 px-4 py-2 font-mono text-sm font-medium text-gray-800 md:text-base">
                  Status code: <span className="text-[#1976D2]">{registerSypagoResponse.status_code}</span>
                </p>
              )}
              <pre className="max-h-80 overflow-auto bg-gray-900 p-4 font-mono text-sm text-gray-100 md:text-base">
                {registerSypagoResponse.response_from_sypago != null && registerSypagoResponse.response_from_sypago !== ""
                  ? (() => {
                      const raw = registerSypagoResponse.response_from_sypago;
                      if (typeof raw === "string") {
                        try {
                          return JSON.stringify(JSON.parse(raw), null, 2);
                        } catch {
                          return raw;
                        }
                      }
                      return JSON.stringify(registerSypagoResponse.response_from_sypago, null, 2);
                    })()
                  : "(cuerpo vacío)"}
              </pre>
            </div>
          </details>
        )}
      </SubSection>

      {message && (
        <p className={`max-w-full break-words text-base md:text-lg ${message.type === "ok" ? "text-green-600" : "text-red-600"}`}>
          {message.text}
        </p>
      )}
    </div>
  );
}
