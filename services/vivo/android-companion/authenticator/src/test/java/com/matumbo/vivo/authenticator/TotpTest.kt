package com.matumbo.vivo.authenticator

import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertThrows
import org.junit.Test

class TotpTest {
    private val secret = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ"

    @Test fun allRfc6238AppendixBVectors() {
        val rows = listOf(
            listOf("59", "94287082", "46119246", "90693936"),
            listOf("1111111109", "07081804", "68084774", "25091201"),
            listOf("1111111111", "14050471", "67062674", "99943326"),
            listOf("1234567890", "89005924", "91819424", "93441116"),
            listOf("2000000000", "69279037", "90698825", "38618901"),
            listOf("20000000000", "65353130", "77737706", "47863826")
        )
        val algorithms = listOf("SHA1" to 20, "SHA256" to 32, "SHA512" to 64)
        for ((i, algorithm) in algorithms.withIndex()) {
            val key = "1234567890".repeat(7).take(algorithm.second).toByteArray()
            val account = TotpAccount("id", "", "example", key, algorithm.first, 8, 30)
            for (row in rows) {
                assertEquals(algorithm.first + " at " + row[0], row[i + 1], Totp.code(account, row[0].toLong()))
            }
        }
    }

    @Test fun interoperableEnrollmentAndTimeBoundaries() {
        val account = Totp.parseUri("otpauth://totp/Example%20Co%3Aalice+shop%40example.org?issuer=Example%20Co&secret=" + secret)
        assertEquals("Example Co", account.issuer)
        assertEquals("alice+shop@example.org", account.account)
        assertEquals(6, account.digits)
        assertEquals(30, account.period)
        assertEquals("287082", Totp.code(account, 59))
        assertNotEquals(Totp.code(account, 59), Totp.code(account, 60))
        val slow = Totp.parseUri("otpauth://totp/name?secret=" + secret + "&digits=8&period=60&algorithm=sha1")
        assertEquals("94287082", Totp.code(slow, 119))
        assertNotEquals(Totp.code(slow, 119), Totp.code(slow, 120))
        assertThrows(IllegalArgumentException::class.java) { Totp.code(slow, -1) }
    }

    @Test fun acceptsUnpaddedPaddedLowercaseAndGroupedManualKeys() {
        val expected = "01234567890".toByteArray()
        for (key in listOf("GAYTEMZUGU3DOOBZGA", "gaytemzugu3doobzga======", "gayt emzu-gu3d oobz ga")) {
            assertArrayEquals(expected, Totp.manual("", "a", key).secret)
        }
        assertEquals("", Totp.parseUri("otpauth://totp/alice?secret=jbswy3dpehpk3pxp&image=ignored").issuer)
    }

    @Test fun rejectsInvalidOrAmbiguousSetupWithoutEchoingSecrets() {
        val base = "otpauth://totp/example?secret=" + secret
        val invalid = listOf(
            base.replace("totp", "hotp"), base.replace("totp", "user@totp"), base.replace("totp", "totp:80"),
            base.replace("example?", "more/example?"), base + "#fragment",
            base + "&s%65cret=" + secret, base + "&digits=7", base + "&digits=+6", base + "&period=0",
            base + "&period=86401", base + "&algorithm=md5", base + "&issuer=%FF",
            base.replace("example?", "A%3Ab?") + "&issuer=B", base.replace("example?", "%E2%80%AEfoo?"),
            base.replace("example?", "alice%0A?"), base.replace("example?", "?"),
            base + "&issuer=bad%escape", base + "&issuer=" + "a".repeat(129), base + "&period=30&Period=30",
            "otpauth://totp/alice?issuer=Example"
        )
        for (uri in invalid) {
            val error = assertThrows(IllegalArgumentException::class.java) { Totp.parseUri(uri) }
            assertEquals(false, error.message.orEmpty().contains(secret))
        }
        for (key in listOf("abc", "1234567890123456", "GAYTEMZUGU3DOOBZG", "GAYTEMZUGU3DOOBZGB",
            "GAYTEMZUGU3DOOBZGA=", "GAYTEMZUGU3DOOBZGA=====B", "JBSWY3DPEHPK3PXP========", "a".repeat(209))) {
            assertThrows(IllegalArgumentException::class.java) { Totp.manual("", "name", key) }
        }
    }
}
