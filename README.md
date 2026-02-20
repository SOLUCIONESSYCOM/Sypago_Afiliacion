# Sypago Afiliación — Guía e integración de ejemplo

Este repositorio sirve de **guía y ejemplo** para quienes vayan a integrar con SyPago e implementar el **flujo de afiliación de cuentas** para sus usuarios. Incluye código de referencia (cifrado simétrico, registro de llaves, llamadas a la API) y una demo funcional.

---

## Documentación del proceso

La descripción completa del flujo, endpoints, modelos y seguridad está en:

**[Documentación: Proceso de afiliación de cuentas vía API](docs/afiliacion_proceso.md)**

Ahí se detalla:

- Requisitos previos (autenticación, permisos, cifrado)
- Paso 1: Obtener la llave pública del usuario
- Paso 2: Guardar la llave simétrica (cifrada)
- Paso 3: Consultar el flujo del banco
- Paso 4: Iniciar el flujo de afiliación (body cifrado)
- Consultar un flujo en proceso
- Paso 5: Procesar un step (ej. OTP)
- Paso 6: Ejecutar una acción (ej. reenviar OTP)
- Modelos de respuesta, errores y códigos HTTP

---

## Flujo resumido (para el integrador)

1. **GET** `api/v1/user/key` → Llave pública del usuario.
2. **POST** `api/v1/user/key/symetric` → Enviar llave simétrica cifrada (una vez por usuario/sesión).
3. **GET** `api/v1/bank/affiliate/flow?bank_code=XXXX&acct_type=CNTA` → Conocer steps y acciones del banco.
4. **POST** `api/v1/account/affiliate` → Body: payload cifrado (AffiliationAcct). Respuesta: `flow_id` y `next_step`.
5. Opcional: **GET** `api/v1/account/affiliate/{flowId}` → Estado del flujo.
6. Mientras `status === "CHALLENGE_REQUIRED"`: **PUT** step y, si aplica, **POST** acciones (ej. reenviar OTP).
7. Cuando `status === "COMPLETED"`, usar `account_id` para la cuenta afiliada.

---

## Estructura del repositorio

```
Sypago_Afiliacion/
├── docs/
│   └── afiliacion_proceso.md   # Documentación completa del proceso y la API
├── back_end/
│   ├── golang/                 # Ejemplo en Go: CryptoService + CLI de prueba
│   │   ├── main.go             # CLI (auth, key, flow, affiliate, encrypt/decrypt)
│   │   ├── crypto_service.go   # Cifrado simétrico y generación de llave con ECDH
│   │   ├── sypago_client.go    # Cliente HTTP para la API de SyPago
│   │   ├── config.go
│   │   ├── models.go
│   │   └── appsettings.json   # Configuración (base URL, credenciales)
│   │
│   └── cs/                     # Ejemplo en C#: CryptoService + API para la demo
│       └── SypagoAfiliacionCuentasAPI/
│           ├── CryptoService.cs       # Cifrado simétrico (AES-GCM) y llave con ECDH
│           ├── SypagoAuthService.cs
│           ├── SypagoService.cs       # Cliente de la API de SyPago
│           ├── SypagoFlowAffiliationService.cs
│           ├── Program.cs             # API REST que usa el front de demostración
│           └── ...
│
└── front_end/                  # Front de demostración del flujo de afiliación
    └── sypago_afiliacion/      # (conecta contra la API C#)
```

---

## Qué incluye hoy

| Componente | Descripción |
|------------|-------------|
| **CryptoService** | Encriptación simétrica (AES-GCM) y generación/registro de llave simétrica cifrada con la llave pública del servidor (ECDH). Implementado en **Go** y **C#**. |
| **CLI de prueba (Go)** | Herramienta de línea de comandos para obtener token, llave pública, registrar llave simétrica, listar bancos, consultar flujo, iniciar afiliación, procesar steps y acciones, y probar encrypt/decrypt. |
| **API de demostración (C#)** | API en C# que implementa el mismo flujo y sirve de backend para el front de demostración. Reutiliza el mismo `CryptoService` y clientes hacia SyPago. |
| **Front de demostración** | Aplicación front que consume la API C# para mostrar el flujo de afiliación de punta a punta. |

---

## Estado y roadmap

El repositorio **aún no está completo**. La idea a futuro es:

- **CryptoService** con la misma lógica de encriptación simétrica en **más lenguajes** (por ejemplo Node/TypeScript, Python, etc.).
- **CLI simple** para testeo en más entornos o lenguajes, además del actual en Go.

Por ahora tenéis:

- Ejemplo de uso completo en **Go** (CryptoService + CLI).
- Ejemplo y API de demo en **C#** (CryptoService + API que usa el front).

---

## Uso rápido

### Go (CLI)

1. Entra en `back_end/golang`.
2. Configura `appsettings.json` (o usa flags): `SypagoBaseUrl`, `ClientId`, `ClientSecret`, etc.
3. Compila y ejecuta:

   ```bash
   go build -o sypago-cli .
   ./sypago-cli help
   ```

   Comandos útiles:

   - `sypago-cli auth token` — Obtener Bearer token.
   - `sypago-cli sypago pubkey` — Llave pública del usuario.
   - `sypago-cli key gen` / `key encrypt` / `key register` — Generar y registrar llave simétrica.
   - `sypago-cli flow -bank=0172` — Flujo del banco.
   - `sypago-cli affiliate start -payload=<archivo> -key=<KEY_B64>` — Iniciar afiliación (cifra y envía).

### C# (API de demo)

1. Abre la solución en `back_end/cs/SypagoAfiliacionCuentasAPI`.
2. Configura `appsettings.json` (o variables de entorno) con la URL de SyPago y credenciales.
3. Ejecuta la API y, opcionalmente, el front contra esa API para probar el flujo de afiliación.

---

## Seguridad y requisitos

- Todas las rutas de la API de SyPago requieren **autenticación** (p. ej. JWT).
- Los endpoints de afiliación requieren el permiso **`ApiKeyAffiliationAction`**.
- Los datos sensibles de afiliación van **cifrados**: el cliente genera una llave simétrica de sesión, cifra el payload con ella y envía la llave simétrica cifrada con la llave pública del usuario (`POST api/v1/user/key/symetric`). Detalles en [docs/afiliacion_proceso.md](docs/afiliacion_proceso.md).

---

Para dudas sobre permisos, esquemas de cifrado o integración, contactar al equipo de integración de SyPago.
