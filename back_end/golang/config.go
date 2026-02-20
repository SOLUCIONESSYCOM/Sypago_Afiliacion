package main

import (
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"strings"
)

const defaultTokenPath = "api/v1/auth/token"

// AppSettings representa appsettings.json (nombres en PascalCase como en C#).
type AppSettings struct {
	SypagoConfig struct {
		SypagoBaseUrl string `json:"SypagoBaseUrl"`
		TokenPath     string `json:"TokenPath"`
		Credentials   struct {
			ClientId         string `json:"ClientId"`
			ClientSecret     string `json:"ClientSecret"`
			IsConstantApiKey bool   `json:"IsConstantApiKey"`
		} `json:"Credentials"`
	} `json:"SypagoConfig"`
}

// Config es la configuración efectiva para SyPago (base URL, token path, credenciales).
// Se rellena desde appsettings.json y puede ser sobrescrita por flags/CLI.
type Config struct {
	BaseUrl       string
	TokenPath     string
	ClientId      string
	ClientSecret  string
	IsConstantKey bool
}

// TokenPathEffective devuelve TokenPath o el valor por defecto.
func (c *Config) TokenPathEffective() string {
	if strings.TrimSpace(c.TokenPath) != "" {
		return strings.TrimPrefix(c.TokenPath, "/")
	}
	return defaultTokenPath
}

// LoadAppSettings busca y carga appsettings.json (directorio actual, luego ./appsettings.json).
func LoadAppSettings() (*AppSettings, error) {
	names := []string{"appsettings.json", "config/appsettings.json"}
	for _, name := range names {
		b, err := os.ReadFile(name)
		if err != nil {
			continue
		}
		var s AppSettings
		if err := json.Unmarshal(b, &s); err != nil {
			return nil, fmt.Errorf("appsettings.json inválido: %w", err)
		}
		return &s, nil
	}
	return nil, nil
}

// ConfigFromAppSettings convierte AppSettings en Config (solo SyPago).
func ConfigFromAppSettings(s *AppSettings) Config {
	if s == nil {
		return Config{}
	}
	return Config{
		BaseUrl:       strings.TrimSuffix(s.SypagoConfig.SypagoBaseUrl, "/"),
		TokenPath:     s.SypagoConfig.TokenPath,
		ClientId:      s.SypagoConfig.Credentials.ClientId,
		ClientSecret:  s.SypagoConfig.Credentials.ClientSecret,
		IsConstantKey: s.SypagoConfig.Credentials.IsConstantApiKey,
	}
}

// MergeConfig aplica overrides sobre base. Solo campos no vacíos en overrides sobrescriben.
func MergeConfig(base, overrides Config) Config {
	out := base
	if overrides.BaseUrl != "" {
		out.BaseUrl = strings.TrimSuffix(overrides.BaseUrl, "/")
	}
	if overrides.TokenPath != "" {
		out.TokenPath = overrides.TokenPath
	}
	if overrides.ClientId != "" {
		out.ClientId = overrides.ClientId
	}
	if overrides.ClientSecret != "" {
		out.ClientSecret = overrides.ClientSecret
	}
	if overrides.IsConstantKey {
		out.IsConstantKey = true
	}
	return out
}

// ConfigDir devuelve el directorio del ejecutable o el actual para buscar appsettings.
func ConfigDir() string {
	exe, err := os.Executable()
	if err != nil {
		return "."
	}
	return filepath.Dir(exe)
}

// LoadConfig carga configuración: primero appsettings.json (desde cwd o directorio del exe), luego overrides.
func LoadConfig(overrides Config) Config {
	base := Config{}
	// Intentar cwd
	dir, _ := os.Getwd()
	for _, name := range []string{filepath.Join(dir, "appsettings.json"), "appsettings.json"} {
		b, err := os.ReadFile(name)
		if err != nil {
			continue
		}
		var s AppSettings
		if json.Unmarshal(b, &s) == nil {
			base = ConfigFromAppSettings(&s)
			break
		}
	}
	if base.BaseUrl == "" {
		// Intentar junto al ejecutable
		cfgDir := ConfigDir()
		b, err := os.ReadFile(filepath.Join(cfgDir, "appsettings.json"))
		if err == nil {
			var s AppSettings
			if json.Unmarshal(b, &s) == nil {
				base = ConfigFromAppSettings(&s)
			}
		}
	}
	return MergeConfig(base, overrides)
}
