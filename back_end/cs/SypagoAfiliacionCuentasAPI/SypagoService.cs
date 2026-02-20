using System.Net.Http.Headers;
using NLog;

namespace SypagoAfiliacionCuentasAPI
{
    /// <summary>
    /// Orquesta la lógica de comunicación con SyPago: obtener token y llamar a endpoints (ej. GET user).
    /// Solo persiste credenciales y config cuando la comunicación con SyPago es exitosa.
    /// </summary>
    public class SypagoService
    {
        private static readonly Logger _logger = LogManager.GetCurrentClassLogger();
        private const string UserPath = "api/v1/user";
        private const string UserKeyPath = "api/v1/user/key";
        private const string UserKeySymmetricPath = "api/v1/user/key/symetric";

        private readonly CredentialsService _credentialsService;
        private readonly SypagoConfigService _configService;
        private readonly SypagoAuthService _authService;
        private readonly IHttpClientFactory _httpClientFactory;

        public SypagoService(
            CredentialsService credentialsService,
            SypagoConfigService configService,
            SypagoAuthService authService,
            IHttpClientFactory httpClientFactory)
        {
            _credentialsService = credentialsService;
            _configService = configService;
            _authService = authService;
            _httpClientFactory = httpClientFactory;
        }

        /// <summary>
        /// Prueba credenciales y config obteniendo un token y llamando a GET api/v1/user.
        /// Solo si SyPago responde correctamente se guardan credenciales y config; en caso contrario se lanza.
        /// </summary>
        /// <returns>JSON del usuario devuelto por SyPago (api/v1/user).</returns>
        public async Task<string> SaveAndTestAsync(SaveAndTestRequest body, CancellationToken cancellationToken = default)
        {
            if (body?.Credentials == null || body.Credentials.IsEmpty())
                throw new InvalidOperationException("Credenciales no válidas (client_id y secret requeridos).");
            if (body.Config == null || string.IsNullOrWhiteSpace(body.Config.SypagoBaseUrl))
                throw new InvalidOperationException("Config no válida (sypago_base_url requerido).");

            string token = await _authService.GetBearerTokenForAsync(body.Credentials, body.Config, cancellationToken).ConfigureAwait(false);

            var userUrl = body.Config.SypagoBaseUrl.TrimEnd('/') + "/" + UserPath;
            var client = _httpClientFactory.CreateClient();
            var request = new HttpRequestMessage(HttpMethod.Get, userUrl);
            request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", token);

            HttpResponseMessage response;
            try
            {
                response = await client.SendAsync(request, cancellationToken).ConfigureAwait(false);
            }
            catch (Exception ex)
            {
                _logger.Error(ex, "Error de red al llamar a SyPago GET {Url}", userUrl);
                throw new InvalidOperationException("Error de red al llamar a SyPago: " + ex.Message, ex);
            }

            var content = await response.Content.ReadAsStringAsync(cancellationToken).ConfigureAwait(false);

            if (!response.IsSuccessStatusCode)
            {
                _logger.Warn("SyPago GET user respondió {StatusCode}: {Content}", response.StatusCode, content);
                throw new InvalidOperationException($"SyPago respondió {(int)response.StatusCode}: {content}");
            }

            _logger.Info("Conexión con SyPago correcta; guardando credenciales y config.");
            _credentialsService.SetCredentials(body.Credentials);
            _configService.SetConfig(body.Config);

            return content;
        }

        /// <summary>
        /// Obtiene la llave pública del usuario desde SyPago (GET api/v1/user/key). Requiere token en memoria.
        /// Devuelve la llave extraída, el JSON completo y el status code que devolvió SyPago.
        /// </summary>
        public async Task<(string PublicKey, System.Text.Json.JsonElement FullResponse, int StatusCode)> GetUserPublicKeyAsync(CancellationToken cancellationToken = default)
        {
            var config = _configService.GetConfig();
            if (string.IsNullOrWhiteSpace(config.SypagoBaseUrl))
                throw new InvalidOperationException("Config no válida (sypago_base_url requerido).");

            string token = await _authService.GetBearerTokenAsync(cancellationToken).ConfigureAwait(false);
            var url = config.SypagoBaseUrl.TrimEnd('/') + "/" + UserKeyPath;
            var client = _httpClientFactory.CreateClient();
            var request = new HttpRequestMessage(HttpMethod.Get, url);
            request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", token);

            var response = await client.SendAsync(request, cancellationToken).ConfigureAwait(false);
            var content = await response.Content.ReadAsStringAsync(cancellationToken).ConfigureAwait(false);
            var statusCode = (int)response.StatusCode;
            if (!response.IsSuccessStatusCode)
            {
                _logger.Warn("SyPago GET user/key respondió {StatusCode}: {Content}", response.StatusCode, content);
                throw new InvalidOperationException($"SyPago respondió {statusCode}: {content}");
            }

            var json = System.Text.Json.JsonSerializer.Deserialize<System.Text.Json.JsonElement>(content);
            if (json.TryGetProperty("public_key", out var pk))
                return (pk.GetString() ?? "", json, statusCode);
            throw new InvalidOperationException("La respuesta de SyPago no incluye public_key.");
        }

        /// <summary>
        /// Registra la llave simétrica en SyPago (POST api/v1/user/key/symetric). Requiere token en memoria.
        /// Devuelve el cuerpo y el status code de la respuesta de SyPago para mostrarlo en el flujo.
        /// </summary>
        public async Task<(string? Content, int StatusCode)> RegisterSymmetricKeyAsync(SecureKeyPayload payload, CancellationToken cancellationToken = default)
        {
            if (payload == null)
                throw new ArgumentNullException(nameof(payload));

            var config = _configService.GetConfig();
            if (string.IsNullOrWhiteSpace(config.SypagoBaseUrl))
                throw new InvalidOperationException("Config no válida (sypago_base_url requerido).");

            string token = await _authService.GetBearerTokenAsync(cancellationToken).ConfigureAwait(false);
            var url = config.SypagoBaseUrl.TrimEnd('/') + "/" + UserKeySymmetricPath;
            var client = _httpClientFactory.CreateClient();
            var request = new HttpRequestMessage(HttpMethod.Post, url);
            request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", token);
            request.Content = new StringContent(
                System.Text.Json.JsonSerializer.Serialize(payload),
                System.Text.Encoding.UTF8,
                "application/json");

            var response = await client.SendAsync(request, cancellationToken).ConfigureAwait(false);
            var content = await response.Content.ReadAsStringAsync(cancellationToken).ConfigureAwait(false);
            var statusCode = (int)response.StatusCode;
            if (!response.IsSuccessStatusCode)
            {
                _logger.Warn("SyPago POST user/key/symetric respondió {StatusCode}: {Content}", response.StatusCode, content);
                throw new InvalidOperationException($"SyPago respondió {statusCode}: {content}");
            }
            return (content, statusCode);
        }
    }
}
