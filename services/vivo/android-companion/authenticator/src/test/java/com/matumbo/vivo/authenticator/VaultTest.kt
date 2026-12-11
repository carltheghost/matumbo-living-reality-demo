package com.matumbo.vivo.authenticator

import java.io.File
import javax.crypto.AEADBadTagException
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder

class VaultTest {
    @get:Rule val temporary = TemporaryFolder()

    // Exercise the real file format, AEAD and transaction code. Device Keystore is a separate instrumented check.
    private class TestKeys : VaultKeys {
        var stored: SecretKey? = null
        var failCreation = false
        override fun existing() = stored
        override fun create(): SecretKey {
            check(!failCreation && stored == null)
            return KeyGenerator.getInstance("AES").run { init(256); generateKey() }.also { stored = it }
        }
    }

    private val keys = TestKeys()
    private val file get() = File(temporary.root, "vivo-authenticator.v1")
    private fun vault() = Vault(temporary.root, keys)
    private fun account(name: String) = Totp.manual("Example", name, "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ")

    @Test fun encryptedRestartAndRemovalClearBothKindsOfSecrets() {
        val secret = account("alice")
        val seed = "0123456789abcdefghijklmnopqrstuv".toByteArray()
        val credential = PqCredential("A".repeat(43), "https://example.org", "alice", ByteArray(1952) { 42 }, seed)
        val expectedSeed = seed.copyOf()
        val expectedSecret = secret.secret.copyOf()
        vault().open().use { session ->
            session.addAccount(secret)
            session.addCredential(credential)
        }
        assertTrue(secret.secret.all { it == 0.toByte() })
        assertTrue(seed.all { it == 0.toByte() })
        val disk = file.readText(Charsets.ISO_8859_1)
        for (field in listOf(String(expectedSecret), String(expectedSeed), "alice", "example.org")) {
            assertFalse(disk.contains(field))
        }
        val reopened = vault().open()
        val reloadedAccount = reopened.accounts.single()
        val reloadedKey = reopened.credentials.single()
        assertArrayEquals(expectedSecret, reloadedAccount.secret)
        assertArrayEquals(expectedSeed, reloadedKey.privateKey)
        reopened.removeCredential(reloadedKey.id)
        reopened.removeAccount(reloadedAccount.id)
        assertTrue(reloadedKey.privateKey.all { it == 0.toByte() })
        assertTrue(reloadedAccount.secret.all { it == 0.toByte() })
        reopened.close()
        assertThrows(IllegalStateException::class.java) { reopened.accounts }
        vault().open().use { assertTrue(it.accounts.isEmpty() && it.credentials.isEmpty()) }
    }

    @Test fun revisionsRejectStaleWritersAndEachCommitUsesFreshNonce() {
        val vault = vault()
        vault.open().use { first ->
            vault.open().use { stale ->
                val empty = file.readBytes()
                val a = account("alice")
                first.addAccount(a)
                val saved = file.readBytes()
                assertThrows(IllegalStateException::class.java) { stale.addAccount(account("uncommitted")) }
                assertArrayEquals(saved, file.readBytes())
                assertTrue(stale.accounts.isEmpty())
                first.removeAccount(a.id)
                assertFalse(empty.sliceArray(5 until 17).contentEquals(file.readBytes().sliceArray(5 until 17)))
            }
        }
    }

    @Test fun tamperingMissingKeyAndMissingVaultPreserveEvidence() {
        vault().open().use { it.addAccount(account("alice")) }
        val good = file.readBytes()
        for (offset in listOf(0, 5, good.lastIndex)) {
            val damaged = good.clone().apply { this[offset] = (this[offset].toInt() xor 1).toByte() }
            file.writeBytes(damaged)
            assertThrows(Exception::class.java) { vault().open() }
            assertArrayEquals(damaged, file.readBytes())
        }
        file.writeBytes(good)
        val originalKey = keys.stored
        keys.stored = null
        assertThrows(IllegalStateException::class.java) { vault().open() }
        assertArrayEquals(good, file.readBytes())
        keys.create()
        assertThrows(AEADBadTagException::class.java) { vault().open() }
        keys.stored = originalKey
        vault().open().use { assertEquals("alice", it.accounts.single().account) }
        assertTrue(file.delete())
        assertThrows(IllegalStateException::class.java) { vault().open() }
        assertFalse(file.exists())
    }

    @Test fun retryAfterInterruptedInitializationAndFailedCommit() {
        keys.failCreation = true
        assertThrows(IllegalStateException::class.java) { vault().open() }
        assertFalse(file.exists())
        keys.failCreation = false
        vault().open().use { session ->
            val lastGood = file.readBytes()
            val key = keys.stored
            keys.stored = null
            assertThrows(IllegalStateException::class.java) { session.addAccount(account("alice")) }
            assertArrayEquals(lastGood, file.readBytes())
            assertTrue(session.accounts.isEmpty())
            keys.stored = key
            session.addAccount(account("alice"))
        }
        vault().open().use { assertEquals(1, it.accounts.size) }
    }

    @Test fun exactTotpDuplicatesAndSecondPqBindingCannotOverwriteTheFirstEnrollment() {
        vault().open().use { session ->
            session.addAccount(account("alice"))
            val credential = PqCredential("A".repeat(43), "https://example.org", "alice", ByteArray(1952), ByteArray(32))
            session.addCredential(credential)
            val saved = file.readBytes()
            val repeated = account("alice")
            assertThrows(DuplicateEnrollmentException::class.java) { session.addAccount(repeated) }
            val repeatedPq = PqCredential("B".repeat(43), credential.origin, credential.account, ByteArray(1952), ByteArray(32))
            assertThrows(DuplicateEnrollmentException::class.java) { session.addCredential(repeatedPq) }
            assertArrayEquals(saved, file.readBytes())
            session.addAccount(Totp.manual("Example", "alice", "jbswy3dpehpk3pxp"))
        }
        vault().open().use { assertEquals(2, it.accounts.size); assertEquals(1, it.credentials.size) }
    }
}
