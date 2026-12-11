package com.matumbo.vivo.authenticator

import java.util.Base64
import org.junit.Assert.assertEquals
import org.junit.Assert.assertThrows
import org.junit.Test

class PqAuthTest {
    private val origin = "https://login.example.test"
    private val account = "alice@example.test"
    private val nonce = Base64.getUrlEncoder().withoutPadding().encodeToString(ByteArray(32) { 1 })
    private val credential = PqAuth.generate(origin, account)

    private fun challenge(
        origin: String = this.origin,
        account: String = this.account,
        keyId: String = credential.id,
        issued: Long = System.currentTimeMillis() / 1000,
        expires: Long = issued + 120
    ) = "VIVO-PQ1.LOGIN|$origin|$account|$keyId|$nonce|$issued|$expires"

    @Test fun matchingNumberKeepsLeadingZeros() {
        val login = PqChallenge(origin, "alice", "A".repeat(43), "B".repeat(42) + "A",
            1740000000L, 1740000110L)
        assertEquals("005583", login.matchingNumber())
    }

    @Test fun generatesStandardKeyAndSignatureSizes() {
        assertEquals(1952, credential.publicKey.size)
        assertEquals(32, credential.privateKey.size)
        val fields = PqAuth.enrollment(credential).split('|')
        assertEquals(listOf("VIVO-PQ1.ENROLL", origin, account, credential.id), fields.take(4))
        val reviewed = PqAuth.parseChallenge(challenge() + "\r\n")
        val proof = PqAuth.sign(credential, reviewed).split('|')
        assertEquals(listOf("VIVO-PQ1.PROOF", nonce), proof.take(2))
        assertEquals(3309, Base64.getUrlDecoder().decode(proof[2]).size)
    }

    @Test fun requiresExactEnrollmentBinding() {
        val foreignId = PqAuth.generate(origin, account).id
        listOf(challenge("https://other.example.test"), challenge(account = "Alice@example.test"),
            challenge(keyId = foreignId)).forEach {
            assertThrows(IllegalArgumentException::class.java) { PqAuth.sign(credential, PqAuth.parseChallenge(it)) }
        }
    }

    @Test fun rejectsAmbiguousOriginsAndAccounts() {
        listOf("http://example.test", "https://Example.test", "https://example.test/",
            "https://example.test:443", "https://example.test:0444", "https://example.test:65536",
            "https://example.test#frag", "https://user@example.test", "https://example.test..",
            "https://例子.test", "https://example.test?login", "https://127.0.0.1").forEach {
            assertThrows(IllegalArgumentException::class.java) { PqAuth.parseChallenge(challenge(origin = it)) }
        }
        listOf("", "bob|alice", "alice bob", "alice\n", "alice\u202e@test").forEach {
            assertThrows(IllegalArgumentException::class.java) { PqAuth.parseChallenge(challenge(account = it)) }
        }
        assertEquals("https://login.test:8443", PqAuth.parseChallenge(challenge("https://login.test:8443")).origin)
    }

    @Test fun rejectsExpiredFutureAndOverlongChallenges() {
        val now = System.currentTimeMillis() / 1000
        listOf(challenge(issued = now - 120, expires = now), challenge(issued = now + 30),
            challenge(expires = now + 180), challenge() + "|junk", challenge() + "\n\n",
            challenge().replace(nonce, nonce + "="), challenge().replace(nonce, "A".repeat(42) + "B"),
            "VIVO-PQ1.LOGIN|" + "0".repeat(2000)).forEach {
            assertThrows(IllegalArgumentException::class.java) { PqAuth.parseChallenge(it) }
        }
        val expired = PqChallenge(origin, account, credential.id, nonce, now - 120, now)
        assertThrows(IllegalArgumentException::class.java) { PqAuth.sign(credential, expired) }
    }
}
