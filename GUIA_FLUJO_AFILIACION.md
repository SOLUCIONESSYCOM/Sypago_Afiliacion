# Guía detallada del flujo de afiliación de cuentas – API SyPago

Esta guía describe el flujo completo de afiliación de cuentas bancarias en la API SyPago: desde la generación e intercambio de la llave simétrica, la consulta de bancos y del flujo del banco, hasta el envío del payload cifrado y las respuestas del API.

---

## 1. Resumen del flujo

1. **Intercambio de llaves**  
   El cliente obtiene la llave pública del usuario (SyPago), genera una llave simétrica, la cifra con ECDH + AES-GCM y la envía a SyPago. SyPago la desencripta y la guarda asociada al usuario.

2. **Listado de bancos**  
   El cliente consulta `GET api/v1/banks`, filtra por `HasAccountLinkingFlow == true` para saber qué bancos permiten afiliación.

3. **Flujo del banco**  
   Con un banco elegido, el cliente consulta `GET api/v1/bank/affiliate/flow` para obtener los pasos (steps) y requisitos del flujo de ese banco.

4. **Inicio de afiliación**  
   El cliente arma el JSON de afiliación (cuenta, documento, alias, etc.), lo cifra con AES-256-GCM usando la llave simétrica del paso 1 y envía `POST api/v1/account/affiliate` con el payload cifrado.

5. **Pasos y acciones**  
   Según la respuesta, el cliente avanza con `PUT .../affiliate/{flowId}/{stepName}` o `POST .../affiliate/{flowId}/action/{actionName}` hasta completar o fallar el flujo.

---

## 2. Tecnología de encriptación

### 2.1 Esquema general

- **Intercambio de llave simétrica (una vez por usuario):**  
  **ECDH (Elliptic Curve Diffie-Hellman)** con curva **P-256 (NIST)** + **AES-256-GCM** para cifrar la llave de sesión.

- **Datos de afiliación (cada request de inicio):**  
  **AES-256-GCM** con la llave simétrica ya compartida.

Todo el contenido sensible (llave simétrica y payload de afiliación) se codifica en **Base64** en JSON.

Ejemplo del JSON que responde SyPago al request de la llave pública (`GET api/v1/user/key`):

```json
{
    "public_key": "-----BEGIN PUBLIC KEY-----\nMFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAEbJNWdRabxgbUResWL0v4v+AeEg/A\nZIP7tX616tF+nUl7JzBbQsUgO+OzSMtELRIbA3dch0QSfhR+YGfBfOkoEQ==\n-----END PUBLIC KEY-----"
}
```

### 2.2 Intercambio de llave simétrica (qué debe hacer el cliente)

El objetivo es que **solo SyPago** pueda recuperar la llave simétrica, usando su llave privada y la llave pública efímera que envía el cliente.

1. **Obtener la llave pública del usuario (SyPago)**  
   - Endpoint: `GET api/v1/user/key`  
   - Requiere: autorización (token del usuario).  
   - Respuesta: JSON con la llave pública en formato PEM (SubjectPublicKeyInfo / PKIX).

2. **Generar llave simétrica y cifrarla**  
   El cliente debe:
   - Generar una llave simétrica aleatoria de **32 bytes** (AES-256).
   - Crear un par de llaves efímero **ECDH P-256**.
   - Derivar el secreto compartido entre la llave pública de SyPago y la llave privada efímera del cliente.
   - Cifrar la llave simétrica de 32 bytes con **AES-256-GCM** usando ese secreto compartido (normalizado a 32 bytes):
     - **Nonce/IV:** 12 bytes aleatorios.
     - **Tag de autenticación:** 16 bytes (incluido en el ciphertext o por separado).
   - Codificar en Base64:
     - Llave pública efímera (formato SubjectPublicKeyInfo).
     - Ciphertext (incluyendo el tag de 16 bytes al final).
     - IV (12 bytes).

3. **Enviar la llave cifrada a SyPago**  
   - Endpoint: `POST api/v1/user/key/symetric`  
   - Body (JSON):

```json
{
  "ephemeral_public_key": "<Base64 de la llave pública efímera del cliente>",
  "encrypted_symmetric_key": "<Base64 de (ciphertext + tag 16 bytes)>",
  "iv": "<Base64 del IV de 12 bytes>"
}
```

Ejemplo real de payload enviado a SyPago en el request de guardado de la llave:

```json
{
  "ephemeral_public_key": "MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAEz5yF0JaUxdJK1EvEsfH5L3627xD/Y95GKOofvevJe93slRzqQ/FfzrjDEshncoH6hK31PpygS5fHEiCv1FK0hg==",
  "encrypted_symmetric_key": "D3qAu7MR6b3H3gfwb7K7P97Gw5GfseMBSPQASWL/Y8TnN7gXP4YxvjejJG1pAUIt",
  "iv": "DpLjLxz8cIbGl7HC"
}
```

- Validaciones que hace SyPago:
  - `ephemeral_public_key`: no vacío, Base64 válido.
  - `encrypted_symmetric_key`: no vacío, Base64 válido.
  - `iv`: no vacío, longitud 16–32 caracteres (en Base64), Base64 válido.  
  (En el código, el IV para AES-GCM es de **12 bytes**; la validación FluentValidation usa `.Length(16, 32)` sobre el string Base64.)

SyPago, con su llave privada y la `ephemeral_public_key`, deriva el mismo secreto compartido, desencripta la llave simétrica, verifica el tag GCM y guarda la llave simétrica asociada al usuario para usarla después en el flujo de afiliación.

### 2.3 Cifrado del payload de afiliación (inicio de flujo)

Para **POST api/v1/account/affiliate** el cliente debe:

1. Construir el JSON del mensaje de afiliación en texto plano (ver sección 4).
2. Cifrar ese JSON con **AES-256-GCM** usando la llave simétrica de 32 bytes ya registrada:
   - **IV/Nonce:** 12 bytes aleatorios (nuevo por cada request).
   - **Tag:** 16 bytes (AES-GCM).
3. Enviar en el body un JSON con tres campos en Base64:

```json
{
  "ciphertext": "<Base64 del ciphertext>",
  "iv": "<Base64 del IV de 12 bytes>",
  "tag": "<Base64 del tag de 16 bytes>"
}
```

- Validaciones SyPago:
  - `ciphertext`, `iv`, `tag`: no vacíos, Base64 válidos.
  - Longitud del IV (string): 16–24 caracteres.

SyPago recupera la llave simétrica del usuario, desencripta con AES-GCM (incluyendo verificación del tag) y obtiene el JSON de afiliación para procesar el flujo.

### 2.4 Resumen técnico para implementación cliente

| Uso              | Algoritmo        | Detalles                                      |
|------------------|------------------|-----------------------------------------------|
| Intercambio llave| ECDH P-256       | Secreto compartido → normalizado a 32 bytes   |
| Cifrado llave    | AES-256-GCM      | IV 12 bytes, tag 16 bytes                     |
| Cifrado payload  | AES-256-GCM      | IV 12 bytes, tag 16 bytes, llave 32 bytes     |
| Codificación     | Base64           | Para todos los campos binarios en JSON        |

Para que SyPago pueda desencriptar correctamente:

- Usar **exactamente** la misma curva (P-256) y el mismo formato de llave pública (SubjectPublicKeyInfo) que devuelve `GET api/v1/user/key`.
- En el descifrado de la llave simétrica, SyPago espera `encrypted_symmetric_key` = ciphertext + tag (últimos 16 bytes = tag).
- Para el payload de afiliación, enviar `ciphertext`, `iv` y `tag` por separado en Base64.

---

## 3. Endpoints de bancos y filtro por afiliación

### 3.1 Listado de bancos: `GET api/v1/banks`

- **URL:** `GET /api/v1/banks`
- **Autenticación:** no requerida (solo rate limit por IP).
- **Respuesta:** lista de objetos con la estructura del banco (IBP).

Ejemplo de ítem de respuesta (campos relevantes):

```json
{
  "Code": "0172",
  "Name": "Banco Example",
  "Active": true,
  "SypagoClient": true,
  "HasAccountLinkingFlow": true,
  ...
}
```

**Filtro para afiliación:** el cliente debe usar solo bancos donde **`HasAccountLinkingFlow` sea `true`**. Solo esos bancos tienen flujo de vinculación de cuentas en la API.

### 3.2 Búsqueda del flujo de afiliación del banco (antes de iniciar el flujo)

**Antes de iniciar el flujo de afiliación** (`POST api/v1/account/affiliate`), el cliente debe consultar el flujo del banco elegido. Así conoce los pasos (steps), los datos requeridos en cada paso y las acciones disponibles (por ejemplo reenviar OTP), y puede construir correctamente la UI y las llamadas posteriores.

#### Request: `GET api/v1/bank/affiliate/flow`

| Aspecto | Detalle |
|--------|---------|
| **Método** | `GET` |
| **URL** | `/api/v1/bank/affiliate/flow` |
| **Autenticación** | Requerida. Header `Authorization: Bearer <token>` del usuario. |
| **Rate limit** | Sí (por IP). |

**Query params (obligatorios):**

| Parámetro | Tipo | Requerido | Descripción |
|-----------|------|-----------|-------------|
| `bank_code` | string | Sí | Código del banco de 4 dígitos (ej. `0172`). Debe coincidir con un banco de la lista `GET api/v1/banks` que tenga `hasAccountLinkingFlow: true`. |
| `acct_type` | string | Sí | Tipo de cuenta. Debe ser exactamente `CNTA` (cuenta bancaria). Cualquier otro valor devuelve 400. |

**Ejemplo de request:**

```http
GET /api/v1/bank/affiliate/flow?bank_code=0172&acct_type=CNTA
Authorization: Bearer <token>
```

**Validaciones que hace SyPago:**

- Si `bank_code` falta o está vacío → **400** con mensaje indicando que `bank_code` es requerido (ej. *"bank_code es requerido en query param EJEM:(bank_code=0172)."*).
- Si `bank_code` no son 4 dígitos → **400** (*"bank_code debe ser un código de 4 dígitos"*).
- Si `acct_type` falta o está vacío → **400** (*"acct_type es requerido en query param EJEM:(acct_type=CNTA)"*).
- Si `acct_type` no es `CNTA` → **400** (*"acct_type debe ser igual a CNTA"*).
- Si no hay flujo configurado para ese `bank_code` y tipo de cuenta → respuesta de error según implementación (ej. 404).

**Respuesta exitosa:** **200 OK** con un JSON que describe el flujo (ver mensaje de respuesta más abajo).

#### Mensaje de respuesta (detalle de cada campo)

El body es un objeto **BankAffiliationFlow** con la siguiente estructura:

| Campo | Tipo | Descripción |
|-------|------|-------------|
| `bank_code` | string | Código del banco (ej. `"0172"`). Coincide con el solicitado en el request. |
| `flow_type` | string (enum) | `"SINGLE_STEP"` o `"MULTI_STEP"`. Indica si la afiliación se completa en un solo paso o en varios (por ejemplo validar cuenta → generar OTP → verificar OTP). |
| `account_type` | string (enum) | Tipo de cuenta; en la práctica `"CNTA"`. |
| `initial_requirements` | object | Requisitos que debe cumplir el payload al **iniciar** el flujo (`POST api/v1/account/affiliate`). |
| `steps` | array | Lista ordenada de pasos del flujo. El cliente debe ejecutarlos en ese orden según las respuestas del API. |

**Objeto `initial_requirements`:**

| Campo | Tipo | Descripción |
|-------|------|-------------|
| `standart_required_fields` | string[] | Nombres de secciones obligatorias en el JSON de inicio de afiliación. Típicamente `["account", "document_info"]`: es decir, el cliente debe enviar siempre `account` y `document_info` al iniciar. |
| `metadata_fields` | array | Lista de campos de metadata opcionales (cada uno con `name`, `type`, `required`, `description` si aplica). |

**Cada ítem del array `steps`** es un objeto con:

| Campo | Tipo | Descripción |
|-------|------|-------------|
| `step_name` | string | Identificador del paso. Valores estándar: `validate_account`, `generate_otp`, `verify_otp`. El cliente usará este valor en `PUT .../affiliate/{flowId}/{stepName}`. |
| `required_data` | array | Lista de campos que el cliente debe enviar en el body al ejecutar este paso. Cada elemento tiene `name`, `type`, y opcionalmente `required`, `description`. Si está vacío, el body puede ser `{}`. |
| `message` | string | Mensaje descriptivo para el usuario (ej. "Ingrese el OTP", "Se ha enviado un OTP"). |
| `available_actions` | array | Acciones opcionales en este paso (ej. reenviar OTP). Si está vacío, no hay acciones adicionales. |
| `link` | string | (Puede venir rellenado en respuestas de afiliación; en el flujo del banco puede no estar o ser relativo.) URL o path para llamar a este paso. |
| `method` | string | Método HTTP para el paso; típicamente `"PUT"`. |
| `cooldown_seconds` | number | Segundos de espera antes de poder repetir el paso o una acción (evitar abuso). |

**Cada ítem de `available_actions`** tiene:

| Campo | Tipo | Descripción |
|-------|------|-------------|
| `action` | string | Nombre de la acción (ej. `resend_otp`). Se usa en `POST .../affiliate/{flowId}/action/{actionName}`. |
| `required_data` | array | Campos obligatorios en el body al ejecutar esta acción (misma estructura que `required_data` del step). |
| `link` | string | URL o path de la acción. |
| `method` | string | Método HTTP; para acciones suele ser `"POST"`. |
| `cooldown_seconds` | number | Segundos de espera antes de poder ejecutar de nuevo esta acción. |
| `description` | string | (Opcional.) Descripción de la acción. |

#### Ejemplo completo de respuesta

```json
{
  "bank_code": "0172",
  "flow_type": "MULTI_STEP",
  "account_type": "CNTA",
  "initial_requirements": {
    "standart_required_fields": ["account", "document_info"],
    "metadata_fields": []
  },
  "steps": [
    {
      "step_name": "validate_account",
      "required_data": [],
      "message": "Cuenta validada.",
      "available_actions": []
    },
    {
      "step_name": "generate_otp",
      "required_data": [],
      "message": "Se ha enviado un OTP.",
      "available_actions": []
    },
    {
      "step_name": "verify_otp",
      "required_data": [
        { "name": "otp", "type": "string" }
      ],
      "message": "Ingrese el OTP.",
      "available_actions": [
        {
          "action": "resend_otp",
          "required_data": [],
          "link": "...",
          "method": "POST",
          "cooldown_seconds": 60
        }
      ]
    }
  ]
}
```

#### Pasos y acciones estándar (referencia)

- **Steps:** `validate_account` (validación de cuenta), `generate_otp` (generación de OTP), `verify_otp` (verificación de OTP). El cliente debe llamar a cada paso en el orden indicado en `steps` según las respuestas del API.
- **Acción:** `resend_otp` (reenviar OTP), disponible típicamente en el paso `verify_otp`.

Con esta respuesta, el cliente sabe qué datos pedir al usuario y qué endpoints llamar **después** de iniciar el flujo con `POST api/v1/account/affiliate`.

---

## 4. Inicio del flujo de afiliación

Una vez obtenido el listado de bancos (sección 3.1), filtrado por `hasAccountLinkingFlow`, y consultado el flujo del banco elegido (sección 3.2), el cliente puede **iniciar** el flujo de afiliación enviando el payload cifrado descrito a continuación.

### 4.1 Endpoint: `POST api/v1/account/affiliate`

- **URL:** `POST /api/v1/account/affiliate`
- **Autenticación:** requerida; permiso `ApiKeyAffiliationAction`.
- **Body:** JSON con el payload **cifrado** (ver sección 2.3):

```json
{
  "ciphertext": "<Base64>",
  "iv": "<Base64>",
  "tag": "<Base64>"
}
```

El texto plano antes de cifrar debe ser un JSON con la siguiente estructura.

### 4.2 JSON en texto plano (contenido a cifrar)

Estructura que el cliente debe armar y luego cifrar:

```json
{
  "document_info": {
    "type": "V",
    "number": "12345678"
  },
  "account": {
    "bank_code": "0172",
    "type": "CNTA",
    "number": "01720010174520100126130"
  },
  "alias": "Mi cuenta principal",
  "metadata": {}
}
```

Reglas:

- **document_info** (requerido):
  - `type`: tipo de documento (`V`, `E`, `P`, etc., según `UserSchemaDocumentLetter`).
  - `number`: numérico 7–12 dígitos (o alfanumérico 6–30 si tipo `P`).
- **account** (requerido):
  - `bank_code`: 4 dígitos, debe ser un banco válido de la lista (ej. `0172`).
  - `type`: `CNTA` (cuenta) o `CELE` (celular).
  - `number`: para `CNTA`, 20 dígitos, debe comenzar con `bank_code` y cumplir dígito de control; para `CELE`, número de teléfono válido.
- **alias** (opcional): si se envía, entre 2 y 220 caracteres.
- **metadata** (opcional): objeto clave-valor para datos adicionales del flujo.

Los campos `flow_id`, `account_id` y `trace_id` son asignados por SyPago; no deben enviarse en este JSON.

### 4.3 Respuesta de `POST api/v1/account/affiliate`

- **201 Created** cuando el flujo se inicia correctamente (y no hay error de negocio).
- **422 Unprocessable Entity** cuando hay error de negocio (cuenta ya registrada, validación fallida, etc.).

Cuerpo típico (AffiliationResult):

```json
{
  "flow_id": "abc123xyz",
  "status": "CHALLENGE_REQUIRED",
  "next_step": {
    "step_name": "generate_otp",
    "required_data": [],
    "message": "Se enviará un OTP.",
    "available_actions": [],
    "link": "https://api.sypago.com/api/v1/account/affiliate/abc123xyz/generate_otp",
    "method": "PUT",
    "cooldown_seconds": 0
  },
  "error": null,
  "account_id": "",
  "action_result": null
}
```

Valores posibles de `status`:

- `PENDING`
- `CHALLENGE_REQUIRED` – hay que ejecutar el paso indicado en `next_step`.
- `COMPLETED` – afiliación completada (flujo de un solo paso o último paso exitoso).
- `FAILED` – error (revisar `error`).
- `EXPIRED` – tiempo del flujo agotado.

Si hay error:

```json
{
  "flow_id": "abc123xyz",
  "status": "FAILED",
  "next_step": null,
  "error": {
    "code": "ACCOUNT_ALREADY_REGISTERED",
    "message": "La cuenta ya está registrada y verificada para otro usuario.",
    "can_retry": false
  },
  "account_id": "",
  "action_result": null
}
```

---

## 5. Consultar estado del flujo

### 5.1 Endpoint: `GET api/v1/account/affiliate/{flowId}`

- **URL:** `GET /api/v1/account/affiliate/{flowId}`
- **Autenticación:** requerida; permiso `ApiKeyAffiliationAction`.
- **Respuesta:** mismo esquema `AffiliationResult` (flow_id, status, next_step, error, account_id).

Sirve para consultar el estado actual sin ejecutar un paso (útil para reintentos o UIs que refrescan estado).

---

## 6. Procesar un paso (step)

### 6.1 Endpoint: `PUT api/v1/account/affiliate/{flowId}/{stepName}`

- **URL:** `PUT /api/v1/account/affiliate/{flowId}/{stepName}`
- **Ejemplo:** `PUT /api/v1/account/affiliate/abc123xyz/verify_otp`
- **Autenticación:** requerida; permiso `ApiKeyAffiliationAction`.
- **Body:** JSON con los datos requeridos por el paso (según `next_step.required_data` del flujo del banco). No se cifra.

Ejemplo para el paso `verify_otp` (requiere `otp`):

```json
{
  "otp": "123456"
}
```

- **200 OK:** paso procesado correctamente; el cuerpo es un `AffiliationResult` actualizado (nuevo `next_step` o `status: COMPLETED`).
- **422:** error de negocio (step incorrecto, metadata inválida, cooldown, etc.).

Si el flujo queda completado, la respuesta incluirá `account_id` y `status: "COMPLETED"`.

---

## 7. Ejecutar una acción (action)

### 7.1 Endpoint: `POST api/v1/account/affiliate/{flowId}/action/{actionName}`

- **URL:** `POST /api/v1/account/affiliate/{flowId}/action/{actionName}`
- **Ejemplo:** `POST /api/v1/account/affiliate/abc123xyz/action/resend_otp`
- **Autenticación:** requerida; permiso `ApiKeyAffiliationAction`.
- **Body:** JSON opcional con los datos requeridos por la acción (según `next_step.available_actions[].required_data`). Puede ser `{}` si no hay datos.

Ejemplo:

```json
{}
```

- **200 OK:** acción ejecutada; cuerpo = `AffiliationResult` (por ejemplo, mismo paso con OTP reenviado).
- **422:** acción no disponible, step incorrecto, cooldown, etc.

---

## 8. Códigos de error típicos (AffiliationError)

| code                       | Significado                                      | can_retry |
|----------------------------|--------------------------------------------------|-----------|
| ACCOUNT_ALREADY_REGISTERED  | La cuenta ya está registrada para otro usuario.  | false     |
| ACTION_COOLDOWN             | Esperar X segundos antes de reintentar.          | true      |
| WRONG_STEP                  | El step o acción no coincide con el esperado.    | false     |
| METADATA_BAD_FORMAT         | Metadata del step/acción inválida.               | true      |
| FLOW_EXPIRED                | El proceso de afiliación expiró.                 | false     |
| CODE_FLOW_IS_ALREDY_PROCESSED | El flujo ya fue completado o finalizado.      | false     |
| MAX_ATTEMPTS_REACHED        | Máximo de intentos alcanzado.                     | false     |

---

## 9. Flujo completo resumido (orden recomendado)

1. **Llaves (una vez por usuario)**  
   - `GET api/v1/user/key` → obtener llave pública del usuario.  
   - Generar llave simétrica y cifrarla (ECDH P-256 + AES-256-GCM) como en la sección 2.2.  
   - `POST api/v1/user/key/symetric` con el JSON de llave cifrada.

2. **Bancos y flujo**  
   - `GET api/v1/banks` → filtrar por `hasAccountLinkingFlow === true`.  
   - `GET api/v1/bank/affiliate/flow?bank_code=0172&acct_type=CNTA` → obtener pasos y acciones.

3. **Iniciar afiliación**  
   - Armar JSON de afiliación (document_info, account, alias, metadata).  
   - Cifrarlo con AES-256-GCM (IV 12 bytes, tag 16 bytes) usando la llave simétrica.  
   - `POST api/v1/account/affiliate` con `{ "ciphertext", "iv", "tag" }` en Base64.

4. **Avanzar el flujo**  
   - Según `next_step`:  
     - Llamar `PUT .../affiliate/{flowId}/{stepName}` con el body indicado en `required_data`.  
     - O `POST .../affiliate/{flowId}/action/{actionName}` si se trata de una acción (ej. resend_otp).  
   - Repetir hasta `status: COMPLETED` o `status: FAILED`/`EXPIRED`.

5. **Opcional**  
   - `GET api/v1/account/affiliate/{flowId}` para consultar estado sin ejecutar un paso.

Con esto, el cliente puede implementar el flujo de afiliación de cuentas de punta a punta: intercambio de llave, listado y filtrado de bancos, consulta del flujo del banco, envío cifrado del inicio de afiliación y procesamiento de pasos y acciones, con la tecnología de encriptación indicada para que SyPago pueda desencriptar correctamente los mensajes.

---

## 10. Códigos de cifrado y descifrado

Con el código de esta sección puedes realizar los dos pasos que requieren cifrado en el flujo de afiliación:

1. **Guardar la llave simétrica en SyPago**  
   Obtener la llave pública del usuario (`GET api/v1/user/key`), generar una llave simétrica de 32 bytes, cifrarla con la llave pública usando **ECDH P-256 + AES-256-GCM** y enviar el resultado en `POST api/v1/user/key/symetric` (cuerpo: **SecureKeyPayload**: `ephemeral_public_key`, `encrypted_symmetric_key`, `iv` en Base64).

2. **Iniciar el flujo de afiliación**  
   Construir el JSON de afiliación (document_info, account, alias, metadata), cifrarlo con la **llave simétrica** usando **AES-256-GCM** (IV 12 bytes, tag 16 bytes) y enviar en `POST api/v1/account/affiliate` (cuerpo: **EncryptedDataPayload**: `ciphertext`, `iv`, `tag` en Base64).

**Flujo de uso recomendado:**

1. `GET api/v1/user/key` → obtener `public_key` (PEM o Base64 SPKI).
2. Generar llave simétrica y cifrarla con esa llave pública → obtener **SecureKeyPayload** y la llave en claro en Base64 (para usarla en el paso 4).
3. `POST api/v1/user/key/symetric` con el SecureKeyPayload.
4. Armar el JSON de afiliación y cifrarlo con la llave simétrica → obtener **EncryptedDataPayload**.
5. `POST api/v1/account/affiliate` con el EncryptedDataPayload.

A continuación se muestran ejemplos en **Go**, **C#**, **Python** y **JavaScript (Node.js)** con todo lo necesario: **generar y cifrar la llave simétrica con la pública** (registro en SyPago) y **cifrar/descifrar con la simétrica** (inicio de afiliación y pruebas).

### 10.1 Go

Código de referencia: `back_end/golang/crypto_service.go`.

```go
package main

import (
	"crypto/aes"
	"crypto/cipher"
	"crypto/ecdh"
	"crypto/ecdsa"
	"crypto/rand"
	"crypto/x509"
	"encoding/base64"
	"encoding/pem"
	"fmt"
	"io"
)

// SecureKeyPayload es el cuerpo de POST api/v1/user/key/symetric
type SecureKeyPayload struct {
	EphemeralPublicKey    string `json:"ephemeral_public_key"`
	EncryptedSymmetricKey string `json:"encrypted_symmetric_key"`
	Iv                    string `json:"iv"`
}

// EncryptedDataPayload es el cuerpo de POST api/v1/account/affiliate
type EncryptedDataPayload struct {
	Ciphertext string `json:"ciphertext"`
	Iv         string `json:"iv"`
	Tag        string `json:"tag"`
}

func GenerateSymmetricKey() ([]byte, error) {
	key := make([]byte, 32)
	if _, err := io.ReadFull(rand.Reader, key); err != nil {
		return nil, err
	}
	return key, nil
}

func GenerateAndEncryptSymmetricKey(serverPubKeyPEM string) (*SecureKeyPayload, string, error) {
	block, _ := pem.Decode([]byte(serverPubKeyPEM))
	if block == nil {
		return nil, "", fmt.Errorf("no se pudo decodificar el bloque PEM")
	}
	genericPubKey, err := x509.ParsePKIXPublicKey(block.Bytes)
	if err != nil {
		return nil, "", fmt.Errorf("error al parsear llave pública: %v", err)
	}
	ecdsaPubKey, ok := genericPubKey.(*ecdsa.PublicKey)
	if !ok {
		return nil, "", fmt.Errorf("la llave pública no es de tipo ECDSA")
	}
	serverECDHKey, err := ecdsaPubKey.ECDH()
	if err != nil {
		return nil, "", fmt.Errorf("error al convertir a ECDH: %v", err)
	}
	symmetricKey, err := GenerateSymmetricKey()
	if err != nil {
		return nil, "", err
	}
	privEphemeral, err := ecdh.P256().GenerateKey(rand.Reader)
	if err != nil {
		return nil, "", err
	}
	sharedSecret, err := privEphemeral.ECDH(serverECDHKey)
	if err != nil {
		return nil, "", err
	}
	blockCipher, err := aes.NewCipher(sharedSecret)
	if err != nil {
		return nil, "", err
	}
	gcm, _ := cipher.NewGCM(blockCipher)
	iv := make([]byte, gcm.NonceSize())
	if _, err := io.ReadFull(rand.Reader, iv); err != nil {
		return nil, "", err
	}
	encryptedSymmetricKey := gcm.Seal(nil, iv, symmetricKey, nil)
	ephemeralPubKeyBytes, _ := x509.MarshalPKIXPublicKey(privEphemeral.PublicKey())
	return &SecureKeyPayload{
		EphemeralPublicKey:    base64.StdEncoding.EncodeToString(ephemeralPubKeyBytes),
		EncryptedSymmetricKey: base64.StdEncoding.EncodeToString(encryptedSymmetricKey),
		Iv:                    base64.StdEncoding.EncodeToString(iv),
	}, base64.StdEncoding.EncodeToString(symmetricKey), nil
}

func Encrypt(plainText string, keyB64 string) (*EncryptedDataPayload, error) {
	key, _ := base64.StdEncoding.DecodeString(keyB64)
	block, _ := aes.NewCipher(key)
	gcm, _ := cipher.NewGCM(block)
	iv := make([]byte, gcm.NonceSize())
	io.ReadFull(rand.Reader, iv)
	fullCiphertext := gcm.Seal(nil, iv, []byte(plainText), nil)
	tagSize := gcm.Overhead()
	ciphertext := fullCiphertext[:len(fullCiphertext)-tagSize]
	tag := fullCiphertext[len(fullCiphertext)-tagSize:]
	return &EncryptedDataPayload{
		Ciphertext: base64.StdEncoding.EncodeToString(ciphertext),
		Iv:         base64.StdEncoding.EncodeToString(iv),
		Tag:        base64.StdEncoding.EncodeToString(tag),
	}, nil
}

func Decrypt(payload EncryptedDataPayload, keyB64 string) (string, error) {
	key, _ := base64.StdEncoding.DecodeString(keyB64)
	iv, _ := base64.StdEncoding.DecodeString(payload.Iv)
	ciphertext, _ := base64.StdEncoding.DecodeString(payload.Ciphertext)
	tag, _ := base64.StdEncoding.DecodeString(payload.Tag)
	block, _ := aes.NewCipher(key)
	gcm, _ := cipher.NewGCM(block)
	combined := append(ciphertext, tag...)
	plainBytes, err := gcm.Open(nil, iv, combined, nil)
	if err != nil {
		return "", err
	}
	return string(plainBytes), nil
}
```

**Uso en el flujo (Go):** Obtener `publicKeyPEM` de `GET api/v1/user/key` (si la API devuelve Base64 de SPKI, envolver en PEM o decodificar con `x509.ParsePKIXPublicKey`). Luego `payload, keyB64, err := GenerateAndEncryptSymmetricKey(publicKeyPEM)` → enviar `payload` en `POST api/v1/user/key/symetric`. Para iniciar afiliación: `affiliationJSON := ...` → `enc, _ := Encrypt(affiliationJSON, keyB64)` → enviar `enc` en `POST api/v1/account/affiliate`.

### 10.2 C#

Código de referencia: `back_end/cs/SypagoAfiliacionCuentasAPI/CryptoService.cs`.

```csharp
using System.Security.Cryptography;
using System.Text;

public class CryptoService
{
    public (byte[] keyBytes, string keyB64) GenerateSymmetricKey()
    {
        byte[] key = new byte[32];
        RandomNumberGenerator.Fill(key);
        return (key, Convert.ToBase64String(key));
    }

    public (SecureKeyPayload payload, string rawKeyB64) GenerateAndEncryptSymmetricKey(string serverPubKeyPem)
    {
        var (symmetricKey, keyB64) = GenerateSymmetricKey();
        using ECDiffieHellman serverPubKey = ECDiffieHellman.Create();
        serverPubKey.ImportFromPem(serverPubKeyPem);
        using ECDiffieHellman alice = ECDiffieHellman.Create(ECCurve.NamedCurves.nistP256);
        byte[] sharedSecret = alice.DeriveRawSecretAgreement(serverPubKey.PublicKey);
        byte[] iv = new byte[12];
        RandomNumberGenerator.Fill(iv);
        byte[] ciphertext = new byte[symmetricKey.Length];
        byte[] tag = new byte[16];
        using (var aes = new AesGcm(sharedSecret.AsSpan(0, 32), tagSizeInBytes: 16))
        {
            aes.Encrypt(iv, symmetricKey, ciphertext, tag);
        }
        byte[] combinedContent = new byte[ciphertext.Length + tag.Length];
        ciphertext.CopyTo(combinedContent.AsSpan(0, ciphertext.Length));
        tag.CopyTo(combinedContent.AsSpan(ciphertext.Length, tag.Length));
        var payload = new SecureKeyPayload
        {
            EphemeralPublicKey = Convert.ToBase64String(alice.ExportSubjectPublicKeyInfo()),
            EncryptedSymmetricKey = Convert.ToBase64String(combinedContent),
            Iv = Convert.ToBase64String(iv)
        };
        return (payload, keyB64);
    }

    public EncryptedDataPayload EncryptWithSymmetric(string plainText, string keyB64)
    {
        byte[] key = Convert.FromBase64String(keyB64);
        byte[] plainBytes = Encoding.UTF8.GetBytes(plainText);
        byte[] iv = new byte[12];
        RandomNumberGenerator.Fill(iv);
        byte[] ciphertext = new byte[plainBytes.Length];
        byte[] tag = new byte[16];
        using (var aes = new AesGcm(key, tagSizeInBytes: 16))
        {
            aes.Encrypt(iv, plainBytes, ciphertext, tag);
        }
        return new EncryptedDataPayload
        {
            Ciphertext = Convert.ToBase64String(ciphertext),
            Iv = Convert.ToBase64String(iv),
            Tag = Convert.ToBase64String(tag)
        };
    }

    public string DecryptWithSymmetric(EncryptedDataPayload payload, string keyB64)
    {
        byte[] key = Convert.FromBase64String(keyB64);
        byte[] iv = Convert.FromBase64String(payload.Iv);
        byte[] tag = Convert.FromBase64String(payload.Tag);
        byte[] ciphertext = Convert.FromBase64String(payload.Ciphertext);
        byte[] decryptedBytes = new byte[ciphertext.Length];
        using (var aes = new AesGcm(key, tagSizeInBytes: 16))
        {
            aes.Decrypt(iv, ciphertext, tag, decryptedBytes);
        }
        return Encoding.UTF8.GetString(decryptedBytes);
    }
}

// Modelos para el cuerpo de las peticiones
public class EncryptedDataPayload
{
    public string Ciphertext { get; set; } = string.Empty;
    public string Iv { get; set; } = string.Empty;
    public string Tag { get; set; } = string.Empty;
}

public class SecureKeyPayload
{
    public string EphemeralPublicKey { get; set; } = string.Empty;
    public string EncryptedSymmetricKey { get; set; } = string.Empty;
    public string Iv { get; set; } = string.Empty;
}
```

**Uso en el flujo (C#):** Obtener la llave pública (PEM) de `GET api/v1/user/key`. Luego `var (payload, rawKeyB64) = cryptoService.GenerateAndEncryptSymmetricKey(serverPubKeyPem)` → enviar `payload` en `POST api/v1/user/key/symetric`. Para iniciar afiliación: `var plainJson = JsonSerializer.Serialize(affiliationData)` → `var encrypted = cryptoService.EncryptWithSymmetric(plainJson, rawKeyB64)` → enviar `encrypted` en `POST api/v1/account/affiliate`.

### 10.3 Python

Requiere la librería `cryptography`. Uso: `pip install cryptography`.

La API puede devolver la llave pública en PEM (`-----BEGIN PUBLIC KEY-----...`) o como cadena Base64 del SPKI DER; el código siguiente acepta ambos formatos.

```python
import base64
import os
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.hazmat.backends import default_backend

# --- SecureKeyPayload: cuerpo de POST api/v1/user/key/symetric ---
# --- EncryptedDataPayload: cuerpo de POST api/v1/account/affiliate ---

def generate_symmetric_key():
    """Genera llave simétrica de 32 bytes. Retorna (bytes, base64)."""
    key = os.urandom(32)
    return key, base64.b64encode(key).decode("ascii")

def _load_server_public_key(server_key: str):
    """Carga llave pública del servidor: PEM o Base64 de SPKI DER."""
    if "BEGIN" in server_key or "-----" in server_key:
        return serialization.load_pem_public_key(server_key.encode(), backend=default_backend())
    raw = base64.b64decode(server_key)
    return serialization.load_der_public_key(raw, backend=default_backend())

def generate_and_encrypt_symmetric_key(server_public_key_pem_or_b64: str) -> tuple[dict, str]:
    """
    Genera llave simétrica, la cifra con la llave pública del servidor (ECDH P-256 + AES-GCM)
    y retorna (SecureKeyPayload para POST api/v1/user/key/symetric, raw_key_b64).
    """
    server_pub = _load_server_public_key(server_public_key_pem_or_b64)
    sym_key, key_b64 = generate_symmetric_key()

    ephemeral_private = ec.generate_private_key(ec.SECP256R1(), default_backend())
    shared_secret = ephemeral_private.exchange(ec.ECDH(), server_pub)
    aes_key = shared_secret[:32]

    iv = os.urandom(12)
    aesgcm = AESGCM(aes_key)
    encrypted_sym = aesgcm.encrypt(iv, sym_key, None)
    ciphertext_plus_tag = encrypted_sym
    ephemeral_pub_bytes = ephemeral_private.public_key().public_bytes(
        encoding=serialization.Encoding.DER,
        format=serialization.PublicFormat.SubjectPublicKeyInfo,
    )

    payload = {
        "ephemeral_public_key": base64.b64encode(ephemeral_pub_bytes).decode("ascii"),
        "encrypted_symmetric_key": base64.b64encode(ciphertext_plus_tag).decode("ascii"),
        "iv": base64.b64encode(iv).decode("ascii"),
    }
    return payload, key_b64

def encrypt(plain_text: str, key_b64: str) -> dict:
    """Cifra con la llave simétrica. Retorna EncryptedDataPayload para POST api/v1/account/affiliate."""
    key = base64.b64decode(key_b64)
    plain_bytes = plain_text.encode("utf-8")
    iv = os.urandom(12)
    aesgcm = AESGCM(key)
    ciphertext_with_tag = aesgcm.encrypt(iv, plain_bytes, None)
    tag_len = 16
    ciphertext = ciphertext_with_tag[:-tag_len]
    tag = ciphertext_with_tag[-tag_len:]
    return {
        "ciphertext": base64.b64encode(ciphertext).decode("ascii"),
        "iv": base64.b64encode(iv).decode("ascii"),
        "tag": base64.b64encode(tag).decode("ascii"),
    }

def decrypt(payload: dict, key_b64: str) -> str:
    """Descifra un EncryptedDataPayload con la llave simétrica en Base64."""
    key = base64.b64decode(key_b64)
    iv = base64.b64decode(payload["iv"])
    ciphertext = base64.b64decode(payload["ciphertext"])
    tag = base64.b64decode(payload["tag"])
    aesgcm = AESGCM(key)
    plain_bytes = aesgcm.decrypt(iv, ciphertext + tag, None)
    return plain_bytes.decode("utf-8")
```

**Uso en el flujo (Python):** Obtener `public_key` de `GET api/v1/user/key`. Luego `payload, key_b64 = generate_and_encrypt_symmetric_key(public_key)` → enviar `payload` en `POST api/v1/user/key/symetric`. Para iniciar afiliación: `affiliation_json = json.dumps({"document_info": {...}, "account": {...}, ...})` → `encrypted = encrypt(affiliation_json, key_b64)` → enviar `encrypted` en `POST api/v1/account/affiliate`.

### 10.4 JavaScript (Node.js)

Usa el módulo nativo `crypto`. La API puede devolver la llave pública en PEM o como Base64 del SPKI; el código acepta ambos.

```javascript
const crypto = require('crypto');

/**
 * Genera llave simétrica de 32 bytes. Retorna { keyBytes, keyB64 }.
 */
function generateSymmetricKey() {
  const key = crypto.randomBytes(32);
  return { keyBytes: key, keyB64: key.toString('base64') };
}

/**
 * Carga la llave pública del servidor: PEM o Base64 de SPKI DER.
 */
function loadServerPublicKey(serverKeyPemOrBase64) {
  const isPem = typeof serverKeyPemOrBase64 === 'string' &&
    (serverKeyPemOrBase64.includes('BEGIN') || serverKeyPemOrBase64.includes('-----'));
  if (isPem) {
    return crypto.createPublicKey({ key: serverKeyPemOrBase64, format: 'pem' });
  }
  const der = Buffer.from(serverKeyPemOrBase64, 'base64');
  return crypto.createPublicKey({ key: der, format: 'der', type: 'spki' });
}

/**
 * Genera llave simétrica, la cifra con la llave pública del servidor (ECDH P-256 + AES-GCM)
 * y retorna { payload, rawKeyB64 }. payload es el cuerpo de POST api/v1/user/key/symetric.
 */
function generateAndEncryptSymmetricKey(serverPublicKeyPemOrBase64) {
  const serverPub = loadServerPublicKey(serverPublicKeyPemOrBase64);
  const { keyBytes: symKey, keyB64 } = generateSymmetricKey();

  const { publicKey: ephemeralPub, privateKey: ephemeralPriv } = crypto.generateKeyPairSync('ec', {
    namedCurve: 'P-256',
  });
  const sharedSecret = crypto.diffieHellman({ privateKey: ephemeralPriv, publicKey: serverPub });
  const aesKey = sharedSecret.slice(0, 32);

  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', aesKey, iv, { authTagLength: 16 });
  const enc = Buffer.concat([cipher.update(symKey), cipher.final()]);
  const tag = cipher.getAuthTag();
  const encryptedSymmetricKey = Buffer.concat([enc, tag]);

  const ephemeralPublicKeyB64 = ephemeralPub.export({ type: 'spki', format: 'der' }).toString('base64');

  const payload = {
    ephemeral_public_key: ephemeralPublicKeyB64,
    encrypted_symmetric_key: encryptedSymmetricKey.toString('base64'),
    iv: iv.toString('base64'),
  };
  return { payload, rawKeyB64: keyB64 };
}

/**
 * Cifra plainText con la llave simétrica. Retorna EncryptedDataPayload para POST api/v1/account/affiliate.
 */
function encrypt(plainText, keyB64) {
  const key = Buffer.from(keyB64, 'base64');
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv, { authTagLength: 16 });
  const enc = Buffer.concat([cipher.update(plainText, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return {
    ciphertext: enc.toString('base64'),
    iv: iv.toString('base64'),
    tag: tag.toString('base64'),
  };
}

/**
 * Descifra un EncryptedDataPayload con la llave en Base64.
 */
function decrypt(payload, keyB64) {
  const key = Buffer.from(keyB64, 'base64');
  const iv = Buffer.from(payload.iv, 'base64');
  const ciphertext = Buffer.from(payload.ciphertext, 'base64');
  const tag = Buffer.from(payload.tag, 'base64');
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv, { authTagLength: 16 });
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
}
```

**Nota:** `crypto.diffieHellman` requiere Node.js 15.12.0 o superior. En versiones anteriores se puede usar `crypto.createECDH('prime256v1')`, generar llaves con `generateKeys()`, y `computeSecret(otraLlavePublica)`; en ese caso la llave pública del servidor (SPKI/PEM) debe convertirse al formato raw (65 bytes sin comprimir) que espera `computeSecret`.

**Uso en el flujo (Node.js):** Obtener `public_key` de `GET api/v1/user/key`. Luego `const { payload, rawKeyB64 } = generateAndEncryptSymmetricKey(public_key)` → enviar `payload` en `POST api/v1/user/key/symetric`. Para iniciar afiliación: `const affiliationJson = JSON.stringify({ document_info: {...}, account: {...}, ... })` → `const encrypted = encrypt(affiliationJson, rawKeyB64)` → enviar `encrypted` en `POST api/v1/account/affiliate`.
