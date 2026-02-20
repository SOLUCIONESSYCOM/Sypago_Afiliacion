package main

type AccountInfo struct {
	BankCode string `json:"bank_code"`
	Type     string `json:"type"`
	Number   string `json:"number"`
}

type DocumentInfo struct {
	Type   string `json:"type"`
	Number string `json:"number"`
}

type AccountSyago struct {
	Account  AccountInfo       `json:"account"`
	Document DocumentInfo      `json:"document_info"`
	Alias    string            `json:"alias"`
	Metadata map[string]string `json:"metadata"`
}

type SecureKeyPayload struct {
	EphemeralPublicKey    string `json:"ephemeral_public_key"`
	EncryptedSymmetricKey string `json:"encrypted_symmetric_key"`
	Iv                    string `json:"iv"`
}

type EncryptedDataPayload struct {
	Ciphertext string `json:"ciphertext"`
	Iv         string `json:"iv"`
	Tag        string `json:"tag"`
}

// TokenRequest es el cuerpo POST al endpoint de token de SyPago.
type TokenRequest struct {
	ClientId string `json:"client_id"`
	Secret   string `json:"secret"`
}

// TokenResponse es la respuesta del endpoint de token de SyPago.
type TokenResponse struct {
	AccessToken string `json:"access_token"`
	ExpiresIn   int    `json:"expires_in"`
	TokenType   string `json:"token_type"`
}

type Bank struct {
	Code string `json:"code"`
	Name string `json:"name"`
}
