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

	tagSize := gcm.Overhead() // 16 bytes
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
