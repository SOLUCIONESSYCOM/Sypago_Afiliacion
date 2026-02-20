using NLog;
using System.Net.Http.Headers;
using System.Text.Json;

namespace SypagoAfiliacionCuentasAPI
{
    /// <summary>
    /// Servicio para el flujo de afiliación: consume endpoints de SyPago relacionados con bancos y afiliación.
    /// </summary>
    public class SypagoFlowAffiliationService
    {
        private static readonly Logger _logger = LogManager.GetCurrentClassLogger();
        private const string BanksPath = "api/v1/banks";

        private readonly SypagoConfigService _configService;
        private readonly SypagoAuthService _authService;
        private readonly IHttpClientFactory _httpClientFactory;
        private readonly CryptoService _cryptoService;

        public SypagoFlowAffiliationService(
            SypagoConfigService configService,
            SypagoAuthService authService,
            IHttpClientFactory httpClientFactory,
            CryptoService cryptoService)
        {
            _configService = configService;
            _authService = authService;
            _httpClientFactory = httpClientFactory;
            _cryptoService = cryptoService;
        }

        /// <summary>
        /// Obtiene de SyPago la lista de bancos (GET api/v1/banks), filtra por HasAccountLinkingFlow == true
        /// y devuelve lista filtrada más status code y respuesta cruda para el flujo explicativo.
        /// </summary>
        public async Task<BanksWithLinkingFlowResult> GetBanksWithAccountLinkingFlowAsync(CancellationToken cancellationToken = default)
        {
            var config = _configService.GetConfig();
            if (string.IsNullOrWhiteSpace(config.SypagoBaseUrl))
                throw new InvalidOperationException("Config no válida (sypago_base_url requerido).");

            string token = await _authService.GetBearerTokenAsync(cancellationToken).ConfigureAwait(false);
            var url = config.SypagoBaseUrl.TrimEnd('/') + "/" + BanksPath;
            var client = _httpClientFactory.CreateClient();
            var request = new HttpRequestMessage(HttpMethod.Get, url);
            request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", token);

            var response = await client.SendAsync(request, cancellationToken).ConfigureAwait(false);
            var content = await response.Content.ReadAsStringAsync(cancellationToken).ConfigureAwait(false);
            var statusCode = (int)response.StatusCode;

            if (!response.IsSuccessStatusCode)
            {
                _logger.Warn("SyPago GET banks respondió {StatusCode}: {Content}", response.StatusCode, content);
                throw new InvalidOperationException($"SyPago respondió {statusCode}: {content}");
            }

            var rawJson = JsonSerializer.Deserialize<System.Text.Json.JsonElement>(content);
            var banks = JsonSerializer.Deserialize<List<SypagoBank>>(content);
            if (banks == null)
                return new BanksWithLinkingFlowResult(Array.Empty<BankOption>(), statusCode, rawJson);

            var filtered = banks
                .Where(b => b.HasAccountLinkingFlow)
                .Select(b => new BankOption { Code = b.Code ?? "", Name = b.Name ?? "" })
                .OrderBy(b => b.Name)
                .ToList();

            _logger.Info("Bancos con flujo de afiliación: {Count} de {Total}", filtered.Count, banks.Count);
            return new BanksWithLinkingFlowResult(filtered, statusCode, rawJson);
        }

        private const string BankAffiliateFlowPath = "api/v1/bank/affiliate/flow";

        /// <summary>
        /// Obtiene el flujo de afiliación de un banco desde SyPago (GET api/v1/bank/affiliate/flow).
        /// </summary>
        public async Task<BankAffiliateFlowResult> GetBankAffiliateFlowAsync(string bankCode, string acctType = "CNTA", CancellationToken cancellationToken = default)
        {
            if (string.IsNullOrWhiteSpace(bankCode))
                throw new ArgumentException("bank_code es requerido.", nameof(bankCode));

            var config = _configService.GetConfig();
            if (string.IsNullOrWhiteSpace(config.SypagoBaseUrl))
                throw new InvalidOperationException("Config no válida (sypago_base_url requerido).");

            string token = await _authService.GetBearerTokenAsync(cancellationToken).ConfigureAwait(false);
            var url = $"{config.SypagoBaseUrl.TrimEnd('/')}/{BankAffiliateFlowPath}?bank_code={Uri.EscapeDataString(bankCode)}&acct_type={Uri.EscapeDataString(acctType)}";
            var client = _httpClientFactory.CreateClient();
            var request = new HttpRequestMessage(HttpMethod.Get, url);
            request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", token);

            var response = await client.SendAsync(request, cancellationToken).ConfigureAwait(false);
            var content = await response.Content.ReadAsStringAsync(cancellationToken).ConfigureAwait(false);
            var statusCode = (int)response.StatusCode;

            if (!response.IsSuccessStatusCode)
            {
                _logger.Warn("SyPago GET bank/affiliate/flow respondió {StatusCode}: {Content}", response.StatusCode, content);
                throw new InvalidOperationException($"SyPago respondió {statusCode}: {content}");
            }

            var rawJson = JsonSerializer.Deserialize<System.Text.Json.JsonElement>(content);
            return new BankAffiliateFlowResult(rawJson, statusCode, content);
        }

        private const string AccountAffiliatePath = "api/v1/account/affiliate";

        /// <summary>
        /// Cifra el payload con la llave simétrica y envía a SyPago POST api/v1/account/affiliate.
        /// </summary>
        public async Task<string> PostAccountAffiliateAsync(StartAffiliationRequest body, CancellationToken cancellationToken = default)
        {
            if (body?.Payload == null || string.IsNullOrWhiteSpace(body.RawKeyB64))
                throw new InvalidOperationException("payload y raw_key_b64 son requeridos.");

            var config = _configService.GetConfig();
            if (string.IsNullOrWhiteSpace(config.SypagoBaseUrl))
                throw new InvalidOperationException("Config no válida (sypago_base_url requerido).");

            string plainJson = body.Payload.Value.GetRawText();
            EncryptedDataPayload encrypted = _cryptoService.EncryptWithSymmetric(plainJson, body.RawKeyB64);

            string token = await _authService.GetBearerTokenAsync(cancellationToken).ConfigureAwait(false);
            var url = config.SypagoBaseUrl.TrimEnd('/') + "/" + AccountAffiliatePath;
            var client = _httpClientFactory.CreateClient();
            var request = new HttpRequestMessage(HttpMethod.Post, url);
            request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", token);
            request.Content = new StringContent(
                JsonSerializer.Serialize(encrypted),
                System.Text.Encoding.UTF8,
                "application/json");

            var response = await client.SendAsync(request, cancellationToken).ConfigureAwait(false);
            var content = await response.Content.ReadAsStringAsync(cancellationToken).ConfigureAwait(false);

            if (!response.IsSuccessStatusCode)
            {
                _logger.Warn("SyPago POST account/affiliate respondió {StatusCode}: {Content}", response.StatusCode, content);
                throw new InvalidOperationException($"SyPago respondió {(int)response.StatusCode}: {content}");
            }

            return content;
        }

        /// <summary>
        /// Procesa un step del flujo: PUT api/v1/account/affiliate/{flowId}/{stepName}.
        /// </summary>
        public async Task<string> PutStepAsync(string flowId, string stepName, string bodyJson, CancellationToken cancellationToken = default)
        {
            if (string.IsNullOrWhiteSpace(flowId) || string.IsNullOrWhiteSpace(stepName))
                throw new InvalidOperationException("flowId y stepName son requeridos.");

            var config = _configService.GetConfig();
            if (string.IsNullOrWhiteSpace(config.SypagoBaseUrl))
                throw new InvalidOperationException("Config no válida (sypago_base_url requerido).");

            string token = await _authService.GetBearerTokenAsync(cancellationToken).ConfigureAwait(false);
            var url = $"{config.SypagoBaseUrl.TrimEnd('/')}/{AccountAffiliatePath}/{Uri.EscapeDataString(flowId)}/{Uri.EscapeDataString(stepName)}";
            var client = _httpClientFactory.CreateClient();
            var request = new HttpRequestMessage(HttpMethod.Put, url);
            request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", token);
            request.Content = new StringContent(bodyJson ?? "{}", System.Text.Encoding.UTF8, "application/json");

            var response = await client.SendAsync(request, cancellationToken).ConfigureAwait(false);
            var content = await response.Content.ReadAsStringAsync(cancellationToken).ConfigureAwait(false);

            if (!response.IsSuccessStatusCode)
            {
                _logger.Warn("SyPago PUT account/affiliate step respondió {StatusCode}: {Content}", response.StatusCode, content);
                throw new InvalidOperationException($"SyPago respondió {(int)response.StatusCode}: {content}");
            }

            return content;
        }

        /// <summary>
        /// Ejecuta una acción del step actual: POST api/v1/account/affiliate/{flowId}/action/{actionName}.
        /// </summary>
        public async Task<string> PostActionAsync(string flowId, string actionName, string? bodyJson, CancellationToken cancellationToken = default)
        {
            if (string.IsNullOrWhiteSpace(flowId) || string.IsNullOrWhiteSpace(actionName))
                throw new InvalidOperationException("flowId y actionName son requeridos.");

            var config = _configService.GetConfig();
            if (string.IsNullOrWhiteSpace(config.SypagoBaseUrl))
                throw new InvalidOperationException("Config no válida (sypago_base_url requerido).");

            string token = await _authService.GetBearerTokenAsync(cancellationToken).ConfigureAwait(false);
            var url = $"{config.SypagoBaseUrl.TrimEnd('/')}/{AccountAffiliatePath}/{Uri.EscapeDataString(flowId)}/action/{Uri.EscapeDataString(actionName)}";
            var client = _httpClientFactory.CreateClient();
            var request = new HttpRequestMessage(HttpMethod.Post, url);
            request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", token);
            request.Content = new StringContent(string.IsNullOrEmpty(bodyJson) ? "{}" : bodyJson, System.Text.Encoding.UTF8, "application/json");

            var response = await client.SendAsync(request, cancellationToken).ConfigureAwait(false);
            var content = await response.Content.ReadAsStringAsync(cancellationToken).ConfigureAwait(false);

            if (!response.IsSuccessStatusCode)
            {
                _logger.Warn("SyPago POST account/affiliate action respondió {StatusCode}: {Content}", response.StatusCode, content);
                throw new InvalidOperationException($"SyPago respondió {(int)response.StatusCode}: {content}");
            }

            return content;
        }
    }
}
