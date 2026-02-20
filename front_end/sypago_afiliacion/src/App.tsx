import { useState } from "react";
import SypagoLogo from "./components/SypagoLogo";
import ConfigSypago from "./components/ConfigSypago";
import LlaveCifrado from "./components/LlaveCifrado";
import FlujoAfiliacion from "./components/FlujoAfiliacion";

const TABS = [
  { id: 0, label: "Configuración" },
  { id: 1, label: "Llave y cifrado" },
  { id: 2, label: "Flujo de afiliación" },
] as const;

function Section({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <section className="rounded-xl border border-gray-200 bg-white p-4 shadow-sm sm:p-6 md:p-6">
      <h2 className="mb-4 text-xl font-semibold text-sypago-text md:text-2xl">{title}</h2>
      {children}
    </section>
  );
}

const CONFIG_COMPLETED_KEY = "sypago_config_completed";

function App() {
  const [tab, setTab] = useState(0);
  const [configCompleted, setConfigCompleted] = useState(() =>
    typeof sessionStorage !== "undefined" && sessionStorage.getItem(CONFIG_COMPLETED_KEY) === "1"
  );

  const handleConfigSuccess = () => {
    setConfigCompleted(true);
    try {
      sessionStorage.setItem(CONFIG_COMPLETED_KEY, "1");
    } catch {
      // ignore
    }
  };

  return (
    <div className="min-h-screen bg-linear-to-br from-[#0D47A1] via-[#1976D2] to-[#4FC3F7]">
      <div className="pointer-events-none fixed inset-0 overflow-hidden">
        <div className="absolute -left-20 -top-20 h-80 w-80 rounded-full bg-white/5" />
        <div className="absolute bottom-0 right-0 h-96 w-96 rounded-full bg-[#4FC3F7]/10" />
      </div>

      <div className="relative mx-auto w-full max-w-full px-3 py-6 sm:px-6 md:max-w-5xl md:px-10 md:py-10">
        <div className="space-y-6 rounded-2xl border border-white/20 bg-white p-4 shadow-xl sm:p-6 md:p-8">
          <div className="flex justify-center py-3 md:py-4">
            <div className="w-40 sm:w-48">
              <SypagoLogo />
            </div>
          </div>

          {/* Pestañas: vertical en móvil, horizontal en sm+ */}
          <nav className="flex flex-col gap-1 rounded-lg border border-gray-200 bg-gray-100 p-1 sm:flex-row">
            {TABS.map(({ id, label }) => {
              const enabled = id === 0 || configCompleted;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => enabled && setTab(id)}
                  disabled={!enabled}
                  className={`rounded-md px-4 py-3 text-base font-medium transition sm:flex-1 md:py-2.5 md:text-lg ${
                    tab === id
                      ? "bg-white text-[#1976D2] shadow"
                      : enabled
                        ? "text-gray-600 hover:bg-gray-200"
                        : "cursor-not-allowed text-gray-400"
                  }`}
                >
                  {label}
                </button>
              );
            })}
          </nav>

          {tab === 0 && (
            <Section title="Configuración SyPago">
              <p className="mb-4 text-base text-gray-600 md:text-lg">
                URL del entorno, Client ID, Secret y si usas API fija (JWT constante) o token dinámico.
              </p>
              <ConfigSypago onConfigSuccess={handleConfigSuccess} />
            </Section>
          )}

          {tab === 1 && (
            <Section title="Llave y cifrado">
              <LlaveCifrado />
            </Section>
          )}

          {tab === 2 && (
            <Section title="Flujo de afiliación">
              <FlujoAfiliacion />
            </Section>
          )}
        </div>

        <p className="mt-6 text-center text-base text-white/90 md:text-lg">
          Ejemplo de integración con la API de afiliación SyPago
        </p>
      </div>
    </div>
  );
}

export default App;
