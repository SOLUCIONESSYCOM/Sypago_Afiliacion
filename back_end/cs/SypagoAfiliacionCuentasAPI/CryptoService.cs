using System.Security.Cryptography;
using System.Text;

namespace SypagoAfiliacionCuentasAPI
{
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

            using (AesGcm aes = new AesGcm(sharedSecret.AsSpan(0, 32), tagSizeInBytes: 16))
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
            byte[] iv = new byte[12]; // Estándar GCM
            RandomNumberGenerator.Fill(iv);

            byte[] ciphertext = new byte[plainBytes.Length];
            byte[] tag = new byte[16]; // Estándar GCM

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
}
