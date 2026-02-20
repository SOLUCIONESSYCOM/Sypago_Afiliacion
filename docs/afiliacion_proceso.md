# Documentación: Proceso de afiliación de cuentas vía API

Esta guía describe el flujo completo para afiliar una cuenta bancaria usando la API de SyPago, desde el registro de la llave simétrica del cliente hasta el procesamiento de los pasos (steps) y acciones del flujo de afiliación.

---

## Índice

1. [Requisitos previos y seguridad](#1-requisitos-previos-y-seguridad)
2. [Paso 1: Obtener la llave pública del usuario](#2-paso-1-obtener-la-llave-pública-del-usuario)
3. [Paso 2: Guardar la llave simétrica](#3-paso-2-guardar-la-llave-simétrica)
4. [Paso 3: Consultar el flujo del banco](#4-paso-3-consultar-el-flujo-del-banco)
5. [Paso 4: Iniciar el flujo de afiliación](#5-paso-4-iniciar-el-flujo-de-afiliación)
6. [Consultar un flujo en proceso](#6-consultar-un-flujo-en-proceso)
7. [Paso 5: Procesar un step](#7-paso-5-procesar-un-step)
8. [Paso 6: Ejecutar una acción](#8-paso-6-ejecutar-una-acción)
9. [Modelos de respuesta y errores](#9-modelos-de-respuesta-y-errores)
10. [Flujo resumido y códigos de estado](#10-flujo-resumido-y-códigos-de-estado)

---

## 1. Requisitos previos y seguridad

- **Autenticación**: Todas las rutas requieren autorización (token JWT o mecanismo configurado).
- **Afiliación**: Los endpoints de afiliación (`/api/v1/account/affiliate/*`) requieren el permiso `ApiKeyAffiliationAction`.
- **Cifrado**: Los datos sensibles de la afiliación se envían cifrados. El cliente debe:
  1. Obtener la llave pública del usuario.
  2. Generar una llave simétrica de sesión y cifrar con ella el payload de afiliación.
  3. Cifrar la llave simétrica con la llave pública del usuario y enviarla en `POST api/v1/user/key/symetric`.
- **Rate limiting**: Los endpoints aplican límite por IP (`RatelimitByIpPolicyName`).

---

## 2. Paso 1: Obtener la llave pública del usuario

El cliente necesita la llave pública del usuario para cifrar la llave simétrica que luego se enviará en el paso 2.

### Endpoint

| Método | Ruta | Descripción |
|--------|------|-------------|
| `GET`  | `api/v1/user/key` | Devuelve la llave pública asimétrica del usuario autenticado. |

### Respuesta exitosa (200)

```json
{
  "public_key": "<cadena Base64 de la llave pública>"
}
```

### Uso típico

- Llamar a este endpoint con el usuario ya autenticado.
- Usar `public_key` para cifrar la llave simétrica (por ejemplo, con ECDH o RSA según el esquema del backend).
- Esa llave simétrica se usará para cifrar el cuerpo del **inicio de afiliación** (paso 4) y se envía al servidor en el **paso 2**.

---

## 3. Paso 2: Guardar la llave simétrica

Antes de iniciar cualquier flujo de afiliación, el cliente debe registrar la llave simétrica que usará para cifrar/descifrar el payload de afiliación. El servidor la almacena asociada al usuario y la utiliza para desencriptar el body del `POST api/v1/account/affiliate`.

### Endpoint

| Método | Ruta | Descripción |
|--------|------|-------------|
| `POST` | `api/v1/user/key/symetric` | Recibe y persiste la llave simétrica cifrada del usuario. |

### Cuerpo de la petición (JSON)

| Campo | Tipo | Obligatorio | Descripción |
|-------|------|-------------|-------------|
| `ephemeral_public_key` | string (Base64) | Sí | Llave pública efímera (p. ej. Diffie-Hellman / ECC). |
| `encrypted_symmetric_key` | string (Base64) | Sí | Llave simétrica cifrada (envuelve la llave de sesión). |
| `iv` | string (Base64) | Sí | Vector de inicialización; longitud entre 16 y 32 caracteres (en Base64). |

Ejemplo:

```json
{
  "ephemeral_public_key": "<Base64>",
  "encrypted_symmetric_key": "<Base64>",
  "iv": "<Base64, 16-32 chars>"
}
```

### Validaciones

- Todos los campos deben ser Base64 válido.
- `iv`: longitud válida para AES (16–32 en el formato esperado).

Si el formato es inválido, la API responde con **400 Bad Request** y un mensaje de validación.

### Respuesta exitosa

- **200 OK**: Llave guardada correctamente.

### Errores posibles

- **400**: Cuerpo vacío, JSON mal formado o validación de formato fallida.
- **403**: Usuario no autenticado o sin permisos.
- **5xx**: Error interno al descifrar o guardar la llave.

---

## 4. Paso 3: Consultar el flujo del banco

Permite conocer los pasos (steps) y requisitos del flujo de afiliación de un banco antes de iniciar la afiliación.

### Endpoint

| Método | Ruta | Descripción |
|--------|------|-------------|
| `GET` | `api/v1/bank/affiliate/flow` | Obtiene el flujo de afiliación para un banco y tipo de cuenta. |

### Parámetros de consulta (query)

| Parámetro | Tipo | Obligatorio | Descripción |
|-----------|------|-------------|-------------|
| `bank_code` | string | Sí | Código de 4 dígitos del banco (ej: `0172`). |
| `acct_type` | string | Sí | Tipo de cuenta; actualmente debe ser `CNTA`. |

Ejemplo: `GET api/v1/bank/affiliate/flow?bank_code=0172&acct_type=CNTA`

### Respuesta exitosa (200)

Estructura simplificada:

```json
{
  "bank_code": "0172",
  "flow_type": "SINGLE_STEP | MULTI_STEP",
  "account_type": "CNTA",
  "initial_requirements": { ... },
  "steps": [
    {
      "step_name": "validate_account",
      "required_data": [ { "name": "campo1", ... } ],
      "message": "Mensaje opcional",
      "available_actions": [
        {
          "action": "resend_otp",
          "required_data": [ ... ],
          "link": "...",
          "method": "POST",
          "cooldown_seconds": 60
        }
      ],
      "link": "...",
      "method": "PUT",
      "cooldown_seconds": 0
    }
  ]
}
```

- **flow_type**: `SINGLE_STEP` (un solo paso) o `MULTI_STEP` (varios pasos).
- **steps**: Lista de pasos en orden. Cada paso puede tener `required_data` (campos obligatorios para el PUT del step) y `available_actions` (acciones POST opcionales, p. ej. reenviar OTP).
- **cooldown_seconds**: Segundos de espera antes de repetir el mismo step o acción.

### Errores

- **400**: Falta `bank_code` o `acct_type`, o `bank_code` no tiene 4 dígitos, o `acct_type` no es `CNTA`.
- **403**: No autorizado.
- **404** u otro: Banco no encontrado o sin flujo configurado.

---

## 5. Paso 4: Iniciar el flujo de afiliación

Crea un nuevo proceso de afiliación. El cuerpo debe ir **cifrado** con la llave simétrica que el cliente registró en el paso 2. El servidor desencripta con esa llave y espera un JSON que cumpla el modelo de afiliación (cuenta, documento, alias, metadata).

### Endpoint

| Método | Ruta | Descripción |
|--------|------|-------------|
| `POST` | `api/v1/account/affiliate` | Inicia el flujo de afiliación. Requiere permiso `ApiKeyAffiliationAction`. |

### Cuerpo de la petición (cifrado)

El body es un **EncryptedDataPayload** en JSON. Al desencriptar, el contenido debe ser un JSON con la estructura de **AffiliationAcct**:

| Campo | Tipo | Obligatorio | Descripción |
|-------|------|-------------|-------------|
| `document_info` | object | Sí | Tipo y número de documento del titular. |
| `document_info.type` | string | Sí | Tipo: p. ej. `V`, `E`, `P` (según esquema permitido). |
| `document_info.number` | string | Sí | Número de documento (7–12 dígitos numéricos o 6–30 alfanuméricos si tipo `P`). |
| `account` | object | Sí | Datos de la cuenta a afiliar. |
| `account.bank_code` | string | Sí | Código de 4 dígitos del banco. |
| `account.type` | string | Sí | Tipo de cuenta; actualmente `CNTA` o `CELE`. |
| `account.number` | string | Sí | Número de cuenta (20 dígitos para CNTA) o teléfono para CELE. |
| `alias` | string | No | Alias de la cuenta (2–220 caracteres si se envía). |
| `metadata` | object | No | Metadatos adicionales (clave/valor). |

**EncryptedDataPayload** (lo que realmente se envía en el body):

| Campo | Tipo | Descripción |
|-------|------|-------------|
| `ciphertext` | string (Base64) | Datos cifrados (el JSON de AffiliationAcct). |
| `iv` | string (Base64) | Vector de inicialización (longitud 16–24). |
| `tag` | string (Base64) | Tag de autenticación (AES-GCM). |

Ejemplo de payload cifrado:

```json
{
  "ciphertext": "<Base64 del JSON de AffiliationAcct cifrado>",
  "iv": "<Base64>",
  "tag": "<Base64>"
}
```

### Comportamiento del servidor

1. Obtiene la llave simétrica del usuario (la guardada en el paso 2).
2. Si no existe llave simétrica → error tipo **404** (“No se pudo encontrar llave simetrica para el usuario”).
3. Desencripta el payload y valida que el JSON sea un `AffiliationAcct` válido.
4. Comprueba que la cuenta no esté ya registrada.
5. Si ya existe un proceso activo para esa cuenta y usuario, devuelve ese proceso (mismo `flow_id`, estado y `next_step`).
6. En caso contrario, crea un nuevo proceso, llama al proveedor bancario (initiate) y persiste el estado.
7. Si el flujo es de un solo paso y el banco responde éxito, puede completar y activar la cuenta en la misma respuesta.
8. Devuelve un **AffiliationResult** con `flow_id`, `status`, `next_step` y opcionalmente `error`.

### Respuesta exitosa (201)

Cuando el flujo se inicia correctamente y queda pendiente al menos un paso:

```json
{
  "flow_id": "abc123xyz",
  "status": "CHALLENGE_REQUIRED",
  "next_step": {
    "step_name": "verify_otp",
    "required_data": [ { "name": "otp", ... } ],
    "message": "Ingrese el código OTP",
    "available_actions": [ { "action": "resend_otp", ... } ],
    "link": "https://api.ejemplo.com/api/v1/account/affiliate/abc123xyz/verify_otp",
    "method": "PUT",
    "cooldown_seconds": 0
  },
  "error": null,
  "account_id": null
}
```

### Respuesta con error de negocio (422)

Cuando la cuenta ya está registrada, datos inválidos o fallo del banco:

- **status**: `FAILED`.
- **error**: Objeto con `code`, `message`, `can_retry`.

Ejemplo (cuenta ya registrada):

```json
{
  "flow_id": null,
  "status": "FAILED",
  "next_step": null,
  "error": {
    "code": "ACCOUNT_ALREADY_REGISTERED",
    "message": "La cuenta ya está registrada y verificada para otro usuario.",
    "can_retry": false
  }
}
```

### Errores de petición

- **400**: Cuerpo vacío o formato del payload cifrado inválido.
- **403**: Sin permiso de afiliación.
- **404**: Usuario sin llave simétrica registrada (debe ejecutar antes el paso 2).
- **422**: Ver arriba (cuenta duplicada, validación de documento/cuenta, etc.).

---

## 6. Consultar un flujo en proceso

Permite al usuario consultar el estado actual de un flujo de afiliación que tenga en proceso (o ya finalizado). Útil para recuperar el `next_step` tras cerrar la app, para mostrar el estado en la UI o para comprobar si el flujo ya completó o expiró.

### Endpoint

| Método | Ruta | Descripción |
|--------|------|-------------|
| `GET` | `api/v1/account/affiliate/{flowId}` | Devuelve el estado actual del flujo (en curso, completado o expirado). |

Ejemplo: `GET api/v1/account/affiliate/abc123xyz`

### Parámetros de ruta

| Parámetro | Tipo | Obligatorio | Descripción |
|-----------|------|-------------|-------------|
| `flowId` | string | Sí | Identificador del flujo devuelto al iniciar la afiliación (o en respuestas previas). |

### Comportamiento del servidor

1. Valida que el usuario esté autenticado y tenga permiso de afiliación.
2. Busca el proceso por `flowId` y verifica que pertenezca al mismo usuario y empresa.
3. Devuelve el estado real del proceso:
   - **En curso**: `status = CHALLENGE_REQUIRED`, `next_step` con el paso actual y los enlaces para PUT/POST.
   - **Completado**: `status = COMPLETED`, `next_step = null`, `account_id` con el id de la cuenta afiliada.
   - **Expirado**: `status = EXPIRED`, `next_step = null` (el proceso superó el tiempo máximo de vida).

No se requiere cuerpo en la petición.

### Respuesta exitosa (200)

Flujo en curso (pendiente de steps):

```json
{
  "flow_id": "abc123xyz",
  "status": "CHALLENGE_REQUIRED",
  "next_step": {
    "step_name": "verify_otp",
    "required_data": [ { "name": "otp", ... } ],
    "message": "Ingrese el código OTP",
    "available_actions": [ { "action": "resend_otp", "link": "...", "method": "POST" } ],
    "link": "https://api.ejemplo.com/api/v1/account/affiliate/abc123xyz/verify_otp",
    "method": "PUT",
    "cooldown_seconds": 60
  },
  "error": null,
  "account_id": null
}
```

Flujo completado:

```json
{
  "flow_id": "abc123xyz",
  "status": "COMPLETED",
  "next_step": null,
  "error": null,
  "account_id": "id_cuenta_generado"
}
```

Flujo expirado:

```json
{
  "flow_id": "abc123xyz",
  "status": "EXPIRED",
  "next_step": null,
  "error": null,
  "account_id": null
}
```

### Errores

- **400**: `flowId` vacío o no enviado.
- **403**: Usuario no autenticado o sin permiso `ApiKeyAffiliationAction`.
- **404**: Flujo no encontrado o el flujo pertenece a otro usuario/empresa.

---

## 7. Paso 5: Procesar un step

Una vez iniciado el flujo, el cliente debe ejecutar los pasos en el orden indicado en `next_step`. Cada step se envía con **PUT** usando el `flow_id` y el nombre del step devuelto en `next_step.step_name` (o en `next_step.link`).

### Endpoint

| Método | Ruta | Descripción |
|--------|------|-------------|
| `PUT` | `api/v1/account/affiliate/{flowId}/{stepName}` | Procesa el step indicado para el flujo. |

Ejemplo: `PUT api/v1/account/affiliate/abc123xyz/verify_otp`

### Cuerpo de la petición (JSON)

Un objeto con los campos definidos en `next_step.required_data`. Las claves deben coincidir con `name` de cada elemento en `required_data`. Valores como string o número según lo que indique el flujo (p. ej. OTP, códigos).

Ejemplo para un step que pide `otp`:

```json
{
  "otp": "123456"
}
```

El cuerpo no puede estar vacío si el step exige al menos un campo; si no hay datos requeridos, puede enviarse `{}`.

### Comportamiento del servidor

1. Valida que el `flowId` corresponda al usuario/empresa autenticados.
2. Comprueba que el proceso no esté ya completado ni expirado.
3. Comprueba que `stepName` coincida exactamente con `process.NextStep.StepName` (insensible a mayúsculas).
4. Valida que el body incluya todos los `required_data` del step actual.
5. Si el step tiene `cooldown_seconds`, verifica que no se haya llamado recientemente al mismo step; si no ha pasado el tiempo, responde con error de cooldown (ver sección de errores).
6. Envía los datos al proveedor bancario (ProcessStep).
7. Actualiza el estado del proceso:
   - Si el banco indica que el flujo está completo → activa la cuenta y marca el proceso como COMPLETED.
   - Si hay siguiente step → actualiza `NextStep` y persiste metadata interna.
8. Devuelve **AffiliationResult** con el nuevo `status`, `next_step` o `error`.

### Respuesta exitosa (200)

```json
{
  "flow_id": "abc123xyz",
  "status": "CHALLENGE_REQUIRED",
  "next_step": {
    "step_name": "next_step_name",
    "required_data": [ ... ],
    "link": "https://api.ejemplo.com/api/v1/account/affiliate/abc123xyz/next_step_name",
    "method": "PUT",
    "available_actions": [ ... ],
    "cooldown_seconds": 60
  },
  "error": null,
  "account_id": null
}
```

Cuando el flujo termina correctamente:

```json
{
  "flow_id": "abc123xyz",
  "status": "COMPLETED",
  "next_step": null,
  "error": null,
  "account_id": "id_cuenta_generado"
}
```

### Respuesta con error de negocio (422)

- **Step incorrecto**: `next_step` no coincide con el esperado → `WRONG_STEP`.
- **Metadata inválida**: Faltan o son inválidos los campos de `required_data` → `METADATA_BAD_FORMAT`.
- **Cooldown**: Debe esperar X segundos antes de repetir el step → `ACTION_COOLDOWN`, en el mensaje se indican los segundos restantes.
- **Proceso ya procesado**: Flujo ya COMPLETED/FAILED → `CODE_FLOW_IS_ALREDY_PROCESSED`.
- **Proceso expirado**: Tiempo de vida del flujo superado → `FLOW_EXPIRED`.

En todos estos casos el cuerpo incluye un objeto `error` con `code`, `message` y `can_retry`.

### Errores HTTP

- **400**: Cuerpo vacío cuando se requieren datos o JSON mal formado.
- **403**: No autorizado.
- **404**: `flowId` no existe o no pertenece al usuario/empresa.

---

## 8. Paso 6: Ejecutar una acción

Algunos steps exponen **acciones** (por ejemplo, reenviar OTP). Las acciones se invocan con **POST** y opcionalmente un body con metadata requerida por la acción.

### Endpoint

| Método | Ruta | Descripción |
|--------|------|-------------|
| `POST` | `api/v1/account/affiliate/{flowId}/action/{actionName}` | Ejecuta la acción indicada en el step actual. |

Ejemplo: `POST api/v1/account/affiliate/abc123xyz/action/resend_otp`

### Cuerpo de la petición (JSON)

Opcional. Si la acción en `available_actions` define `required_data`, el body debe ser un objeto con esas claves. Si no hay datos requeridos, puede enviarse `{}` o body vacío.

Ejemplo:

```json
{}
```

o, si la acción lo requiere:

```json
{
  "campo_opcional": "valor"
}
```

### Comportamiento del servidor

1. Mismas comprobaciones de ownership y estado que en ProcessStep (no completado, no expirado).
2. Verifica que el step actual tenga una acción con nombre `actionName` (insensible a mayúsculas).
3. Valida que el body cumpla `required_data` de esa acción, si aplica.
4. Aplica cooldown por acción si está definido `cooldown_seconds` en la acción.
5. Llama al proveedor bancario (ExecuteAction).
6. Si el resultado del banco indica flujo completado → activa la cuenta y marca proceso COMPLETED; si hay siguiente step → actualiza `NextStep`.
7. Devuelve **AffiliationResult** con `status`, `next_step`, `account_id` (si completó) o `error`.

### Respuesta exitosa (200)

Misma estructura que en ProcessStep: `flow_id`, `status`, `next_step`, `error`, `account_id` cuando aplica.

### Respuesta con error (422)

- Acción no disponible o nombre incorrecto.
- Metadata de la acción inválida.
- Cooldown activo para esa acción.
- Proceso ya completado o expirado.

---

## 9. Modelos de respuesta y errores

### AffiliationResult

| Campo | Tipo | Descripción |
|-------|------|-------------|
| `flow_id` | string | Identificador del flujo de afiliación. |
| `status` | enum | `PENDING`, `CHALLENGE_REQUIRED`, `COMPLETED`, `FAILED`, `EXPIRED`. |
| `next_step` | object \| null | Siguiente paso a ejecutar (link, method, required_data, available_actions, cooldown_seconds). |
| `error` | object \| null | Detalle del error cuando `status` es FAILED o hay error de negocio. |
| `account_id` | string \| null | Identificador de la cuenta creada cuando el flujo se completa con éxito. |
| `action_result` | object \| null | Resultado adicional de una acción, si aplica. |

### FlowStatus

- **PENDING**: Inicial.
- **CHALLENGE_REQUIRED**: Hay que ejecutar steps o acciones.
- **COMPLETED**: Afiliación exitosa; la cuenta está activa.
- **FAILED**: Error (cuenta duplicada, step incorrecto, error banco, etc.).
- **EXPIRED**: El proceso superó el tiempo máximo (p. ej. 120 minutos).

### AffiliationError

| Campo | Tipo | Descripción |
|-------|------|-------------|
| `code` | string | Código de error (ver lista abajo). |
| `message` | string | Mensaje legible. |
| `can_retry` | boolean | Si el cliente puede reintentar (por ejemplo, cooldown o error temporal). |

Códigos típicos:

- `ACCOUNT_ALREADY_REGISTERED`: La cuenta ya está registrada.
- `ACTION_COOLDOWN`: Debe esperar X segundos (en el mensaje).
- `WRONG_STEP`: El step o acción no coincide con el esperado.
- `METADATA_BAD_FORMAT`: Metadata del step/acción inválida.
- `CODE_FLOW_IS_ALREDY_PROCESSED`: El flujo ya fue completado o falló.
- `FLOW_EXPIRED`: Proceso expirado.
- `MAX_ATTEMPTS_REACHED`: Máximo de intentos alcanzado.
- `BANK_ERROR`: Error devuelto por el proveedor bancario (message y can_retry según caso).
- `ACTIVATION_ERROR`: El flujo se completó pero falló la activación de la cuenta (contactar soporte).

### AffiliationStep (next_step)

| Campo | Tipo | Descripción |
|-------|------|-------------|
| `step_name` | string | Nombre del step (usado en la URL del PUT). |
| `required_data` | array | Lista de campos obligatorios para el body del PUT. |
| `message` | string | Mensaje para el usuario (p. ej. “Ingrese el OTP”). |
| `available_actions` | array | Acciones permitidas en este step (action, link, method, cooldown_seconds). |
| `link` | string | URL completa para ejecutar el step (PUT). |
| `method` | string | `"PUT"`. |
| `cooldown_seconds` | number | Segundos de espera antes de repetir este step. |

Cada acción en `available_actions` tiene su propio `link` (POST) y puede tener `required_data` y `cooldown_seconds`.

---

## 10. Flujo resumido y códigos de estado

### Orden recomendado para el consumidor

1. **GET** `api/v1/user/key` → Obtener llave pública.
2. **POST** `api/v1/user/key/symetric` → Enviar llave simétrica cifrada (una vez por usuario/sesión según diseño).
3. **GET** `api/v1/bank/affiliate/flow?bank_code=XXXX&acct_type=CNTA` → Conocer steps y acciones del banco.
4. **POST** `api/v1/account/affiliate` → Body: EncryptedDataPayload con AffiliationAcct cifrado. Respuesta: `flow_id` y `next_step`.
5. Opcional: **GET** `api/v1/account/affiliate/{flowId}` → Consultar el estado actual del flujo (en curso, completado o expirado). Útil al reabrir la app o para mostrar el paso pendiente.
6. Mientras `status === "CHALLENGE_REQUIRED"` y `next_step` no sea null:
   - **PUT** `api/v1/account/affiliate/{flowId}/{stepName}` con el body según `next_step.required_data`.
   - Si `next_step.available_actions` incluye algo como reenviar OTP y el usuario lo solicita:
     - **POST** `api/v1/account/affiliate/{flowId}/action/{actionName}` (body según la acción).
   - Repetir con el nuevo `next_step` de la respuesta hasta `status === "COMPLETED"` o `status === "FAILED"`.
7. Si `status === "COMPLETED"`, usar `account_id` para referenciar la cuenta afiliada.

### Códigos HTTP utilizados

| Código | Uso |
|--------|-----|
| **200** | OK en GET llave pública, GET flow, GET flujo en proceso (`/affiliate/{flowId}`), PUT step, POST action; también OK en POST llave simétrica. |
| **201** | Afiliación iniciada correctamente (POST affiliate) con siguiente paso pendiente. |
| **400** | Cuerpo vacío, JSON mal formado, validación de formato (payload, llave, query params). |
| **403** | No autorizado o sin permiso de afiliación. |
| **404** | Recurso no encontrado (p. ej. usuario sin llave simétrica, banco sin flujo). |
| **422** | Error de negocio: cuenta duplicada, step incorrecto, metadata inválida, cooldown, flujo ya procesado o expirado, error del banco, etc. La respuesta incluye `AffiliationResult` con `error` poblado. |
| **5xx** | Error interno del servidor. |

---

*Documentación generada para consumidores de la API de afiliación de cuentas SyPago. Ante dudas sobre permisos o esquemas de cifrado concretos, contactar al equipo de integración.*
