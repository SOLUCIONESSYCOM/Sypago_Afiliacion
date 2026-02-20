import { useState, useEffect } from "react";
import {
  getBanksWithAccountLinkingFlow,
  getBankAffiliateFlow,
  getExtraInitialFields,
  startAffiliation,
  processStep,
  executeAction,
  type BankOption,
  type BanksWithLinkingFlowResponse,
  type BankAffiliateFlowResponse,
  type AffiliationStep,
  type RequiredDataField,
  type AffiliationPayload,
  type AffiliationResult,
} from "../lib/api";

const SYPAGO_RAW_KEY_STORAGE = "sypago_raw_key_b64";

function TechNote({ children }: { children: React.ReactNode }) {
  return (
    <div className="mb-4 rounded-md border border-[#4FC3F7]/40 bg-[#4FC3F7]/5 p-3 text-sm text-gray-700 md:text-base">
      {children}
    </div>
  );
}

const TIPOS_DOCUMENTO = [
  { value: "V", label: "V - Venezolano" },
  { value: "E", label: "E - Extranjero" },
  { value: "P", label: "P - Pasaporte" },
] as const;

export default function FlujoAfiliacion() {
  const [banksData, setBanksData] = useState<BanksWithLinkingFlowResponse | null>(null);
  const [selectedBankCode, setSelectedBankCode] = useState("");
  const [loadingBanks, setLoadingBanks] = useState(true);
  const [banksError, setBanksError] = useState<string | null>(null);

  const [flowData, setFlowData] = useState<BankAffiliateFlowResponse | null>(null);
  const [loadingFlow, setLoadingFlow] = useState(false);
  const [flowError, setFlowError] = useState<string | null>(null);

  const [basicForm, setBasicForm] = useState({
    accountNumber: "",
    documentType: "V",
    documentNumber: "",
    alias: "",
  });
  /** Valores de campos extra (metadata_fields + required_data del primer step); todo viaja junto al iniciar. */
  const [extraInitialData, setExtraInitialData] = useState<Record<string, string>>({});
  /** Llave simétrica en Base64 (para cifrar el payload); se lee de sessionStorage o se puede pegar. */
  const [rawKeyB64, setRawKeyB64] = useState(() => {
    try {
      return sessionStorage.getItem(SYPAGO_RAW_KEY_STORAGE) ?? "";
    } catch {
      return "";
    }
  });
  /** Estado del flujo de afiliación (flow_id, status, next_step). Tras iniciar o tras cada step/acción. */
  const [flowState, setFlowState] = useState<AffiliationResult | null>(null);
  const [loadingAffiliate, setLoadingAffiliate] = useState(false);
  const [loadingStep, setLoadingStep] = useState(false);
  const [affiliateError, setAffiliateError] = useState<string | null>(null);
  /** Valores del formulario del paso actual (next_step.required_data). */
  const [stepFormData, setStepFormData] = useState<Record<string, string>>({});
  /** Preview del JSON que se enviará (para ver antes de ejecutar). */
  const [previewPayload, setPreviewPayload] = useState<{ label: string; json: string } | null>(null);

  const banks = banksData?.banks ?? [];
  const selectedBank = banks.find((b) => b.code === selectedBankCode);

  // Cargar lista de bancos al montar
  useEffect(() => {
    let cancelled = false;
    setLoadingBanks(true);
    setBanksError(null);
    getBanksWithAccountLinkingFlow()
      .then((data) => {
        if (!cancelled) setBanksData(data);
      })
      .catch((e) => {
        if (!cancelled) setBanksError(e instanceof Error ? e.message : "Error al cargar bancos.");
      })
      .finally(() => {
        if (!cancelled) setLoadingBanks(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // Al elegir banco, cargar el flow de ese banco
  useEffect(() => {
    if (!selectedBankCode.trim()) {
      setFlowData(null);
      setFlowError(null);
      setExtraInitialData({});
      return;
    }
    let cancelled = false;
    setLoadingFlow(true);
    setFlowError(null);
    setFlowData(null);
    setExtraInitialData({});
    getBankAffiliateFlow(selectedBankCode)
      .then((data) => {
        if (!cancelled) setFlowData(data);
      })
      .catch((e) => {
        if (!cancelled) setFlowError(e instanceof Error ? e.message : "Error al cargar el flujo del banco.");
      })
      .finally(() => {
        if (!cancelled) setLoadingFlow(false);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedBankCode]);

  const handleStartAffiliation = async () => {
    if (!selectedBankCode.trim()) return;
    const key = rawKeyB64.trim() || (typeof sessionStorage !== "undefined" ? sessionStorage.getItem(SYPAGO_RAW_KEY_STORAGE) : null);
    if (!key) {
      setAffiliateError("Indica la llave simétrica (Base64) o generándola en la pestaña Llave y cifrado.");
      return;
    }
    setLoadingAffiliate(true);
    setAffiliateError(null);
    setFlowState(null);
    try {
      const flow = flowData?.flow;
      const firstStep = flow?.steps?.[0];
      const metadataFields = flow?.initial_requirements?.metadata_fields ?? [];
      const firstStepRequired = firstStep?.required_data ?? [];

      const metadata: Record<string, string> = {};
      for (const f of metadataFields) {
        if (f.name) metadata[f.name] = extraInitialData[f.name] ?? "";
      }
      const rootExtras: Record<string, string> = {};
      for (const f of firstStepRequired) {
        if (f.name) rootExtras[f.name] = extraInitialData[f.name] ?? "";
      }

      const payload: AffiliationPayload = {
        account: {
          bank_code: selectedBankCode,
          type: "CNTA",
          number: basicForm.accountNumber.trim(),
        },
        document_info: {
          type: basicForm.documentType,
          number: basicForm.documentNumber.trim(),
        },
        alias: basicForm.alias.trim() || "",
        ...(Object.keys(metadata).length > 0 ? { metadata } : {}),
        ...rootExtras,
      };
      const result = await startAffiliation({ payload, raw_key_b64: key });
      setFlowState(result);
      setStepFormData({});
    } catch (e) {
      setAffiliateError(e instanceof Error ? e.message : "Error al iniciar afiliación.");
    } finally {
      setLoadingAffiliate(false);
    }
  };

  const handleProcessStep = async () => {
    if (!flowState?.flow_id || !flowState?.next_step) return;
    const stepName = flowState.next_step.step_name;
    const body: Record<string, unknown> = {};
    for (const r of flowState.next_step.required_data ?? []) {
      if (r.name) body[r.name] = stepFormData[r.name] ?? "";
    }
    setLoadingStep(true);
    setAffiliateError(null);
    try {
      const result = await processStep(flowState.flow_id, stepName, body);
      setFlowState(result);
      setStepFormData({});
    } catch (e) {
      setAffiliateError(e instanceof Error ? e.message : "Error al enviar el paso.");
    } finally {
      setLoadingStep(false);
    }
  };

  const handleExecuteAction = async (actionName: string) => {
    if (!flowState?.flow_id) return;
    setLoadingStep(true);
    setAffiliateError(null);
    try {
      const result = await executeAction(flowState.flow_id, actionName, {});
      setFlowState(result);
    } catch (e) {
      setAffiliateError(e instanceof Error ? e.message : "Error al ejecutar la acción.");
    } finally {
      setLoadingStep(false);
    }
  };

  const handleResetFlow = () => {
    setFlowState(null);
    setStepFormData({});
    setAffiliateError(null);
    setPreviewPayload(null);
  };

  /** Construye el payload inicial (igual que el que se envía al iniciar). Para preview. */
  const buildInitialPayload = (): AffiliationPayload | null => {
    if (!selectedBankCode.trim()) return null;
    const flow = flowData?.flow;
    const firstStep = flow?.steps?.[0];
    const metadataFields = flow?.initial_requirements?.metadata_fields ?? [];
    const firstStepRequired = firstStep?.required_data ?? [];
    const metadata: Record<string, string> = {};
    for (const f of metadataFields) {
      if (f.name) metadata[f.name] = extraInitialData[f.name] ?? "";
    }
    const rootExtras: Record<string, string> = {};
    for (const f of firstStepRequired) {
      if (f.name) rootExtras[f.name] = extraInitialData[f.name] ?? "";
    }
    return {
      account: {
        bank_code: selectedBankCode,
        type: "CNTA",
        number: basicForm.accountNumber.trim(),
      },
      document_info: {
        type: basicForm.documentType,
        number: basicForm.documentNumber.trim(),
      },
      alias: basicForm.alias.trim() || "",
      ...(Object.keys(metadata).length > 0 ? { metadata } : {}),
      ...rootExtras,
    };
  };

  const showInitialPayloadPreview = () => {
    const payload = buildInitialPayload();
    if (!payload) return;
    setPreviewPayload({
      label: "Payload que se enviará a SyPago al hacer clic en «Iniciar afiliación» (POST api/v1/account/affiliate). Este JSON se cifra con tu llave simétrica (AES-GCM) en el backend antes de enviarlo.",
      json: JSON.stringify(payload, null, 2),
    });
  };

  const showStepPayloadPreview = () => {
    if (!flowState?.flow_id || !flowState?.next_step) return;
    const body: Record<string, unknown> = {};
    for (const r of flowState.next_step.required_data ?? []) {
      if (r.name) body[r.name] = stepFormData[r.name] ?? "";
    }
    setPreviewPayload({
      label: `Body que se enviará a SyPago al hacer clic en «Continuar» (PUT api/v1/account/affiliate/${flowState.flow_id}/${flowState.next_step.step_name}).`,
      json: JSON.stringify(body, null, 2),
    });
  };

  const showActionPayloadPreview = (actionName: string) => {
    if (!flowState?.flow_id) return;
    setPreviewPayload({
      label: `Body que se enviará a SyPago al ejecutar la acción «${actionName}» (POST api/v1/account/affiliate/${flowState.flow_id}/action/${actionName}). Suele ser un objeto vacío si la acción no requiere datos.`,
      json: "{}",
    });
  };

  return (
    <div className="space-y-8">
      {/* ——— 1. Lista de bancos (explicativo) ——— */}
      <div className="rounded-lg border border-gray-200 bg-gray-50/50 p-3 sm:p-4">
        <h3 className="mb-3 text-base font-semibold text-sypago-text md:text-lg">
          1. Banco con flujo de afiliación
        </h3>
        <TechNote>
          <strong>Origen de los datos:</strong> se llama a SyPago <code>GET api/v1/banks</code> (sin cuerpo, header{" "}
          <code>Authorization: Bearer &lt;token&gt;</code>). La respuesta es una lista de todos los bancos; en este
          flujo se filtra por <code>HasAccountLinkingFlow === true</code> para mostrar solo los bancos que tienen flujo
          de vinculación de cuenta. Esa lista filtrada es la que se usa para llenar el select: el usuario elige el banco
          con el que iniciará la afiliación. Abajo se muestra el request, el status code y la respuesta cruda de SyPago,
          y el select con la lista filtrada.
        </TechNote>
        {loadingBanks && <p className="text-base text-gray-500 md:text-lg">Cargando bancos…</p>}
        {banksError && <p className="text-base text-red-600 md:text-lg">{banksError}</p>}
        {!loadingBanks && !banksError && banksData && (
          <>
            <div className="mb-4 flex flex-wrap items-center gap-4">
              <p className="font-mono text-sm font-medium text-gray-800 md:text-base">
                Request a SyPago: <code className="text-[#1976D2]">GET api/v1/banks</code>
              </p>
              {banksData.status_code != null && (
                <p className="rounded bg-gray-200 px-2 py-1 font-mono text-sm font-medium text-gray-800">
                  Status code: <span className="text-[#1976D2]">{banksData.status_code}</span>
                </p>
              )}
            </div>
            {banksData.response_from_sypago != null && (
              <details className="mb-4 rounded-lg border border-gray-200 bg-white">
                <summary className="cursor-pointer list-none px-4 py-3 text-sm font-medium text-sypago-text md:text-base">
                  Respuesta de SyPago (lista completa, antes de filtrar)
                </summary>
                <pre className="max-h-64 overflow-auto border-t border-gray-200 bg-gray-900 p-4 font-mono text-xs text-gray-100 md:text-sm">
                  {typeof banksData.response_from_sypago === "object"
                    ? JSON.stringify(banksData.response_from_sypago, null, 2)
                    : String(banksData.response_from_sypago)}
                </pre>
              </details>
            )}
            <p className="mb-2 text-sm font-medium text-gray-700 md:text-base">
              Lista filtrada (<code>HasAccountLinkingFlow</code>) — con esta lista se llena el select:
            </p>
            <label className="block">
              <span className="mb-2 block text-sm font-medium text-gray-700 md:text-base">Seleccione un banco</span>
              <select
                value={selectedBankCode}
                onChange={(e) => setSelectedBankCode(e.target.value)}
                className="w-full max-w-md rounded-lg border border-gray-300 bg-white px-3 py-2.5 text-base text-sypago-text focus:border-[#1976D2] focus:outline-none focus:ring-1 focus:ring-[#1976D2] md:text-base"
              >
                <option value="">— Seleccione un banco —</option>
                {banks.map((b) => (
                  <option key={b.code} value={b.code}>
                    {b.name} ({b.code})
                  </option>
                ))}
              </select>
            </label>
            {banks.length === 0 && (
              <p className="mt-2 text-sm text-amber-600 md:text-base">
                No hay bancos con flujo de afiliación en este entorno.
              </p>
            )}
          </>
        )}
      </div>

      {/* ——— 2. Cargando flow / Error flow ——— */}
      {selectedBankCode && (
        <div className="rounded-lg border border-gray-200 bg-gray-50/50 p-3 sm:p-4">
          <h3 className="mb-3 text-base font-semibold text-sypago-text md:text-lg">
            2. Flujo del banco seleccionado
          </h3>
          <TechNote>
            <strong>Origen:</strong> al elegir un banco se llama a SyPago{" "}
            <code>GET api/v1/bank/affiliate/flow?bank_code={selectedBankCode}&amp;acct_type=CNTA</code>. La respuesta
            define la estructura del flujo: <code>flow_type</code> (SINGLE_STEP o MULTI_STEP),{" "}
            <code>initial_requirements</code> (por ejemplo <code>standart_required_fields</code> y{" "}
            <code>metadata_fields</code>) y la lista de <code>steps</code> con sus <code>required_data</code> y{" "}
            <code>available_actions</code>. Con eso se arma el formulario inicial (cuenta, documento, alias, metadata)
            y, una vez iniciado el flujo, cada paso se muestra dinámicamente según lo que SyPago devuelve en{" "}
            <code>next_step</code>.
          </TechNote>
          {loadingFlow && (
            <p className="flex items-center gap-2 text-base text-gray-500 md:text-lg">
              <span className="inline-block h-4 w-4 animate-spin rounded-full border-2 border-[#1976D2] border-t-transparent" />
              Buscando flujo para el banco…
            </p>
          )}
          {flowError && <p className="text-base text-red-600 md:text-lg">{flowError}</p>}
        </div>
      )}

      {/* ——— 3. Stepper dinámico: solo el paso actual (inicial, step en curso, completado o error) ——— */}
      {selectedBankCode && !loadingFlow && !flowError && flowData && (
        <div className="rounded-lg border border-gray-200 bg-gray-50/50 p-3 sm:p-4">
          <h3 className="mb-3 text-base font-semibold text-sypago-text md:text-lg">
            3. Flujo de afiliación
          </h3>
          <TechNote>
            La vista muestra <strong>solo el paso actual</strong>: primero el formulario para iniciar (cuenta, documento, alias); tras enviar, el <code>flow_id</code> y el estado se mantienen y se muestra el siguiente paso que indique SyPago (<code>next_step</code>), hasta completar o fallar. En cada acción puedes usar <strong>«Ver JSON que se enviará»</strong> (o «Ver request» en acciones) para revisar el body que se enviará a SyPago antes de ejecutarla.
          </TechNote>
          {flowState && (
            <p className="mb-4 font-mono text-sm text-gray-700">
              Estado: <span className="font-medium text-[#1976D2]">{flowState.status}</span>
              {flowState.flow_id && (
                <> — <span className="text-gray-600">flow_id: {flowState.flow_id}</span></>
              )}
            </p>
          )}

          {/* Vista: Completado */}
          {flowState?.status === "COMPLETED" && (
            <div className="rounded-lg border-2 border-emerald-300 bg-emerald-50/50 p-6">
              <p className="mb-2 text-lg font-semibold text-emerald-800">Afiliación completada</p>
              {flowState.account_id && (
                <p className="mb-4 font-mono text-sm text-gray-700">account_id: <strong>{flowState.account_id}</strong></p>
              )}
              <button
                type="button"
                onClick={handleResetFlow}
                className="rounded-lg bg-[#1976D2] px-4 py-2.5 text-base font-medium text-white hover:bg-[#1565c0]"
              >
                Iniciar otro flujo
              </button>
            </div>
          )}

          {/* Vista: Error de negocio o expirado */}
          {(flowState?.status === "FAILED" || flowState?.status === "EXPIRED") && (
            <div className="rounded-lg border-2 border-red-200 bg-red-50/50 p-6">
              <p className="mb-2 text-lg font-semibold text-red-800">Error en el flujo</p>
              {flowState.error && (
                <p className="mb-4 max-w-full break-words text-sm text-gray-700">
                  {flowState.error.code}: {flowState.error.message}
                  {flowState.error.can_retry && " (puedes reintentar)."}
                </p>
              )}
              <button
                type="button"
                onClick={handleResetFlow}
                className="rounded-lg bg-[#1976D2] px-4 py-2.5 text-base font-medium text-white hover:bg-[#1565c0]"
              >
                Reintentar
              </button>
            </div>
          )}

          {/* Vista: Paso actual (next_step) — formulario dinámico según required_data */}
          {flowState?.status === "CHALLENGE_REQUIRED" && flowState.next_step && (
            <div className="rounded-lg border-2 border-[#1976D2]/30 bg-white p-4 shadow-sm">
              <h4 className="mb-2 text-base font-semibold text-sypago-text md:text-lg">
                Paso actual: {flowState.next_step.step_name}
              </h4>
              <p className="mb-4 text-sm text-gray-600 md:text-base">
                SyPago indica el siguiente paso con <code>next_step</code> (nombre, mensaje, campos requeridos y acciones opcionales).
                Al hacer clic en «Continuar» se envía un <strong>PUT</strong> al endpoint del step con un body JSON que debe contener exactamente los campos de <code>required_data</code> con los valores que ingreses abajo. Puedes revisar el JSON antes de enviar con el botón «Ver JSON que se enviará».
              </p>
              {flowState.next_step.message && (
                <p className="mb-4 rounded bg-gray-100 p-3 text-sm italic text-gray-700 md:text-base">
                  {flowState.next_step.message}
                </p>
              )}
              <div className="space-y-4">
                {(flowState.next_step.required_data ?? []).map((r) => (
                  <div key={r.name}>
                    <label className="mb-1 block text-sm font-medium text-gray-700">{r.name}</label>
                    <input
                      type="text"
                      placeholder={r.description ?? r.name}
                      value={stepFormData[r.name] ?? ""}
                      onChange={(e) => setStepFormData((prev) => ({ ...prev, [r.name]: e.target.value }))}
                      className="w-full max-w-md rounded-lg border border-gray-300 px-3 py-2.5 text-sypago-text focus:border-[#1976D2] focus:outline-none focus:ring-1 focus:ring-[#1976D2]"
                    />
                  </div>
                ))}
                <div className="flex flex-wrap items-center gap-2 pt-2">
                  <button
                    type="button"
                    onClick={showStepPayloadPreview}
                    className="rounded-lg border border-gray-300 bg-white px-4 py-2.5 text-sm font-medium text-gray-700 hover:bg-gray-50"
                  >
                    Ver JSON que se enviará
                  </button>
                  <button
                    type="button"
                    onClick={handleProcessStep}
                    disabled={loadingStep}
                    className="rounded-lg bg-[#1976D2] px-4 py-2.5 text-base font-medium text-white hover:bg-[#1565c0] disabled:opacity-50"
                  >
                    {loadingStep ? "Enviando…" : "Continuar"}
                  </button>
                  {(flowState.next_step.available_actions ?? []).map((action) => (
                    <span key={action.action} className="inline-flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => handleExecuteAction(action.action)}
                        disabled={loadingStep}
                        className="rounded-lg border border-[#1976D2] bg-white px-4 py-2.5 text-base font-medium text-[#1976D2] hover:bg-[#1976D2]/10 disabled:opacity-50"
                      >
                        {action.description ?? action.action}
                      </button>
                      <button
                        type="button"
                        onClick={() => showActionPayloadPreview(action.action)}
                        className="rounded border border-gray-300 bg-gray-100 px-2 py-1 text-xs text-gray-600 hover:bg-gray-200"
                        title="Ver body del request"
                      >
                        Ver request
                      </button>
                    </span>
                  ))}
                </div>
              </div>
              {affiliateError && <p className="mt-3 max-w-full break-words text-sm text-red-600">{affiliateError}</p>}
            </div>
          )}
          {/* Preview del JSON justo debajo del paso actual (step) */}
          {flowState?.status === "CHALLENGE_REQUIRED" && flowState?.next_step && previewPayload && (
            <div className="mt-4 rounded-lg border-2 border-amber-200 bg-amber-50/50 p-4">
              <p className="mb-2 text-sm font-medium text-amber-900 md:text-base">{previewPayload.label}</p>
              <pre className="max-h-72 overflow-auto rounded border border-amber-200 bg-gray-900 p-4 font-mono text-xs text-gray-100 md:text-sm">
                {previewPayload.json}
              </pre>
              <button
                type="button"
                onClick={() => setPreviewPayload(null)}
                className="mt-2 rounded bg-amber-200 px-3 py-1.5 text-sm font-medium text-amber-900 hover:bg-amber-300"
              >
                Cerrar
              </button>
            </div>
          )}

          {/* Vista: Inicial (sin flowState o flowState recién fallido) — formulario para iniciar */}
          {!flowState && (
          <div className="space-y-6">
            {flowData.response_from_sypago != null && (
              <details className="rounded-lg border border-gray-200 bg-white">
                <summary className="cursor-pointer list-none px-4 py-3 text-sm font-medium text-sypago-text md:text-base">
                  Respuesta de SyPago — GET api/v1/bank/affiliate/flow
                </summary>
                <pre className="max-h-64 overflow-auto border-t border-gray-200 bg-gray-900 p-4 font-mono text-xs text-gray-100 md:text-sm">
                  {typeof flowData.response_from_sypago === "string"
                    ? (() => {
                        try {
                          return JSON.stringify(JSON.parse(flowData.response_from_sypago), null, 2);
                        } catch {
                          return flowData.response_from_sypago;
                        }
                      })()
                    : JSON.stringify(flowData.response_from_sypago, null, 2)}
                </pre>
              </details>
            )}
            {(() => {
              const flow = flowData.flow;
              const firstStep = flow?.steps?.[0];
              const metadataFields = flow?.initial_requirements?.metadata_fields ?? [];
              const firstStepRequiredData = firstStep?.required_data ?? [];
              const extraFieldsList = getExtraInitialFields(flow?.initial_requirements, firstStep?.required_data);

              return (
                <>
                <div className="rounded-lg border-2 border-[#1976D2]/30 bg-white p-4 shadow-sm">
                    <h4 className="mb-3 flex items-center gap-2 text-base font-semibold text-sypago-text md:text-lg">
                      <span className="flex h-7 w-7 items-center justify-center rounded-full bg-[#1976D2] text-sm font-bold text-white">1</span>
                      {firstStep?.step_name ?? "Iniciar flujo"}
                    </h4>
                    <p className="mb-4 text-sm text-gray-600 md:text-base">
                      Este es el paso que <strong>inicia el flujo</strong>. Los datos estándar (<code>standart_required_fields</code>: account, document_info) ya están en el formulario base. Cualquier <code>metadata_fields</code> y <code>required_data</code> del primer step se añaden como datos extra y viajan juntos en <code>POST api/v1/account/affiliate</code>. El JSON que generes se <strong>cifra con tu llave simétrica (AES-GCM)</strong> en el backend antes de enviarlo a SyPago; el servidor lo descifra con la llave que registraste en «Llave y cifrado». Puedes revisar el JSON que se enviará (antes de cifrarlo) con el botón «Ver JSON que se enviará».
                    </p>
                    <div className="grid gap-4 sm:grid-cols-1 md:grid-cols-2">
                      <div>
                        <label className="mb-1 block text-sm font-medium text-gray-700">Banco</label>
                        <input
                          type="text"
                          readOnly
                          value={selectedBank ? `${selectedBank.name} (${selectedBank.code})` : selectedBankCode}
                          className="w-full rounded-lg border border-gray-200 bg-gray-100 px-3 py-2.5 text-gray-600"
                        />
                      </div>
                      <div>
                        <label className="mb-1 block text-sm font-medium text-gray-700">Número de cuenta</label>
                        <input
                          type="text"
                          placeholder="Número de cuenta"
                          value={basicForm.accountNumber}
                          onChange={(e) => setBasicForm((f) => ({ ...f, accountNumber: e.target.value }))}
                          className="w-full rounded-lg border border-gray-300 px-3 py-2.5 text-sypago-text placeholder-gray-400 focus:border-[#1976D2] focus:outline-none focus:ring-1 focus:ring-[#1976D2]"
                        />
                      </div>
                      <div>
                        <label className="mb-1 block text-sm font-medium text-gray-700">Tipo</label>
                        <select
                          value={basicForm.documentType}
                          onChange={(e) => setBasicForm((f) => ({ ...f, documentType: e.target.value }))}
                          className="w-full rounded-lg border border-gray-300 bg-white px-3 py-2.5 text-sypago-text focus:border-[#1976D2] focus:outline-none focus:ring-1 focus:ring-[#1976D2]"
                        >
                          {TIPOS_DOCUMENTO.map((t) => (
                            <option key={t.value} value={t.value}>
                              {t.label}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="mb-1 block text-sm font-medium text-gray-700">Documento</label>
                        <input
                          type="text"
                          placeholder="Documento"
                          value={basicForm.documentNumber}
                          onChange={(e) => setBasicForm((f) => ({ ...f, documentNumber: e.target.value }))}
                          className="w-full rounded-lg border border-gray-300 px-3 py-2.5 text-sypago-text placeholder-gray-400 focus:border-[#1976D2] focus:outline-none focus:ring-1 focus:ring-[#1976D2]"
                        />
                      </div>
                      <div className="sm:col-span-2">
                        <label className="mb-1 block text-sm font-medium text-gray-700">Alias</label>
                        <input
                          type="text"
                          placeholder="Alias"
                          value={basicForm.alias}
                          onChange={(e) => setBasicForm((f) => ({ ...f, alias: e.target.value }))}
                          className="w-full rounded-lg border border-gray-300 px-3 py-2.5 text-sypago-text placeholder-gray-400 focus:border-[#1976D2] focus:outline-none focus:ring-1 focus:ring-[#1976D2]"
                        />
                      </div>
                      {/* Campos extra: metadata_fields y/o required_data del primer step */}
                      {extraFieldsList.map((field) => (
                        <div key={field.name} className="sm:col-span-2">
                          <label className="mb-1 block text-sm font-medium text-gray-700">{field.name}</label>
                          <input
                            type="text"
                            placeholder={field.name}
                            value={extraInitialData[field.name] ?? ""}
                            onChange={(e) =>
                              setExtraInitialData((prev) => ({ ...prev, [field.name]: e.target.value }))
                            }
                            className="w-full rounded-lg border border-gray-300 px-3 py-2.5 text-sypago-text placeholder-gray-400 focus:border-[#1976D2] focus:outline-none focus:ring-1 focus:ring-[#1976D2]"
                          />
                        </div>
                      ))}
                    </div>
                    {(metadataFields.length > 0 || firstStepRequiredData.length > 0) && (
                      <p className="mt-3 text-xs text-gray-500 md:text-sm">
                        Campos extra arriba: {metadataFields.length > 0 && "metadata_fields"}
                        {metadataFields.length > 0 && firstStepRequiredData.length > 0 && " + "}
                        {firstStepRequiredData.length > 0 && "required_data del primer step"}
                      </p>
                    )}
                    <div className="mt-4 border-t border-gray-200 pt-4">
                      <label className="mb-1 block text-sm font-medium text-gray-700">Llave simétrica (Base64)</label>
                      <p className="mb-2 text-xs text-gray-500">
                        La misma que registraste en &quot;Llave y cifrado&quot;. Si la generaste ahí, se usa la guardada; puedes pegarla aquí para sobrescribir. Con esta llave el backend cifra el payload antes de enviarlo a SyPago.
                      </p>
                      <input
                        type="password"
                        placeholder="Base64 de 32 bytes"
                        value={rawKeyB64}
                        onChange={(e) => setRawKeyB64(e.target.value)}
                        className="mb-3 w-full max-w-xl rounded-lg border border-gray-300 px-3 py-2 font-mono text-sm focus:border-[#1976D2] focus:outline-none focus:ring-1 focus:ring-[#1976D2]"
                      />
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={showInitialPayloadPreview}
                          disabled={!basicForm.accountNumber.trim() || !basicForm.documentNumber.trim()}
                          className="rounded-lg border border-gray-300 bg-white px-4 py-2.5 text-sm font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-50"
                        >
                          Ver JSON que se enviará
                        </button>
                        <button
                          type="button"
                          onClick={handleStartAffiliation}
                          disabled={loadingAffiliate || !basicForm.accountNumber.trim() || !basicForm.documentNumber.trim()}
                          className="rounded-lg bg-[#1976D2] px-4 py-2.5 text-base font-medium text-white hover:bg-[#1565c0] disabled:opacity-50"
                        >
                          {loadingAffiliate ? "Enviando…" : "Iniciar afiliación"}
                        </button>
                      </div>
                    </div>
                    {affiliateError && (
                      <p className="mt-3 max-w-full break-words text-sm text-red-600">{affiliateError}</p>
                    )}
                  </div>
                  {/* Preview del JSON justo debajo del formulario inicial */}
                  {previewPayload && (
                    <div className="mt-4 rounded-lg border-2 border-amber-200 bg-amber-50/50 p-4">
                      <p className="mb-2 text-sm font-medium text-amber-900 md:text-base">{previewPayload.label}</p>
                      <pre className="max-h-72 overflow-auto rounded border border-amber-200 bg-gray-900 p-4 font-mono text-xs text-gray-100 md:text-sm">
                        {previewPayload.json}
                      </pre>
                      <button
                        type="button"
                        onClick={() => setPreviewPayload(null)}
                        className="mt-2 rounded bg-amber-200 px-3 py-1.5 text-sm font-medium text-amber-900 hover:bg-amber-300"
                      >
                        Cerrar
                      </button>
                    </div>
                  )}
              </>
              );
            })()}
          </div>
          )}
        </div>
      )}
    </div>
  );
}
