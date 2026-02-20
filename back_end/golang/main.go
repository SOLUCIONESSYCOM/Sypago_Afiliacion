package main

import (
	"encoding/base64"
	"encoding/json"
	"flag"
	"fmt"
	"os"
	"strings"
)

const helpText = `CLI para probar cifrado y flujo de afiliación con SyPago (solo Go, sin C#).

Configuración: se lee de appsettings.json (directorio actual o del ejecutable).
Puedes sobrescribir con flags: -base-url, -token-path, -client-id, -secret, -constant.

Uso:
  sypago-cli auth token          Obtiene el Bearer token de SyPago (credenciales en config o flags).
  sypago-cli sypago pubkey       Obtiene la llave pública del usuario (SyPago).
  sypago-cli key gen             Genera llave simétrica en Base64.
  sypago-cli key encrypt -pem=<archivo|->  Genera llave y la cifra con la PEM del servidor.
  sypago-cli key register -payload=<archivo|->   Registra la llave cifrada en SyPago (JSON: ephemeral_public_key, encrypted_symmetric_key, iv).
  sypago-cli banks               Lista bancos (GET api/v1/banks).
  sypago-cli flow -bank=<code> [-type=CNTA]  Obtiene flujo de afiliación del banco.
  sypago-cli affiliate start -payload=<JSON_file> -key=<RAW_KEY_B64>  Inicia afiliación (cifra y envía).
  sypago-cli affiliate step -flow-id=<id> -step=<nombre> [-body=<JSON|archivo>]
  sypago-cli affiliate action -flow-id=<id> -action=<nombre> [-body=<JSON|archivo>]
  sypago-cli encrypt -key=<KEY_B64> -text=<texto>
  sypago-cli decrypt -key=<KEY_B64> -cipher=<B64> -iv=<B64> -tag=<B64>
`

func main() {
	if len(os.Args) < 2 {
		fmt.Print(helpText)
		os.Exit(0)
	}
	cmd := strings.ToLower(os.Args[1])
	switch cmd {
	case "auth":
		runAuth(os.Args[2:])
	case "sypago":
		runSypago(os.Args[2:])
	case "key":
		runKey(os.Args[2:])
	case "banks":
		runBanks(os.Args[2:])
	case "flow":
		runFlow(os.Args[2:])
	case "affiliate":
		runAffiliate(os.Args[2:])
	case "encrypt":
		runEncrypt(os.Args[2:])
	case "decrypt":
		runDecrypt(os.Args[2:])
	case "help", "-h", "--help":
		fmt.Print(helpText)
	default:
		fmt.Fprintf(os.Stderr, "Comando desconocido: %q. Usa 'help' para ver uso.\n", cmd)
		os.Exit(1)
	}
}

func addConfigFlags(fs *flag.FlagSet, overrides *Config) {
	fs.StringVar(&overrides.BaseUrl, "base-url", "", "URL base de SyPago")
	fs.StringVar(&overrides.TokenPath, "token-path", "", "Ruta del token")
	fs.StringVar(&overrides.ClientId, "client-id", "", "Client ID")
	fs.StringVar(&overrides.ClientSecret, "secret", "", "Secret")
	fs.BoolVar(&overrides.IsConstantKey, "constant", false, "Secret como token (API fija)")
}

func runAuth(args []string) {
	if len(args) < 1 || strings.ToLower(args[0]) != "token" {
		fmt.Fprintln(os.Stderr, "Uso: auth token [-base-url=] [-token-path=] [-client-id=] [-secret=] [-constant]")
		os.Exit(1)
	}
	fs := flag.NewFlagSet("auth token", flag.ExitOnError)
	var overrides Config
	addConfigFlags(fs, &overrides)
	_ = fs.Parse(args[1:])
	cfg := LoadConfig(overrides)
	token, err := GetToken(cfg)
	if err != nil {
		fmt.Fprintf(os.Stderr, "Error: %v\n", err)
		os.Exit(1)
	}
	fmt.Println(token)
}

func runSypago(args []string) {
	if len(args) < 1 || strings.ToLower(args[0]) != "pubkey" {
		fmt.Fprintln(os.Stderr, "Uso: sypago pubkey [-base-url=] [-client-id=] [-secret=] [-constant]")
		os.Exit(1)
	}
	fs := flag.NewFlagSet("sypago pubkey", flag.ExitOnError)
	var overrides Config
	addConfigFlags(fs, &overrides)
	_ = fs.Parse(args[1:])
	cfg := LoadConfig(overrides)
	token, err := GetToken(cfg)
	if err != nil {
		fmt.Fprintf(os.Stderr, "Error obteniendo token: %v\n", err)
		os.Exit(1)
	}
	pubKey, err := GetUserPublicKey(cfg, token)
	if err != nil {
		fmt.Fprintf(os.Stderr, "Error: %v\n", err)
		os.Exit(1)
	}
	fmt.Println(pubKey)
}

func runKey(args []string) {
	if len(args) < 1 {
		fmt.Fprintln(os.Stderr, "Uso: key gen | key encrypt -pem=<archivo|-> | key register -payload=<archivo|->")
		os.Exit(1)
	}
	sub := strings.ToLower(args[0])
	switch sub {
	case "gen":
		key, err := GenerateSymmetricKey()
		if err != nil {
			fmt.Fprintf(os.Stderr, "Error: %v\n", err)
			os.Exit(1)
		}
		fmt.Println(base64.StdEncoding.EncodeToString(key))
	case "encrypt":
		fs := flag.NewFlagSet("key encrypt", flag.ExitOnError)
		pemPath := fs.String("pem", "", "Archivo PEM o \"-\" para stdin")
		_ = fs.Parse(args[1:])
		if *pemPath == "" {
			fmt.Fprintln(os.Stderr, "Falta -pem. Ejemplo: key encrypt -pem=server.pem")
			os.Exit(1)
		}
		pem := readFileOrStdin(*pemPath)
		payload, rawKeyB64, err := GenerateAndEncryptSymmetricKey(pem)
		if err != nil {
			fmt.Fprintf(os.Stderr, "Error: %v\n", err)
			os.Exit(1)
		}
		out := map[string]interface{}{"payload": payload, "raw_key_b64": rawKeyB64}
		enc := json.NewEncoder(os.Stdout)
		enc.SetIndent("", "  ")
		_ = enc.Encode(out)
	case "register":
		fs := flag.NewFlagSet("key register", flag.ExitOnError)
		payloadPath := fs.String("payload", "", "Archivo JSON con payload (ephemeral_public_key, encrypted_symmetric_key, iv) o \"-\"")
		var overrides Config
		addConfigFlags(fs, &overrides)
		_ = fs.Parse(args[1:])
		if *payloadPath == "" {
			fmt.Fprintln(os.Stderr, "Falta -payload (JSON del payload de llave cifrada)")
			os.Exit(1)
		}
		cfg := LoadConfig(overrides)
		token, err := GetToken(cfg)
		if err != nil {
			fmt.Fprintf(os.Stderr, "Error obteniendo token: %v\n", err)
			os.Exit(1)
		}
		raw := readFileOrStdin(*payloadPath)
		var payload SecureKeyPayload
		// Aceptar tanto el objeto directo como { "payload": { ... } } (salida de key encrypt)
		if err := json.Unmarshal([]byte(raw), &payload); err != nil {
			var wrapper struct {
				Payload SecureKeyPayload `json:"payload"`
			}
			if err2 := json.Unmarshal([]byte(raw), &wrapper); err2 != nil {
				fmt.Fprintf(os.Stderr, "Payload JSON inválido: %v\n", err)
				os.Exit(1)
			}
			payload = wrapper.Payload
		}
		resp, err := RegisterSymmetricKey(cfg, token, &payload)
		if err != nil {
			fmt.Fprintf(os.Stderr, "Error: %v\n", err)
			os.Exit(1)
		}
		fmt.Println(resp)
	default:
		fmt.Fprintf(os.Stderr, "Subcomando desconocido: key %s\n", sub)
		os.Exit(1)
	}
}

func runBanks(args []string) {
	fs := flag.NewFlagSet("banks", flag.ExitOnError)
	var overrides Config
	addConfigFlags(fs, &overrides)
	_ = fs.Parse(args)
	cfg := LoadConfig(overrides)
	token, err := GetToken(cfg)
	if err != nil {
		fmt.Fprintf(os.Stderr, "Error obteniendo token: %v\n", err)
		os.Exit(1)
	}
	data, err := GetBanks(cfg, token)
	if err != nil {
		fmt.Fprintf(os.Stderr, "Error: %v\n", err)
		os.Exit(1)
	}
	fmt.Println(data)
}

func runFlow(args []string) {
	fs := flag.NewFlagSet("flow", flag.ExitOnError)
	bankCode := fs.String("bank", "", "Código del banco")
	acctType := fs.String("type", "CNTA", "Tipo de cuenta")
	var overrides Config
	addConfigFlags(fs, &overrides)
	_ = fs.Parse(args)
	if *bankCode == "" {
		fmt.Fprintln(os.Stderr, "Falta -bank. Ejemplo: flow -bank=9999")
		os.Exit(1)
	}
	cfg := LoadConfig(overrides)
	token, err := GetToken(cfg)
	if err != nil {
		fmt.Fprintf(os.Stderr, "Error obteniendo token: %v\n", err)
		os.Exit(1)
	}
	data, err := GetBankAffiliateFlow(cfg, token, *bankCode, *acctType)
	if err != nil {
		fmt.Fprintf(os.Stderr, "Error: %v\n", err)
		os.Exit(1)
	}
	fmt.Println(data)
}

func runAffiliate(args []string) {
	if len(args) < 1 {
		fmt.Fprintln(os.Stderr, "Uso: affiliate start | affiliate step | affiliate action ...")
		os.Exit(1)
	}
	sub := strings.ToLower(args[0])
	switch sub {
	case "start":
		fs := flag.NewFlagSet("affiliate start", flag.ExitOnError)
		payloadPath := fs.String("payload", "", "Archivo JSON con el payload a cifrar (account, document_info, alias, metadata, etc.)")
		keyB64 := fs.String("key", "", "Llave simétrica en Base64")
		var overrides Config
		addConfigFlags(fs, &overrides)
		_ = fs.Parse(args[1:])
		if *payloadPath == "" || *keyB64 == "" {
			fmt.Fprintln(os.Stderr, "Falta -payload o -key. Ejemplo: affiliate start -payload=payload.json -key=<RAW_KEY_B64>")
			os.Exit(1)
		}
		cfg := LoadConfig(overrides)
		token, err := GetToken(cfg)
		if err != nil {
			fmt.Fprintf(os.Stderr, "Error obteniendo token: %v\n", err)
			os.Exit(1)
		}
		plainJSON := readFileOrStdin(*payloadPath)
		encPayload, err := Encrypt(plainJSON, *keyB64)
		if err != nil {
			fmt.Fprintf(os.Stderr, "Error cifrando: %v\n", err)
			os.Exit(1)
		}
		resp, err := PostAccountAffiliate(cfg, token, encPayload)
		if err != nil {
			fmt.Fprintf(os.Stderr, "Error: %v\n", err)
			os.Exit(1)
		}
		fmt.Println(resp)
	case "step":
		fs := flag.NewFlagSet("affiliate step", flag.ExitOnError)
		flowId := fs.String("flow-id", "", "ID del flujo")
		stepName := fs.String("step", "", "Nombre del paso")
		bodyArg := fs.String("body", "{}", "JSON del body o ruta a archivo (opcional)")
		var overrides Config
		addConfigFlags(fs, &overrides)
		_ = fs.Parse(args[1:])
		if *flowId == "" || *stepName == "" {
			fmt.Fprintln(os.Stderr, "Falta -flow-id o -step")
			os.Exit(1)
		}
		cfg := LoadConfig(overrides)
		token, err := GetToken(cfg)
		if err != nil {
			fmt.Fprintf(os.Stderr, "Error obteniendo token: %v\n", err)
			os.Exit(1)
		}
		bodyJSON := *bodyArg
		if strings.HasPrefix(*bodyArg, "@") {
			bodyJSON = readFileOrStdin(strings.TrimPrefix(*bodyArg, "@"))
		} else if len(*bodyArg) > 1 && *bodyArg != "{}" {
			bodyJSON = *bodyArg
		}
		resp, err := PutStep(cfg, token, *flowId, *stepName, bodyJSON)
		if err != nil {
			fmt.Fprintf(os.Stderr, "Error: %v\n", err)
			os.Exit(1)
		}
		fmt.Println(resp)
	case "action":
		fs := flag.NewFlagSet("affiliate action", flag.ExitOnError)
		flowId := fs.String("flow-id", "", "ID del flujo")
		actionName := fs.String("action", "", "Nombre de la acción")
		bodyArg := fs.String("body", "{}", "JSON del body o @archivo (opcional)")
		var overrides Config
		addConfigFlags(fs, &overrides)
		_ = fs.Parse(args[1:])
		if *flowId == "" || *actionName == "" {
			fmt.Fprintln(os.Stderr, "Falta -flow-id o -action")
			os.Exit(1)
		}
		cfg := LoadConfig(overrides)
		token, err := GetToken(cfg)
		if err != nil {
			fmt.Fprintf(os.Stderr, "Error obteniendo token: %v\n", err)
			os.Exit(1)
		}
		bodyJSON := *bodyArg
		if strings.HasPrefix(*bodyArg, "@") {
			bodyJSON = readFileOrStdin(strings.TrimPrefix(*bodyArg, "@"))
		} else if *bodyArg != "{}" {
			bodyJSON = *bodyArg
		}
		resp, err := PostAction(cfg, token, *flowId, *actionName, bodyJSON)
		if err != nil {
			fmt.Fprintf(os.Stderr, "Error: %v\n", err)
			os.Exit(1)
		}
		fmt.Println(resp)
	default:
		fmt.Fprintf(os.Stderr, "Subcomando desconocido: affiliate %s\n", sub)
		os.Exit(1)
	}
}

func runEncrypt(args []string) {
	fs := flag.NewFlagSet("encrypt", flag.ExitOnError)
	keyB64 := fs.String("key", "", "Llave simétrica en Base64")
	text := fs.String("text", "", "Texto a cifrar")
	_ = fs.Parse(args)
	if *keyB64 == "" || *text == "" {
		fmt.Fprintln(os.Stderr, "Uso: encrypt -key=<KEY_B64> -text=<texto>")
		os.Exit(1)
	}
	payload, err := Encrypt(*text, *keyB64)
	if err != nil {
		fmt.Fprintf(os.Stderr, "Error: %v\n", err)
		os.Exit(1)
	}
	enc := json.NewEncoder(os.Stdout)
	enc.SetIndent("", "  ")
	_ = enc.Encode(payload)
}

func runDecrypt(args []string) {
	fs := flag.NewFlagSet("decrypt", flag.ExitOnError)
	keyB64 := fs.String("key", "", "Llave simétrica en Base64")
	cipherB64 := fs.String("cipher", "", "Ciphertext en Base64")
	ivB64 := fs.String("iv", "", "IV en Base64")
	tagB64 := fs.String("tag", "", "Tag en Base64")
	_ = fs.Parse(args)
	if *keyB64 == "" || *cipherB64 == "" || *ivB64 == "" || *tagB64 == "" {
		fmt.Fprintln(os.Stderr, "Uso: decrypt -key=<KEY_B64> -cipher=<B64> -iv=<B64> -tag=<B64>")
		os.Exit(1)
	}
	payload := EncryptedDataPayload{Ciphertext: *cipherB64, Iv: *ivB64, Tag: *tagB64}
	plain, err := Decrypt(payload, *keyB64)
	if err != nil {
		fmt.Fprintf(os.Stderr, "Error: %v\n", err)
		os.Exit(1)
	}
	fmt.Println(plain)
}

func readFileOrStdin(path string) string {
	if path == "-" {
		b := make([]byte, 64*1024)
		n, _ := os.Stdin.Read(b)
		return strings.TrimSpace(string(b[:n]))
	}
	b, err := os.ReadFile(path)
	if err != nil {
		fmt.Fprintf(os.Stderr, "Error leyendo %s: %v\n", path, err)
		os.Exit(1)
	}
	return strings.TrimSpace(string(b))
}
