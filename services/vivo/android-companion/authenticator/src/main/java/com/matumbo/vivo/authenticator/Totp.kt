package com.matumbo.vivo.authenticator

import java.net.URI
import java.net.URISyntaxException
import java.nio.ByteBuffer
import java.nio.charset.CodingErrorAction
import java.util.Locale
import java.util.UUID
import javax.crypto.Mac
import javax.crypto.spec.SecretKeySpec

class TotpAccount(
    val id: String,
    val issuer: String,
    val account: String,
    val secret: ByteArray,
    val algorithm: String,
    val digits: Int,
    val period: Int
)

object Totp {
    private val algorithms = mapOf("SHA1" to "HmacSHA1", "SHA256" to "HmacSHA256", "SHA512" to "HmacSHA512")
    private const val alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567"

    fun manual(
        issuer: String, account: String, secret: String,
        algorithm: String = "SHA1", digits: Int = 6, period: Int = 30
    ): TotpAccount {
        require(secret.length <= 512) { "Setup key is too long" }
        val normalizedAlgorithm = algorithm.uppercase(Locale.ROOT)
        validateSettings(issuer, account, normalizedAlgorithm, digits, period)
        val bytes = decodeBase32(secret.filterNot { it == ' ' || it == '-' })
        return TotpAccount(UUID.randomUUID().toString(), issuer.trim(), account.trim(), bytes, normalizedAlgorithm, digits, period)
    }

    fun parseUri(input: String): TotpAccount {
        require(input.length in 1..8192) { "Invalid enrollment link length" }
        val uri = try {
            URI(input)
        } catch (_: URISyntaxException) {
            // URISyntaxException includes the complete setup secret in its message.
            throw IllegalArgumentException("Malformed enrollment link")
        }
        require(uri.scheme.equals("otpauth", true) && uri.rawAuthority.equals("totp", true) && uri.rawFragment == null) {
            "A time-based otpauth enrollment link is required"
        }
        val path = uri.rawPath.orEmpty()
        require(path.startsWith('/') && '/' !in path.drop(1)) { "Invalid account label" }
        val label = decodeComponent(path.substring(1))
        val parts = label.split(':', limit = 2)
        val prefix = if (parts.size == 2) parts.first() else null
        val account = parts.last()
        require(prefix == null || (prefix.isNotBlank() && ':' !in account)) { "Invalid issuer prefix" }
        val fields = mutableMapOf<String, String>()
        val query = requireNotNull(uri.rawQuery) { "Missing enrollment parameters" }
        for (field in query.split('&')) {
            val split = field.indexOf('=')
            require(split > 0) { "Invalid enrollment parameter" }
            val name = decodeComponent(field.substring(0, split)).lowercase(Locale.ROOT)
            require(fields.put(name, decodeComponent(field.substring(split + 1))) == null) { "Duplicate enrollment parameter" }
        }
        val suppliedIssuer = fields["issuer"]
        if (prefix != null) validateLabel(prefix, allowEmpty = false)
        if (suppliedIssuer != null) validateLabel(suppliedIssuer, allowEmpty = false)
        require(suppliedIssuer == null || prefix == null || suppliedIssuer.trim() == prefix.trim()) {
            "Issuer and account label disagree"
        }
        val issuer = suppliedIssuer ?: prefix.orEmpty()
        val algorithm = (fields["algorithm"] ?: "SHA1").uppercase(Locale.ROOT)
        val digits = decimalParameter(fields, "digits", 6)
        val period = decimalParameter(fields, "period", 30)
        validateSettings(issuer, account, algorithm, digits, period)
        val key = requireNotNull(fields["secret"]) { "Missing setup key" }
        val bytes = decodeBase32(key)
        return TotpAccount(UUID.randomUUID().toString(), issuer.trim(), account.trim(), bytes, algorithm, digits, period)
    }

    private fun decimalParameter(fields: Map<String, String>, name: String, default: Int): Int {
        val value = fields[name] ?: return default
        require(value.length in 1..10 && value.all { it in '0'..'9' }) { "Invalid numeric enrollment parameter" }
        return requireNotNull(value.toIntOrNull()) { "Invalid numeric enrollment parameter" }
    }

    // URI components use RFC 3986 percent escaping. A literal '+' is part of the account name.
    private fun decodeComponent(raw: String): String {
        val input = raw.toByteArray(Charsets.UTF_8)
        var read = 0
        var write = 0
        try {
            while (read < input.size) {
                val next = input[read++]
                if (next == '%'.code.toByte()) {
                    require(read + 2 <= input.size) { "Malformed percent escape" }
                    val high = Character.digit(input[read++].toInt(), 16)
                    val low = Character.digit(input[read++].toInt(), 16)
                    require(high >= 0 && low >= 0) { "Malformed percent escape" }
                    input[write++] = (high * 16 + low).toByte()
                } else {
                    input[write++] = next
                }
            }
            val decoder = Charsets.UTF_8.newDecoder().onMalformedInput(CodingErrorAction.REPORT)
            return decoder.decode(ByteBuffer.wrap(input, 0, write)).toString()
        } catch (_: java.nio.charset.CharacterCodingException) {
            throw IllegalArgumentException("Invalid UTF-8 in enrollment link")
        } finally {
            input.fill(0)
        }
    }

    private fun decodeBase32(value: String): ByteArray {
        require(value.length in 1..208) { "Invalid Base32 setup key length" }
        val firstPad = value.indexOf('=').let { if (it < 0) value.length else it }
        val residue = firstPad % 8
        require(residue in listOf(0, 2, 4, 5, 7)) { "Invalid Base32 length" }
        if (firstPad < value.length) {
            require(residue != 0 && value.length - firstPad == 8 - residue && value.substring(firstPad).all { it == '=' }) {
                "Invalid Base32 padding"
            }
        }
        val size = firstPad * 5 / 8
        require(size in 10..128) { "Setup key must contain 10 to 128 bytes" }
        val bytes = ByteArray(size)
        var buffer = 0
        var bits = 0
        var written = 0
        try {
            for (i in 0 until firstPad) {
                val ch = value[i]
                val upper = if (ch in 'a'..'z') ch.uppercaseChar() else ch
                val digit = alphabet.indexOf(upper)
                require(digit >= 0) { "Invalid Base32 character" }
                buffer = (buffer shl 5) or digit
                bits += 5
                if (bits >= 8) {
                    bits -= 8
                    bytes[written++] = (buffer ushr bits).toByte()
                    buffer = buffer and ((1 shl bits) - 1)
                }
            }
            require(buffer == 0) { "Nonzero unused Base32 bits" }
            return bytes
        } catch (e: Exception) {
            bytes.fill(0)
            throw e
        }
    }

    internal fun validateLabel(label: String, allowEmpty: Boolean) {
        require(label.length <= 128 && (allowEmpty || label.isNotBlank())) { "Invalid account or issuer length" }
        require(label.codePoints().noneMatch {
            Character.isISOControl(it) || Character.getType(it) in listOf(
                Character.FORMAT.toInt(), Character.LINE_SEPARATOR.toInt(), Character.PARAGRAPH_SEPARATOR.toInt(),
                Character.SURROGATE.toInt()
            )
        }) { "Unsupported character in account or issuer" }
    }

    private fun validateSettings(issuer: String, account: String, algorithm: String, digits: Int, period: Int) {
        validateLabel(issuer, allowEmpty = true)
        validateLabel(account, allowEmpty = false)
        require(algorithm in algorithms) { "Unsupported TOTP algorithm" }
        require(digits == 6 || digits == 8) { "Only 6- and 8-digit codes are supported" }
        require(period in 1..86400) { "Period must be 1 to 86400 seconds" }
    }

    internal fun validate(account: TotpAccount) {
        require(account.id.length in 1..128 && account.secret.size in 10..128) { "Invalid account record" }
        validateSettings(account.issuer, account.account, account.algorithm, account.digits, account.period)
    }

    fun code(account: TotpAccount, epochSeconds: Long): String {
        require(epochSeconds >= 0) { "Time must be after the Unix epoch" }
        require(account.digits == 6 || account.digits == 8) { "Unsupported code length" }
        require(account.period in 1..86400 && account.secret.size in 10..128) { "Invalid TOTP settings" }
        val algorithm = requireNotNull(algorithms[account.algorithm]) { "Unsupported TOTP algorithm" }
        val mac = Mac.getInstance(algorithm)
        mac.init(SecretKeySpec(account.secret, algorithm))
        val movingFactor = ByteBuffer.allocate(8).putLong(epochSeconds / account.period).array()
        val digest = mac.doFinal(movingFactor)
        try {
            val offset = digest.last().toInt() and 15
            val binary = ByteBuffer.wrap(digest, offset, 4).int and Int.MAX_VALUE
            val modulus = if (account.digits == 8) 100_000_000 else 1_000_000
            return (binary % modulus).toString().padStart(account.digits, '0')
        } finally {
            digest.fill(0)
            movingFactor.fill(0)
        }
    }
}
