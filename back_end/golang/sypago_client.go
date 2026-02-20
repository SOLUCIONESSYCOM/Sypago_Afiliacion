package main

import (
	"bytes"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strings"
	"time"
)

const (
	userKeyPath           = "api/v1/user/key"
	userKeySymmetricPath  = "api/v1/user/key/symetric"
	banksPath             = "api/v1/banks"
	bankAffiliateFlowPath = "api/v1/bank/affiliate/flow"
	accountAffiliatePath  = "api/v1/account/affiliate"
)

var httpClient = &http.Client{Timeout: 30 * time.Second}

// GetToken obtiene el Bearer token de SyPago. Si IsConstantKey, devuelve el secret como token.
func GetToken(cfg Config) (string, error) {
	if strings.TrimSpace(cfg.BaseUrl) == "" {
		return "", fmt.Errorf("base URL de SyPago no configurada (appsettings o -base-url)")
	}
	if strings.TrimSpace(cfg.ClientId) == "" || strings.TrimSpace(cfg.ClientSecret) == "" {
		return "", fmt.Errorf("credenciales no configuradas (client_id y secret en appsettings o -client-id / -secret)")
	}
	if cfg.IsConstantKey {
		return cfg.ClientSecret, nil
	}
	tokenURL := cfg.BaseUrl + "/" + cfg.TokenPathEffective()
	body := TokenRequest{ClientId: cfg.ClientId, Secret: cfg.ClientSecret}
	jb, _ := json.Marshal(body)
	req, err := http.NewRequest(http.MethodPost, tokenURL, bytes.NewReader(jb))
	if err != nil {
		return "", err
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Accept", "application/json")
	resp, err := httpClient.Do(req)
	if err != nil {
		return "", fmt.Errorf("error al solicitar token: %w", err)
	}
	defer resp.Body.Close()
	data, _ := io.ReadAll(resp.Body)
	if resp.StatusCode != http.StatusOK {
		return "", fmt.Errorf("SyPago token respondió %d: %s", resp.StatusCode, string(data))
	}
	var tr TokenResponse
	if err := json.Unmarshal(data, &tr); err != nil {
		return "", fmt.Errorf("respuesta de token inválida: %w", err)
	}
	if tr.AccessToken == "" {
		return "", fmt.Errorf("la respuesta no incluye access_token")
	}
	return tr.AccessToken, nil
}

// GetUserPublicKey obtiene la llave pública del usuario desde SyPago (GET api/v1/user/key).
func GetUserPublicKey(cfg Config, token string) (string, error) {
	if cfg.BaseUrl == "" {
		return "", fmt.Errorf("base URL no configurada")
	}
	u := cfg.BaseUrl + "/" + userKeyPath
	req, _ := http.NewRequest(http.MethodGet, u, nil)
	req.Header.Set("Authorization", "Bearer "+token)
	resp, err := httpClient.Do(req)
	if err != nil {
		return "", fmt.Errorf("error al llamar a SyPago: %w", err)
	}
	defer resp.Body.Close()
	data, _ := io.ReadAll(resp.Body)
	if resp.StatusCode != http.StatusOK {
		return "", fmt.Errorf("SyPago respondió %d: %s", resp.StatusCode, string(data))
	}
	var out struct {
		PublicKey string `json:"public_key"`
	}
	if err := json.Unmarshal(data, &out); err != nil {
		return "", fmt.Errorf("respuesta inválida: %w", err)
	}
	if out.PublicKey == "" {
		return "", fmt.Errorf("la respuesta no incluye public_key")
	}
	return out.PublicKey, nil
}

// RegisterSymmetricKey registra la llave simétrica en SyPago (POST api/v1/user/key/symetric).
func RegisterSymmetricKey(cfg Config, token string, payload *SecureKeyPayload) (string, error) {
	if cfg.BaseUrl == "" {
		return "", fmt.Errorf("base URL no configurada")
	}
	if payload == nil {
		return "", fmt.Errorf("payload requerido")
	}
	u := cfg.BaseUrl + "/" + userKeySymmetricPath
	jb, _ := json.Marshal(payload)
	req, _ := http.NewRequest(http.MethodPost, u, bytes.NewReader(jb))
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Authorization", "Bearer "+token)
	resp, err := httpClient.Do(req)
	if err != nil {
		return "", err
	}
	defer resp.Body.Close()
	data, _ := io.ReadAll(resp.Body)
	if resp.StatusCode != http.StatusOK {
		return "", fmt.Errorf("SyPago respondió %d: %s", resp.StatusCode, string(data))
	}
	return string(data), nil
}

// GetBanks obtiene la lista de bancos de SyPago (GET api/v1/banks).
func GetBanks(cfg Config, token string) (string, error) {
	if cfg.BaseUrl == "" {
		return "", fmt.Errorf("base URL no configurada")
	}
	u := cfg.BaseUrl + "/" + banksPath
	req, _ := http.NewRequest(http.MethodGet, u, nil)
	req.Header.Set("Authorization", "Bearer "+token)
	resp, err := httpClient.Do(req)
	if err != nil {
		return "", err
	}
	defer resp.Body.Close()
	data, _ := io.ReadAll(resp.Body)
	if resp.StatusCode != http.StatusOK {
		return "", fmt.Errorf("SyPago respondió %d: %s", resp.StatusCode, string(data))
	}

	var bank []map[string]interface{}
	err = json.Unmarshal(data, &bank)
	if err != nil {
		return "", err
	}

	var banks []Bank
	for _, value := range bank {
		if value["HasAccountLinkingFlow"] == true {
			banks = append(banks, Bank{Code: value["Code"].(string), Name: value["Name"].(string)})
		}
	}

	jsonData, err := json.Marshal(banks)
	if err != nil {
		return "", err
	}

	return string(jsonData), nil
}

// GetBankAffiliateFlow obtiene el flujo de afiliación de un banco (GET api/v1/bank/affiliate/flow).
func GetBankAffiliateFlow(cfg Config, token string, bankCode, acctType string) (string, error) {
	if cfg.BaseUrl == "" {
		return "", fmt.Errorf("base URL no configurada")
	}
	u := cfg.BaseUrl + "/" + bankAffiliateFlowPath + "?bank_code=" + url.QueryEscape(bankCode) + "&acct_type=" + url.QueryEscape(acctType)
	req, _ := http.NewRequest(http.MethodGet, u, nil)
	req.Header.Set("Authorization", "Bearer "+token)
	resp, err := httpClient.Do(req)
	if err != nil {
		return "", err
	}
	defer resp.Body.Close()
	data, _ := io.ReadAll(resp.Body)
	if resp.StatusCode != http.StatusOK {
		return "", fmt.Errorf("SyPago respondió %d: %s", resp.StatusCode, string(data))
	}
	return string(data), nil
}

// PostAccountAffiliate inicia la afiliación (POST api/v1/account/affiliate) con payload cifrado.
func PostAccountAffiliate(cfg Config, token string, body *EncryptedDataPayload) (string, error) {
	if cfg.BaseUrl == "" {
		return "", fmt.Errorf("base URL no configurada")
	}
	u := cfg.BaseUrl + "/" + accountAffiliatePath
	jb, _ := json.Marshal(body)
	req, _ := http.NewRequest(http.MethodPost, u, bytes.NewReader(jb))
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Authorization", "Bearer "+token)
	resp, err := httpClient.Do(req)
	if err != nil {
		return "", err
	}
	defer resp.Body.Close()
	data, _ := io.ReadAll(resp.Body)
	if resp.StatusCode != http.StatusOK {
		return "", fmt.Errorf("SyPago respondió %d: %s", resp.StatusCode, string(data))
	}
	return string(data), nil
}

// PutStep procesa un paso del flujo (PUT api/v1/account/affiliate/{flowId}/{stepName}).
func PutStep(cfg Config, token string, flowId, stepName, bodyJSON string) (string, error) {
	if cfg.BaseUrl == "" {
		return "", fmt.Errorf("base URL no configurada")
	}
	if bodyJSON == "" {
		bodyJSON = "{}"
	}
	u := cfg.BaseUrl + "/" + accountAffiliatePath + "/" + url.PathEscape(flowId) + "/" + url.PathEscape(stepName)
	req, _ := http.NewRequest(http.MethodPut, u, strings.NewReader(bodyJSON))
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Authorization", "Bearer "+token)
	resp, err := httpClient.Do(req)
	if err != nil {
		return "", err
	}
	defer resp.Body.Close()
	data, _ := io.ReadAll(resp.Body)
	if resp.StatusCode != http.StatusOK {
		return "", fmt.Errorf("SyPago respondió %d: %s", resp.StatusCode, string(data))
	}
	return string(data), nil
}

// PostAction ejecuta una acción (POST api/v1/account/affiliate/{flowId}/action/{actionName}).
func PostAction(cfg Config, token string, flowId, actionName, bodyJSON string) (string, error) {
	if cfg.BaseUrl == "" {
		return "", fmt.Errorf("base URL no configurada")
	}
	if bodyJSON == "" {
		bodyJSON = "{}"
	}
	u := cfg.BaseUrl + "/" + accountAffiliatePath + "/" + url.PathEscape(flowId) + "/action/" + url.PathEscape(actionName)
	req, _ := http.NewRequest(http.MethodPost, u, strings.NewReader(bodyJSON))
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Authorization", "Bearer "+token)
	resp, err := httpClient.Do(req)
	if err != nil {
		return "", err
	}
	defer resp.Body.Close()
	data, _ := io.ReadAll(resp.Body)
	if resp.StatusCode != http.StatusOK {
		return "", fmt.Errorf("SyPago respondió %d: %s", resp.StatusCode, string(data))
	}
	return string(data), nil
}
