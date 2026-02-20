using System.Text.Json.Serialization;

namespace SypagoAfiliacionCuentasAPI
{
    public class EncryptedDataPayload
    {
        [JsonPropertyName("ciphertext")]
        public string Ciphertext { get; set; } = string.Empty;


        [JsonPropertyName("iv")]
        public string Iv { get; set; } = string.Empty;


        [JsonPropertyName("tag")]
        public string Tag { get; set; } = string.Empty;

    }

    public class SecureKeyPayload
    {
        [JsonPropertyName("ephemeral_public_key")]
        public string EphemeralPublicKey { get; set; }

        [JsonPropertyName("encrypted_symmetric_key")]
        public string EncryptedSymmetricKey { get; set; }

        [JsonPropertyName("iv")]
        public string Iv { get; set; }
    }

    public class ClientCredentials
    {
        [JsonPropertyName("client_id")]
        public string ClientId { get; set; }

        [JsonPropertyName("secret")]
        public string ClientSecret { get; set; }

        [JsonPropertyName("is_constant")]
        public bool IsConstantApiKey { get; set; }


        public bool IsEmpty()
        {
            return string.IsNullOrWhiteSpace(ClientId) || string.IsNullOrWhiteSpace(ClientSecret);
        }
    }

    /// <summary>
    /// Cuerpo de la petición POST al endpoint de token de SyPago.
    /// </summary>
    public class TokenRequest
    {
        [JsonPropertyName("client_id")]
        public string ClientId { get; set; } = string.Empty;

        [JsonPropertyName("secret")]
        public string Secret { get; set; } = string.Empty;
    }

    /// <summary>
    /// Respuesta del endpoint de token de SyPago. Se usan access_token y expires_in para caché.
    /// </summary>
    public class TokenResponse
    {
        [JsonPropertyName("access_token")]
        public string AccessToken { get; set; } = string.Empty;

        [JsonPropertyName("expires_in")]
        public int ExpiresIn { get; set; }

        [JsonPropertyName("refresh_expires_in")]
        public int RefreshExpiresIn { get; set; }

        [JsonPropertyName("refresh_token")]
        public string RefreshToken { get; set; } = string.Empty;

        [JsonPropertyName("token_type")]
        public string TokenType { get; set; } = "Bearer";

        [JsonPropertyName("not_before_policy")]
        public int NotBeforePolicy { get; set; }

        [JsonPropertyName("session_state")]
        public string SessionState { get; set; } = string.Empty;

        [JsonPropertyName("scope")]
        public string Scope { get; set; } = string.Empty;
    }

    /// <summary>
    /// Parámetros de entorno/configuración persistidos para la integración con SyPago/SyCloud.
    /// </summary>
    public class SypagoEnvironmentConfig
    {
        [JsonPropertyName("sypago_base_url")]
        public string SypagoBaseUrl { get; set; } = string.Empty;

        [JsonPropertyName("token_path")]
        public string TokenPath { get; set; } = "api/v1/auth/token";
    }

    /// <summary>
    /// Cuerpo para Guardar y Probar: credenciales + config. Se guardan y se llama a GET api/v1/user de SyPago.
    /// </summary>
    public class SaveAndTestRequest
    {
        [JsonPropertyName("credentials")]
        public ClientCredentials Credentials { get; set; }

        [JsonPropertyName("config")]
        public SypagoEnvironmentConfig Config { get; set; }
    }

    public class GenerateKeyRequest
    {
        [JsonPropertyName("server_public_key_pem")]
        public string ServerPublicKeyPem { get; set; } = string.Empty;
    }

    public class GenerateKeyResponse
    {
        [JsonPropertyName("payload")]
        public SecureKeyPayload Payload { get; set; }

        [JsonPropertyName("raw_key_b64")]
        public string RawKeyB64 { get; set; } = string.Empty;
    }

    /// <summary>
    /// Modelo de banco devuelto por SyPago GET api/v1/banks.
    /// </summary>
    public class SypagoBank
    {
        [JsonPropertyName("Code")]
        public string Code { get; set; } = string.Empty;

        [JsonPropertyName("Name")]
        public string Name { get; set; } = string.Empty;

        [JsonPropertyName("Active")]
        public bool Active { get; set; }

        [JsonPropertyName("SypagoClient")]
        public bool SypagoClient { get; set; }

        [JsonPropertyName("HasAccountLinkingFlow")]
        public bool HasAccountLinkingFlow { get; set; }

        // Otros campos del response por si se necesitan después
        [JsonPropertyName("EnableTransitionAccount")]
        public bool EnableTransitionAccount { get; set; }

        [JsonPropertyName("VerifyType")]
        public int VerifyType { get; set; }

        [JsonPropertyName("IsSmsOtp")]
        public bool IsSmsOtp { get; set; }

        [JsonPropertyName("SmsOtpAddress")]
        public string SmsOtpAddress { get; set; } = string.Empty;

        [JsonPropertyName("SmsOtpText")]
        public string SmsOtpText { get; set; } = string.Empty;

        [JsonPropertyName("IsDebitOTP")]
        public bool IsDebitOTP { get; set; }

        [JsonPropertyName("DisabledValidationAccount")]
        public bool DisabledValidationAccount { get; set; }

        [JsonPropertyName("IsDommiciliation")]
        public bool IsDommiciliation { get; set; }
    }

    /// <summary>
    /// DTO para el front: solo código y nombre del banco (bancos con flujo de afiliación).
    /// </summary>
    public class BankOption
    {
        [JsonPropertyName("code")]
        public string Code { get; set; } = string.Empty;

        [JsonPropertyName("name")]
        public string Name { get; set; } = string.Empty;
    }

    /// <summary>
    /// Respuesta del endpoint de bancos con flujo de afiliación: lista filtrada, status code y respuesta cruda de SyPago.
    /// </summary>
    public class BanksWithLinkingFlowResult
    {
        [JsonPropertyName("banks")]
        public IReadOnlyList<BankOption> Banks { get; set; } = Array.Empty<BankOption>();

        [JsonPropertyName("status_code")]
        public int StatusCode { get; set; }

        [JsonPropertyName("response_from_sypago")]
        public System.Text.Json.JsonElement? ResponseFromSypago { get; set; }

        public BanksWithLinkingFlowResult() { }

        public BanksWithLinkingFlowResult(IReadOnlyList<BankOption> banks, int statusCode, System.Text.Json.JsonElement? responseFromSypago)
        {
            Banks = banks ?? Array.Empty<BankOption>();
            StatusCode = statusCode;
            ResponseFromSypago = responseFromSypago;
        }
    }

    /// <summary>
    /// Respuesta del endpoint de flujo de afiliación de un banco: flow, status code y respuesta cruda de SyPago.
    /// </summary>
    public class BankAffiliateFlowResult
    {
        [JsonPropertyName("flow")]
        public System.Text.Json.JsonElement? Flow { get; set; }

        [JsonPropertyName("status_code")]
        public int StatusCode { get; set; }

        [JsonPropertyName("response_from_sypago")]
        public string? ResponseFromSypago { get; set; }

        public BankAffiliateFlowResult() { }

        public BankAffiliateFlowResult(System.Text.Json.JsonElement? flow, int statusCode, string? responseFromSypago)
        {
            Flow = flow;
            StatusCode = statusCode;
            ResponseFromSypago = responseFromSypago;
        }
    }

    /// <summary>
    /// Request para iniciar afiliación: payload en claro (AffiliationAcct) + llave simétrica en Base64 para cifrar.
    /// </summary>
    public class StartAffiliationRequest
    {
        [JsonPropertyName("payload")]
        public System.Text.Json.JsonElement? Payload { get; set; }

        [JsonPropertyName("raw_key_b64")]
        public string RawKeyB64 { get; set; } = string.Empty;
    }
}
