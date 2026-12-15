package com.matumbo.vivo.authenticator

import java.nio.ByteBuffer
import java.security.MessageDigest
import java.security.SecureRandom
import java.util.Base64
import org.bouncycastle.crypto.params.MLDSAParameters
import org.bouncycastle.crypto.params.MLDSAPrivateKeyParameters
import org.bouncycastle.crypto.params.ParametersWithRandom
import org.bouncycastle.crypto.signers.MLDSASigner

/** Public fields shown to the user before approval. All fields come from the same signed line. */
class PqChallenge internal constructor(
    val origin: String,
    val account: String,
    val credentialId: String,
    internal val nonce: String,
    internal val issuedAt: Long,
    val expiresAt: Long
) {
    internal fun wire() =
        listOf("VIVO-PQ1.LOGIN", origin, account, credentialId, nonce, issuedAt, expiresAt).joinToString("|")

    /** Public comparison digits. Only a signature over the complete challenge can approve it. */
    fun matchingNumber(): String {
        val digest = MessageDigest.getInstance("SHA-256").digest(wire().toByteArray(Charsets.US_ASCII))
        val prefix = ByteBuffer.wrap(digest).int.toLong() and 0xffff_ffffL
        return (prefix % 1_000_000).toString().padStart(6, '0')
    }
}

object PqAuth {
    private val random = SecureRandom()
    private val parameters = MLDSAParameters.ml_dsa_65
    private val base64 = Base64.getUrlEncoder().withoutPadding()
    private val hostLabel = Regex("[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?")
    private val accountName = Regex("[A-Za-z0-9@._+-]{1,128}")
    private val timestamp = Regex("[1-9][0-9]{0,10}")

    private fun validateBinding(origin: String, account: String) {
        require(origin.length <= 267 && origin.startsWith("https://")) { "Enter a lowercase HTTPS origin." }
        val authority = origin.removePrefix("https://")
        val host = authority.substringBefore(':')
        val labels = host.split('.')
        require(host.length in 1..253 && labels.all(hostLabel::matches) && labels.last()[0] in 'a'..'z') {
            "Use a lowercase DNS hostname with no path."
        }
        if (':' in authority) {
            val port = authority.substringAfter(':')
            val number = port.toIntOrNull()
            require(number != null && number in 1..65535 && number != 443 && number.toString() == port) {
                "Use a valid non-default port or omit the port."
            }
        }
        require(accountName.matches(account)) { "Use 1–128 letters, digits, or @ . _ + - in the account." }
    }

    private fun keyId(publicKey: ByteArray): String =
        base64.encodeToString(MessageDigest.getInstance("SHA-256").digest(publicKey))

    fun generate(origin: String, account: String): PqCredential {
        validateBinding(origin, account)
        val seed = ByteArray(32).also(random::nextBytes)
        val publicKey = MLDSAPrivateKeyParameters(parameters, seed).publicKey
        return PqCredential(keyId(publicKey), origin, account, publicKey, seed)
    }

    fun enrollment(credential: PqCredential): String {
        validateBinding(credential.origin, credential.account)
        require(credential.publicKey.size == 1952 && credential.id == keyId(credential.publicKey)) {
            "Invalid enrolled public key."
        }
        return listOf(
            "VIVO-PQ1.ENROLL", credential.origin, credential.account, credential.id,
            base64.encodeToString(credential.publicKey)
        ).joinToString("|")
    }

    private fun validId(value: String): Boolean {
        if (value.length != 43) return false
        val bytes = try {
            Base64.getUrlDecoder().decode(value)
        } catch (_: IllegalArgumentException) {
            return false
        }
        return bytes.size == 32 && base64.encodeToString(bytes) == value
    }

    private fun checkTime(challenge: PqChallenge) {
        val now = System.currentTimeMillis() / 1000
        require(challenge.expiresAt - challenge.issuedAt in 1..120 &&
            challenge.issuedAt <= now && now < challenge.expiresAt) {
            "Challenge expired or outside its validity period. Request a new challenge and check the clock."
        }
    }

    fun parseChallenge(text: String): PqChallenge {
        require(text.length <= 1024) { "Challenge is too long." }
        val line = if (text.endsWith("\r\n")) text.dropLast(2) else text.removeSuffix("\n")
        val parts = line.split('|', limit = 8)
        require(parts.size == 7 && parts[0] == "VIVO-PQ1.LOGIN") { "Invalid Vivo login challenge." }
        validateBinding(parts[1], parts[2])
        require(validId(parts[3]) && validId(parts[4])) { "Invalid credential identifier or nonce." }
        require(timestamp.matches(parts[5]) && timestamp.matches(parts[6])) { "Invalid challenge time." }
        val challenge = PqChallenge(parts[1], parts[2], parts[3], parts[4], parts[5].toLong(), parts[6].toLong())
        checkTime(challenge)
        return challenge
    }

    /** Call from the explicit approval handler after presenting the parsed origin and account. */
    fun sign(credential: PqCredential, challenge: PqChallenge): String {
        checkTime(challenge)
        require(credential.origin == challenge.origin && credential.account == challenge.account &&
            credential.id == challenge.credentialId) { "This key belongs to a different login." }
        require(credential.privateKey.size == 32) { "Invalid credential seed." }
        val key = MLDSAPrivateKeyParameters(parameters, credential.privateKey)
        require(keyId(key.publicKey) == credential.id && key.publicKey.contentEquals(credential.publicKey)) {
            "The stored credential is inconsistent."
        }
        val signer = MLDSASigner()
        signer.init(true, ParametersWithRandom(key, random))
        val message = challenge.wire().toByteArray(Charsets.US_ASCII)
        signer.update(message, 0, message.size)
        return "VIVO-PQ1.PROOF|${challenge.nonce}|${base64.encodeToString(signer.generateSignature())}"
    }
}
