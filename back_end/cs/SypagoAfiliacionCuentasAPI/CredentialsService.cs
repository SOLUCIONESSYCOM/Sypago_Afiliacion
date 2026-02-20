using Microsoft.Extensions.Caching.Memory;
using NLog;

namespace SypagoAfiliacionCuentasAPI
{
    public class CredentialsService
    {

        private static readonly Logger _logger = LogManager.GetCurrentClassLogger();

        const string credentialsKeyCache = "credentials";

        private readonly IMemoryCache _store;
        private IConfiguration _configuration;

        public CredentialsService(IMemoryCache store, IConfiguration configuration)
        {
            _store = store;
            _configuration = configuration;

        }

        public ClientCredentials GetCredentials()
        {
            if (_store.TryGetValue(credentialsKeyCache, out ClientCredentials credentials))
            {
                _logger.Trace("Credentials found in cache");
                return credentials;
            }
            _logger.Trace("Credentials not found in cache, loading from file");

            var useConstant = _configuration.GetValue<bool>("SypagoConfig:Credentials:IsConstantApiKey");
            return new ClientCredentials
            {
                ClientId = _configuration.GetValue<string>("SypagoConfig:Credentials:ClientId") ?? string.Empty,
                ClientSecret = _configuration.GetValue<string>("SypagoConfig:Credentials:ClientSecret") ?? string.Empty,
                IsConstantApiKey = useConstant
            };
        }

        public void SetCredentials(ClientCredentials credentials)
        {
            if (credentials == null)
            {
                _logger.Warn("Attempted to set null credentials, operation ignored.");
                return;
            }

            if (credentials.IsEmpty())
            {
                _logger.Warn("Attempted to set credentials with empty ClientId or ClientSecret, operation ignored.");
                return;
            }

            _store.Set(credentialsKeyCache, credentials);

        }
    }
}
