import { useEffect, useState } from "react";
import {
  getCredentials,
  getConfig,
  saveAndTest,
  type Credentials,
  type SypagoConfig,
} from "../lib/api";

type Props = { onConfigSuccess?: () => void };

export default function ConfigSypago({ onConfigSuccess }: Props) {
  const [url, setUrl] = useState("");
  const [clientId, setClientId] = useState("");
  const [secret, setSecret] = useState("");
  const [apiFija, setApiFija] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ type: "ok" | "error"; text: string } | null>(null);
  const [userJson, setUserJson] = useState<unknown | null>(null);

  const load = async () => {
    setLoading(true);
    setMessage(null);
    setUserJson(null);
    try {
      const [creds, config] = await Promise.all([getCredentials(), getConfig()]);
      if (creds) {
        setClientId(creds.client_id);
        setSecret(creds.secret);
        setApiFija(creds.is_constant);
      }
      setUrl(config.sypago_base_url ?? "");
    } catch (e) {
      setMessage({ type: "error", text: "No se pudo cargar la configuración. ¿Está la API en marcha?" });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const saveAndProbar = async () => {
    setSaving(true);
    setMessage(null);
    setUserJson(null);
    try {
      const credentials: Credentials = {
        client_id: clientId.trim(),
        secret: secret.trim(),
        is_constant: apiFija,
      };
      const config: SypagoConfig = {
        sypago_base_url: url.trim(),
        token_path: "api/v1/auth/token",
      };
      const data = await saveAndTest(credentials, config);
      setUserJson(data);
      setMessage({ type: "ok", text: "Configuración guardada y conexión con SyPago correcta." });
      onConfigSuccess?.();
    } catch (e) {
      setMessage({
        type: "error",
        text: e instanceof Error ? e.message : "Error al guardar o probar.",
      });
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="text-sypago-text text-base md:text-lg">Cargando configuración…</div>
    );
  }

  return (
    <div className="space-y-4">
      <div>
        <label className="block text-base font-medium text-sypago-text mb-1 md:text-lg">
          URL de SyPago
        </label>
        <input
          type="url"
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          placeholder="https://pruebas.sypago.net:8086"
          className="w-full rounded-lg border border-gray-300 px-3 py-2.5 text-base text-sypago-text placeholder-gray-400 focus:border-[#1976D2] focus:outline-none focus:ring-1 focus:ring-[#1976D2] md:text-lg"
        />
      </div>
      <div>
        <label className="block text-base font-medium text-sypago-text mb-1 md:text-lg">
          Client ID
        </label>
        <input
          type="text"
          value={clientId}
          onChange={(e) => setClientId(e.target.value)}
          placeholder="Ej: sycom"
          className="w-full rounded-lg border border-gray-300 px-3 py-2.5 text-base text-sypago-text placeholder-gray-400 focus:border-[#1976D2] focus:outline-none focus:ring-1 focus:ring-[#1976D2] md:text-lg"
        />
      </div>
      <div>
        <label className="block text-base font-medium text-sypago-text mb-1 md:text-lg">
          Secret
        </label>
        <input
          type="password"
          value={secret}
          onChange={(e) => setSecret(e.target.value)}
          placeholder="Tu secret"
          className="w-full rounded-lg border border-gray-300 px-3 py-2.5 text-base text-sypago-text placeholder-gray-400 focus:border-[#1976D2] focus:outline-none focus:ring-1 focus:ring-[#1976D2] md:text-lg"
        />
      </div>
      <div className="flex items-center gap-2">
        <input
          id="api-fija"
          type="checkbox"
          checked={apiFija}
          onChange={(e) => setApiFija(e.target.checked)}
          className="h-5 w-5 rounded border-gray-300 text-[#1976D2] focus:ring-[#1976D2] md:h-5"
        />
        <label htmlFor="api-fija" className="text-base text-sypago-text md:text-lg">
          API fija (usar el Secret directamente como JWT)
        </label>
      </div>
      {message && (
        <p
          className={`max-w-full break-words text-base md:text-lg ${message.type === "ok" ? "text-green-600" : "text-red-600"}`}
        >
          {message.text}
        </p>
      )}
      <button
        type="button"
        onClick={saveAndProbar}
        disabled={saving}
        className="w-full rounded-lg bg-[#1976D2] px-4 py-3 font-medium text-base text-white hover:bg-[#1565c0] disabled:opacity-50 md:py-3 md:text-lg"
      >
        {saving ? "Guardando y probando…" : "Guardar y Probar"}
      </button>

      {userJson != null && (
        <details className="mt-4 rounded-lg border border-gray-200 bg-gray-50">
          <summary className="cursor-pointer list-none px-4 py-3 text-base font-medium text-sypago-text md:text-lg">
            Ver respuesta de SyPago (GET api/v1/user)
          </summary>
          <pre className="max-h-96 overflow-auto whitespace-pre-wrap break-all rounded-b-lg border-t border-gray-200 bg-white p-4 text-left text-sm text-gray-700 md:text-base">
            {JSON.stringify(userJson, null, 2)}
          </pre>
        </details>
      )}
    </div>
  );
}
