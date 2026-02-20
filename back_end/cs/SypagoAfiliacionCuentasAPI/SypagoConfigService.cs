using Microsoft.Extensions.Caching.Memory;
using NLog;

namespace SypagoAfiliacionCuentasAPI
{

    public class SypagoConfigService
    {
        private static readonly Logger _logger = LogManager.GetCurrentClassLogger();
        private const string ConfigKeyCache = "sypago_config";

        private readonly IMemoryCache _store;
        private readonly IConfiguration _configuration;

        public SypagoConfigService(IMemoryCache store, IConfiguration configuration)
        {
            _store = store;
            _configuration = configuration;
        }

       
        public SypagoEnvironmentConfig GetConfig()
        {
            if (_store.TryGetValue(ConfigKeyCache, out SypagoEnvironmentConfig config))
            {
                _logger.Trace("Sypago config encontrada en memoria");
                return config;
            }

            _logger.Trace("Sypago config no en memoria, usando valores por defecto de appsettings");
            return new SypagoEnvironmentConfig
            {
                SypagoBaseUrl = _configuration.GetValue<string>("SypagoConfig:SypagoBaseUrl") ?? "",
                TokenPath = _configuration.GetValue<string>("SypagoConfig:TokenPath") ?? "api/v1/auth/token"
            };
        }

       
        public void SetConfig(SypagoEnvironmentConfig config)
        {
            if (config == null)
            {
                _logger.Warn("Intento de guardar configuración nula, operación ignorada.");
                return;
            }

            _store.Set(ConfigKeyCache, config);
            _logger.Info("Configuración SyPago guardada en memoria.");
        }
    }
}
