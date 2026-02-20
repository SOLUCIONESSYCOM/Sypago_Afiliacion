using Microsoft.AspNetCore.Mvc;
using Microsoft.Extensions.Primitives;
using NLog;
using NLog.Web;
using SypagoAfiliacionCuentasAPI;

Logger logger = null;

var path = Path.Join(Path.GetDirectoryName(System.Reflection.Assembly.GetEntryAssembly().Location), "config");

logger = LogManager.Setup().LoadConfigurationFromFile(Path.Join(path, "nlog.config")).
    RegisterNLogWeb().GetCurrentClassLogger();

var c = new ConfigurationBuilder();

var file = File.ReadAllText(Path.Join(path, "appsettings.json"));

logger.Trace(file);

c.SetBasePath(path);
c.AddJsonFile("appsettings.json", false, true);
c.AddCommandLine(args);

var configuration = c.Build();

ChangeToken.OnChange(
         () => configuration.GetReloadToken(), () =>
         {
             logger.Debug("El AppSetting Ha Sido Modificado");
         });


var builder = WebApplication.CreateBuilder(args);


builder.Configuration.AddConfiguration(configuration);
builder.Logging.ClearProviders();
builder.WebHost.UseNLog();

builder.Services.AddMemoryCache();
builder.Services.AddHttpClient();
builder.Services.AddSingleton<CredentialsService>();
builder.Services.AddSingleton<SypagoConfigService>();
builder.Services.AddSingleton<SypagoAuthService>();
builder.Services.AddSingleton<SypagoService>();
builder.Services.AddSingleton<CryptoService>();
builder.Services.AddSingleton<SypagoFlowAffiliationService>();

builder.Services.AddCors();
builder.Services.AddOpenApi();

var app = builder.Build();

app.UseCors(policy => policy.AllowAnyOrigin().AllowAnyMethod().AllowAnyHeader());

if (app.Environment.IsDevelopment())
{
    app.MapOpenApi();
}

app.MapGet("/api/v1/credentials", ([FromServices] CredentialsService credentialsService) =>
{
    var credentials = credentialsService.GetCredentials();

    if (credentials.IsEmpty())
    {
        return Results.Json(new { error = "no hay credenciales almacenadas" }, statusCode: 404);
    }

    return Results.Ok(credentials);

});

app.MapPost("/api/v1/credentials", ([FromBody] ClientCredentials newCredentials,
    [FromServices] CredentialsService credentialsService) =>
{
    if (newCredentials == null || newCredentials.IsEmpty())
    {
        return Results.BadRequest("Las credenciales proporcionadas no son válidas.");
    }

    credentialsService.SetCredentials(newCredentials);

    return Results.Ok("Credenciales actualizadas correctamente.");
});

// Configuración del entorno SyPago (URL base, ruta de token, uso de API key constante)
app.MapGet("/api/v1/config/sypago", ([FromServices] SypagoConfigService configService) =>
{
    var config = configService.GetConfig();
    return Results.Ok(config);
});

app.MapPost("/api/v1/config/sypago", ([FromBody] SypagoEnvironmentConfig config,
    [FromServices] SypagoConfigService configService) =>
{
    if (config == null)
        return Results.BadRequest("El cuerpo de la petición no es válido.");
    configService.SetConfig(config);
    return Results.Ok("Configuración SyPago guardada correctamente.");
});

// Guardar credenciales + config y probar: obtener JWT, llamar GET api/v1/user; solo persiste si SyPago responde OK.
app.MapPost("/api/v1/config/sypago/save-and-test", async (
    [FromBody] SaveAndTestRequest body,
    [FromServices] SypagoService sypagoService,
    CancellationToken ct) =>
{
    try
    {
        var content = await sypagoService.SaveAndTestAsync(body, ct);
        return Results.Content(content, "application/json");
    }
    catch (InvalidOperationException ex)
    {
        var isUpstream = ex.Message.StartsWith("SyPago respondió") || ex.Message.StartsWith("Error de red");
        return Results.Json(new { error = ex.Message }, statusCode: isUpstream ? 502 : 400);
    }
});

// Obtener Bearer token para SyPago (constante = Secret; dinámico = llamada al endpoint de token)
app.MapGet("/api/v1/auth/token", async ([FromServices] SypagoAuthService authService, CancellationToken ct) =>
{
    try
    {
        var token = await authService.GetBearerTokenAsync(ct);
        return Results.Ok(new { access_token = token, token_type = "Bearer" });
    }
    catch (InvalidOperationException ex)
    {
        return Results.Json(new { error = ex.Message }, statusCode: 400);
    }
});

// Llave pública del usuario en SyPago (GET api/v1/user/key) — devuelve llave, respuesta y status code de SyPago
app.MapGet("/api/v1/sypago/user/key", async ([FromServices] SypagoService sypagoService, CancellationToken ct) =>
{
    try
    {
        var (publicKey, fullResponse, statusCode) = await sypagoService.GetUserPublicKeyAsync(ct);
        return Results.Ok(new { public_key = publicKey, response_from_sypago = fullResponse, status_code = statusCode });
    }
    catch (InvalidOperationException ex)
    {
        var isUpstream = ex.Message.StartsWith("SyPago respondió");
        return Results.Json(new { error = ex.Message }, statusCode: isUpstream ? 502 : 400);
    }
});

// Generar solo la llave simétrica en claro (Base64), sin cifrar — para que el usuario la copie o use en pruebas
app.MapGet("/api/v1/sypago/key/generate-raw", ([FromServices] CryptoService cryptoService) =>
{
    try
    {
        var (_, keyB64) = cryptoService.GenerateSymmetricKey();
        return Results.Ok(new { raw_key_b64 = keyB64 });
    }
    catch (Exception ex)
    {
        return Results.Json(new { error = ex.Message }, statusCode: 400);
    }
});

// Generar llave simétrica y cifrarla con la llave pública del servidor (para luego registrar en SyPago)
app.MapPost("/api/v1/sypago/key/generate", ([FromBody] GenerateKeyRequest body, [FromServices] CryptoService cryptoService) =>
{
    if (body == null || string.IsNullOrWhiteSpace(body.ServerPublicKeyPem))
        return Results.BadRequest("server_public_key_pem es requerido.");
    try
    {
        var (payload, rawKeyB64) = cryptoService.GenerateAndEncryptSymmetricKey(body.ServerPublicKeyPem);
        return Results.Ok(new GenerateKeyResponse { Payload = payload, RawKeyB64 = rawKeyB64 });
    }
    catch (Exception ex)
    {
        return Results.Json(new { error = ex.Message }, statusCode: 400);
    }
});

// Registrar llave simétrica en SyPago (POST api/v1/user/key/symetric) — devuelve respuesta y status code de SyPago
app.MapPost("/api/v1/sypago/key/register", async ([FromBody] SecureKeyPayload payload, [FromServices] SypagoService sypagoService, CancellationToken ct) =>
{
    if (payload == null)
        return Results.BadRequest("El payload es requerido.");
    try
    {
        var (responseBody, statusCode) = await sypagoService.RegisterSymmetricKeyAsync(payload, ct);
        return Results.Ok(new { message = "Llave simétrica registrada correctamente.", response_from_sypago = responseBody, status_code = statusCode });
    }
    catch (InvalidOperationException ex)
    {
        var isUpstream = ex.Message.StartsWith("SyPago respondió");
        return Results.Json(new { error = ex.Message }, statusCode: isUpstream ? 502 : 400);
    }
});

// Flujo de afiliación: bancos con HasAccountLinkingFlow (GET api/v1/banks en SyPago, filtrado) — respuesta explicativa
app.MapGet("/api/v1/sypago/banks/account-linking", async ([FromServices] SypagoFlowAffiliationService flowService, CancellationToken ct) =>
{
    try
    {
        var result = await flowService.GetBanksWithAccountLinkingFlowAsync(ct);
        return Results.Ok(result);
    }
    catch (InvalidOperationException ex)
    {
        var isUpstream = ex.Message.StartsWith("SyPago respondió");
        return Results.Json(new { error = ex.Message }, statusCode: isUpstream ? 502 : 400);
    }
});

// Flujo de afiliación: obtener flow del banco (GET api/v1/bank/affiliate/flow en SyPago)
app.MapGet("/api/v1/sypago/bank/affiliate/flow", async ([FromQuery] string? bank_code, [FromQuery] string? acct_type, [FromServices] SypagoFlowAffiliationService flowService, CancellationToken ct) =>
{
    if (string.IsNullOrWhiteSpace(bank_code))
        return Results.BadRequest("bank_code es requerido.");
    try
    {
        var result = await flowService.GetBankAffiliateFlowAsync(bank_code, acct_type ?? "CNTA", ct);
        return Results.Ok(result);
    }
    catch (InvalidOperationException ex)
    {
        var isUpstream = ex.Message.StartsWith("SyPago respondió");
        return Results.Json(new { error = ex.Message }, statusCode: isUpstream ? 502 : 400);
    }
});

// Iniciar flujo de afiliación: backend cifra el payload y reenvía a SyPago POST api/v1/account/affiliate
app.MapPost("/api/v1/sypago/account/affiliate", async ([FromBody] StartAffiliationRequest body, [FromServices] SypagoFlowAffiliationService flowService, CancellationToken ct) =>
{
    if (body == null)
        return Results.BadRequest("body es requerido.");
    try
    {
        var content = await flowService.PostAccountAffiliateAsync(body, ct);
        var parsed = string.IsNullOrEmpty(content) ? null : System.Text.Json.JsonSerializer.Deserialize<object>(content);
        return Results.Json(parsed ?? new { }, statusCode: 201);
    }
    catch (InvalidOperationException ex)
    {
        var isUpstream = ex.Message.StartsWith("SyPago respondió");
        return Results.Json(new { error = ex.Message }, statusCode: isUpstream ? 502 : 400);
    }
});

// Procesar un step del flujo: PUT api/v1/account/affiliate/{flowId}/{stepName}
app.MapPut("/api/v1/sypago/account/affiliate/{flowId}/{stepName}", async (string flowId, string stepName, [FromBody] object? body, [FromServices] SypagoFlowAffiliationService flowService, CancellationToken ct) =>
{
    try
    {
        var bodyJson = body == null ? "{}" : System.Text.Json.JsonSerializer.Serialize(body);
        var content = await flowService.PutStepAsync(flowId, stepName, bodyJson, ct);
        var parsed = string.IsNullOrEmpty(content) ? null : System.Text.Json.JsonSerializer.Deserialize<object>(content);
        return Results.Json(parsed ?? new { });
    }
    catch (InvalidOperationException ex)
    {
        var isUpstream = ex.Message.StartsWith("SyPago respondió");
        return Results.Json(new { error = ex.Message }, statusCode: isUpstream ? 502 : 400);
    }
});

// Ejecutar una acción: POST api/v1/account/affiliate/{flowId}/action/{actionName}
app.MapPost("/api/v1/sypago/account/affiliate/{flowId}/action/{actionName}", async (string flowId, string actionName, [FromBody] object? body, [FromServices] SypagoFlowAffiliationService flowService, CancellationToken ct) =>
{
    try
    {
        var bodyJson = body == null ? "{}" : System.Text.Json.JsonSerializer.Serialize(body);
        var content = await flowService.PostActionAsync(flowId, actionName, bodyJson, ct);
        var parsed = string.IsNullOrEmpty(content) ? null : System.Text.Json.JsonSerializer.Deserialize<object>(content);
        return Results.Json(parsed ?? new { });
    }
    catch (InvalidOperationException ex)
    {
        var isUpstream = ex.Message.StartsWith("SyPago respondió");
        return Results.Json(new { error = ex.Message }, statusCode: isUpstream ? 502 : 400);
    }
});

app.Run();

