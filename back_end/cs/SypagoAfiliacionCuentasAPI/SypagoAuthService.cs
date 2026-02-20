using Microsoft.Extensions.Caching.Memory;
using NLog;
using System.Net.Http.Headers;
using System.Text;
using System.Text.Json;

namespace SypagoAfiliacionCuentasAPI
{
    /// <summary>
    /// Servicio de integración con SyCloud/SyPago para la obtención del token de autenticación.
    /// Si las credenciales son constantes, devuelve el Secret directamente como Bearer JWT.
    /// En caso contrario, solicita el token al endpoint de SyPago (POST JSON client_id/secret) y lo guarda en caché según expires_in.
    /// </summary>
    public class SypagoAuthService
    {
        private static readonly Logger _logger = LogManager.GetCurrentClassLogger();
        private const string CacheKeyToken = "sypago_bearer_token";
        private const string CacheKeyExpiresAt = "sypago_token_expires_at";
        private const int RefreshBufferSeconds = 60;

        private readonly CredentialsService _credentialsService;
        private readonly SypagoConfigService _configService;
        private readonly IHttpClientFactory _httpClientFactory;
        private readonly IMemoryCache _cache;

        private static readonly JsonSerializerOptions JsonOptions = new JsonSerializerOptions
        {
            PropertyNameCaseInsensitive = true
        };

        public SypagoAuthService(
            CredentialsService credentialsService,
            SypagoConfigService configService,
            IHttpClientFactory httpClientFactory,
            IMemoryCache cache)
        {
            _credentialsService = credentialsService;
            _configService = configService;
            _httpClientFactory = httpClientFactory;
            _cache = cache;
        }

        /// <summary>
        /// Obtiene el Bearer token para usar en las llamadas a la API de SyPago.
        /// Credenciales constantes: devuelve el Secret como JWT.
        /// Credenciales dinámicas: devuelve token en caché si aún válido; si está por expirar o no hay caché, solicita uno nuevo.
        /// </summary>
        public async Task<string> GetBearerTokenAsync(CancellationToken cancellationToken = default)
        {
            var credentials = _credentialsService.GetCredentials();
            if (credentials.IsEmpty())
            {
                _logger.Warn("No hay credenciales configuradas para SyPago");
                throw new InvalidOperationException("No hay credenciales de SyCloud/SyPago configuradas. Configure client_id y secret (appsettings o POST /api/v1/credentials).");
            }

            var config = _configService.GetConfig();
            if (credentials.IsConstantApiKey)
            {
                _logger.Trace("Credenciales constantes: devolviendo secret como JWT");
                return credentials.ClientSecret;
            }
            return await FetchTokenFromEndpointAsync(credentials, config, useCache: true, cancellationToken).ConfigureAwait(false);
        }

        /// <summary>
        /// Obtiene el Bearer token usando las credenciales y config pasadas (sin leer ni escribir en almacenamiento).
        /// Útil para probar antes de persistir (ej. SaveAndTest).
        /// </summary>
        public async Task<string> GetBearerTokenForAsync(
            ClientCredentials credentials,
            SypagoEnvironmentConfig config,
            CancellationToken cancellationToken = default)
        {
            if (credentials == null || credentials.IsEmpty())
                throw new InvalidOperationException("Credenciales no válidas (client_id y secret requeridos).");
            if (config == null || string.IsNullOrWhiteSpace(config.SypagoBaseUrl))
                throw new InvalidOperationException("Config no válida (sypago_base_url requerido).");

            if (credentials.IsConstantApiKey)
            {
                _logger.Trace("Credenciales constantes: devolviendo secret como JWT");
                return credentials.ClientSecret;
            }

            return await FetchTokenFromEndpointAsync(credentials, config, useCache: false, cancellationToken).ConfigureAwait(false);
        }

        private async Task<string> FetchTokenFromEndpointAsync(
            ClientCredentials credentials,
            SypagoEnvironmentConfig config,
            bool useCache,
            CancellationToken cancellationToken)
        {
            if (string.IsNullOrWhiteSpace(config.SypagoBaseUrl))
            {
                _logger.Error("BaseUrl de SyPago no configurada.");
                throw new InvalidOperationException("La URL base de SyPago no está configurada. Configure SypagoBaseUrl en config o appsettings.");
            }

            if (useCache &&
                _cache.TryGetValue(CacheKeyToken, out string cachedToken) &&
                _cache.TryGetValue(CacheKeyExpiresAt, out DateTimeOffset expiresAt) &&
                expiresAt > DateTimeOffset.UtcNow.AddSeconds(RefreshBufferSeconds))
            {
                _logger.Trace("Devolviendo token en caché (expira {ExpiresAt})", expiresAt);
                return cachedToken;
            }

            var tokenUrl = config.SypagoBaseUrl.TrimEnd('/') + "/" + config.TokenPath.TrimStart('/');
            _logger.Debug("Solicitando token a {Url}", tokenUrl);

            var tokenRequest = new TokenRequest
            {
                ClientId = credentials.ClientId,
                Secret = credentials.ClientSecret
            };
            var json = JsonSerializer.Serialize(tokenRequest, JsonOptions);
            var request = new HttpRequestMessage(HttpMethod.Post, tokenUrl);
            request.Headers.Accept.Add(new MediaTypeWithQualityHeaderValue("application/json"));
            request.Content = new StringContent(json, Encoding.UTF8, "application/json");

            var client = _httpClientFactory.CreateClient();
            HttpResponseMessage response;
            try
            {
                response = await client.SendAsync(request, cancellationToken).ConfigureAwait(false);
            }
            catch (Exception ex)
            {
                _logger.Error(ex, "Error de red al solicitar token a SyPago");
                throw;
            }

            var content = await response.Content.ReadAsStringAsync(cancellationToken).ConfigureAwait(false);

            if (!response.IsSuccessStatusCode)
            {
                _logger.Error("SyPago token endpoint respondió {StatusCode}: {Content}", response.StatusCode, content);
                throw new InvalidOperationException($"Error al obtener token de SyPago: {response.StatusCode}. {content}");
            }

            TokenResponse tokenResponse;
            try
            {
                tokenResponse = JsonSerializer.Deserialize<TokenResponse>(content, JsonOptions);
            }
            catch (JsonException ex)
            {
                _logger.Error(ex, "Respuesta de token no es JSON válido: {Content}", content);
                throw new InvalidOperationException("La respuesta del endpoint de token no es válida.", ex);
            }

            if (tokenResponse == null || string.IsNullOrWhiteSpace(tokenResponse.AccessToken))
            {
                _logger.Error("Respuesta de token sin access_token: {Content}", content);
                throw new InvalidOperationException("La respuesta del endpoint de token no incluye access_token.");
            }

            if (useCache)
            {
                int expiresIn = tokenResponse.ExpiresIn > 0 ? tokenResponse.ExpiresIn : 3600;
                var absoluteExpiresAt = DateTimeOffset.UtcNow.AddSeconds(expiresIn);
                _cache.Set(CacheKeyToken, tokenResponse.AccessToken, absoluteExpiresAt);
                _cache.Set(CacheKeyExpiresAt, absoluteExpiresAt, absoluteExpiresAt);
            }

            _logger.Info("Token de SyPago obtenido correctamente, expira en {Seconds}s", tokenResponse.ExpiresIn);
            return tokenResponse.AccessToken;
        }
    }
}
