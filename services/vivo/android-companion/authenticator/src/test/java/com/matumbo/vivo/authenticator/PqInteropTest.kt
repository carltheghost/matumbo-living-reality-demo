package com.matumbo.vivo.authenticator

import java.io.File
import java.nio.file.Files
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotEquals
import org.junit.Assume.assumeNotNull
import org.junit.Test

/** Host-only interoperability check with the independent Python / OpenSSL local verifier. */
class PqInteropTest {
    @Test fun androidSigningCodeVerifiesOnceWithOpenSsl() {
        val verifier = System.getenv("VIVO_PQ_VERIFIER")
        assumeNotNull(verifier)
        val directory = Files.createTempDirectory("vivo-pq-interop").toFile()
        try {
            val origin = "https://login.example.test"
            val account = "Alice"
            val credential = PqAuth.generate(origin, account)
            val expected = File(directory, "expected.txt")

            fun cli(operation: String, input: String = "", success: Boolean = true): String {
                val args = mutableListOf("python3", verifier!!, "--db", File(directory, "db").path,
                    operation, origin, account)
                if (operation == "verify") args.addAll(listOf("--challenge-file", expected.path))
                val process = ProcessBuilder(args).start()
                process.outputStream.bufferedWriter().use { it.write(input) }
                val output = process.inputStream.bufferedReader().use { it.readText() }.trimEnd()
                val diagnostic = process.errorStream.bufferedReader().use { it.readText() }.trimEnd()
                val code = process.waitFor()
                if (success) assertEquals(diagnostic, 0, code) else assertNotEquals(output, 0, code)
                if (operation == "challenge") {
                    val phoneNumber = PqAuth.parseChallenge(output).matchingNumber()
                    assertEquals("Match on your phone  " + phoneNumber, diagnostic)
                }
                return output
            }

            val enrollmentReceipt = cli("enroll", PqAuth.enrollment(credential)).lines()
            assertEquals(listOf("Enrolled $account at $origin", "SHA-256 public key fingerprint", credential.id),
                enrollmentReceipt)
            val challenge = cli("challenge")
            val response = PqAuth.sign(credential, PqAuth.parseChallenge(challenge))
            expected.writeText(cli("challenge"))
            cli("verify", response, success = false)
            expected.writeText(challenge)
            cli("verify", PqAuth.parseChallenge(challenge).matchingNumber(), success = false)
            assertEquals("Verified one login for Alice at https://login.example.test", cli("verify", response))
            cli("verify", response, success = false)
        } finally {
            directory.deleteRecursively()
        }
    }
}
