package com.matumbo.vivo.authenticator

import android.Manifest
import android.app.KeyguardManager
import android.content.pm.ApplicationInfo
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.graphics.Canvas
import android.os.Build
import android.os.ParcelFileDescriptor
import android.os.SystemClock
import android.security.keystore.KeyInfo
import android.view.View
import android.view.ViewGroup
import android.view.WindowManager
import android.view.accessibility.AccessibilityNodeInfo
import android.widget.Button
import android.widget.EditText
import android.widget.TextView
import androidx.lifecycle.Lifecycle
import androidx.test.core.app.ActivityScenario
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import java.io.File
import java.security.KeyStore
import java.nio.ByteBuffer
import java.util.Locale
import javax.crypto.Mac
import javax.crypto.spec.SecretKeySpec
import java.util.Base64
import javax.crypto.SecretKey
import javax.crypto.SecretKeyFactory
import org.bouncycastle.crypto.params.MLDSAParameters
import org.bouncycastle.crypto.params.MLDSAPublicKeyParameters
import org.bouncycastle.crypto.signers.MLDSASigner
import org.junit.Assert.*
import org.junit.Assume.assumeTrue
import org.junit.Test
import org.junit.runner.RunWith

@RunWith(AndroidJUnit4::class)
class AuthenticatorDeviceTest {
    private val instrumentation get() = InstrumentationRegistry.getInstrumentation()
    private val context get() = instrumentation.targetContext

    @Test fun idleAndAbsoluteDeadlinesCannotBeRevived() {
        val start = 1_000L
        val idle = UnlockWindow(start)
        assertTrue(idle.active(start + 119_999))
        assertFalse(idle.active(start + 120_000))
        idle.interact(start + 120_000)
        assertFalse(idle.active(start + 120_001))

        val active = UnlockWindow(start)
        for (offset in 60_000L..480_000L step 60_000L) active.interact(start + offset)
        assertTrue(active.active(start + 539_999))
        active.interact(start + 539_999)
        assertFalse(active.active(start + 540_000))
    }

    @Test fun launchIsLockedAndOffline() {
        val manifest = context.packageManager.getPackageInfo(context.packageName, PackageManager.GET_PERMISSIONS)
        assertFalse(manifest.requestedPermissions.orEmpty().contains(Manifest.permission.INTERNET))
        assertEquals(0, context.applicationInfo.flags and ApplicationInfo.FLAG_ALLOW_BACKUP)
        ActivityScenario.launch(AuthenticatorActivity::class.java).use { scenario ->
            scenario.onActivity { activity ->
                assertTrue(activity.window.attributes.flags and WindowManager.LayoutParams.FLAG_SECURE != 0)
                assertLocked(activity)
                val secure = context.getSystemService(KeyguardManager::class.java).isDeviceSecure
                assertEquals(secure, activity.textViews().any { it is Button && it.text == "Unlock" })
            }
        }
    }

    /** Separate clean AVD run with verification/qr-fixture.png as the rear camera. */
    @Test fun scanSyntheticCameraAndCompareSixDigits() {
        val args = InstrumentationRegistry.getArguments()
        assumeTrue(args.getString("disposableVivoAvd") == "true" && args.getString("studioQr") == "true")
        assertTrue(Build.HARDWARE in setOf("ranchu", "goldfish"))
        assertTrue(context.getSystemService(KeyguardManager::class.java).isDeviceSecure)
        assertEquals(PackageManager.PERMISSION_GRANTED, context.checkSelfPermission(Manifest.permission.CAMERA))
        assertFalse(File(context.noBackupFilesDir, "vivo-authenticator.v1").exists())
        assertFalse(KeyStore.getInstance("AndroidKeyStore").apply { load(null) }.containsAlias("vivo.authenticator.vault.v1"))

        ActivityScenario.launch(AuthenticatorActivity::class.java).use { scenario ->
            unlock(scenario)
            scenario.onActivity {
                it.click("Add account")
                it.click("Scan QR code")
            }
            waitFor("synthetic camera QR") {
                var decoded = false
                scenario.onActivity { activity ->
                    decoded = activity.textViews().any { it.text == "Review account" }
                }
                decoded
            }
            scenario.onActivity { activity ->
                val labels = activity.textViews().map { it.text.toString() }.toList()
                assertTrue(labels.containsAll(listOf("Google", "qr@example.invalid", "6 digits · 30 seconds · SHA1")))
                activity.click("Save account")
            }
            // RFC 4226 dynamic truncation, independent of the app parser and TOTP implementation.
            waitFor("matching RFC 6238 code") {
                val counter = ByteBuffer.allocate(8).putLong(System.currentTimeMillis() / 30000).array()
                val mac = Mac.getInstance("HmacSHA1")
                mac.init(SecretKeySpec("12345678901234567890".toByteArray(), "HmacSHA1"))
                val digest = mac.doFinal(counter)
                val number = ByteBuffer.wrap(digest).getInt(digest.last().toInt() and 15) and Int.MAX_VALUE
                val six = String.format(Locale.US, "%06d", number % 1_000_000)
                var matches = false
                scenario.onActivity { activity ->
                    matches = activity.textViews().any { it.text == six.take(3) + " " + six.drop(3) }
                }
                matches
            }
            scenario.checkPage("qr-enrolled", "qr@example.invalid")
            scenario.onActivity { it.click("Lock"); assertLocked(it) }
        }
    }

    /** Opt in on a fresh disposable AOSP emulator already configured with the test PIN 467289. */
    @Test fun deviceCredentialProtectsEnrollmentSigningAndRecovery() {
        assumeTrue(InstrumentationRegistry.getArguments().getString("disposableVivoAvd") == "true")
        assertTrue("Run on a disposable AOSP emulator", Build.HARDWARE in setOf("ranchu", "goldfish"))
        assertTrue("Set the AVD test PIN first", context.getSystemService(KeyguardManager::class.java).isDeviceSecure)
        val file = File(context.noBackupFilesDir, "vivo-authenticator.v1")
        val store = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
        val alias = "vivo.authenticator.vault.v1"
        assertFalse("Use an empty installation", file.exists() || store.containsAlias(alias))

        ActivityScenario.launch(AuthenticatorActivity::class.java).use { scenario ->
            scenario.checkPage("locked", "Vivo Authenticator")
            scenario.onActivity { it.click("Unlock") }
            waitForCredentialWindow()
            shell("input keyevent KEYCODE_BACK")
            waitForAppWindow()
            scenario.onActivity { assertLocked(it) }
            unlock(scenario)
            scenario.checkPage("empty", "Authenticator codes")
            scenario.onActivity { it.click("Add account") }
            scenario.checkPage("add-account", "Add account")
            scenario.onActivity { activity ->
                activity.click("Enter setup key")
                activity.field("Service").setText("Vivo RFC fixture")
                activity.field("Account").setText("test@example.invalid")
                activity.field("Setup key").setText("GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ")
                activity.field("Digits").setText("8")
                activity.click("Review account")
                activity.click("Save account")
                assertTrue(activity.textViews().any { it.text == "Vivo RFC fixture" })
                assertTrue(activity.textViews().any { it.text.matches(Regex("[0-9]{4} [0-9]{4}")) })
            }
            scenario.checkPage("codes", "Authenticator codes")
            scenario.onActivity { activity ->
                activity.click("Manage account")
                activity.click("Remove account")
                assertTrue(activity.textViews().any { it.text.contains("recovery code") })
            }
            scenario.checkPage("removal", "Remove from this device?")
            scenario.onActivity { activity ->
                activity.click("Cancel")
                assertTrue(activity.textViews().any { it.text == "Vivo RFC fixture" })
                activity.click("Approvals")
                assertFalse(activity.textViews().any { it.text == "Vivo RFC fixture" })
                activity.click("Codes")
                assertTrue(activity.textViews().any { it.text == "Vivo RFC fixture" })
                activity.click("Approvals")
                activity.click("Create service credential")
                activity.field("HTTPS origin").setText("https://auth.example.invalid")
                activity.field("Account").setText("test@example.invalid")
                activity.click("Create credential")
                assertTrue(activity.textViews().any { it.text == "Export enrollment document" })
            }
            scenario.moveToState(Lifecycle.State.STARTED)
            scenario.moveToState(Lifecycle.State.RESUMED)
            scenario.onActivity { assertLocked(it) }
            scenario.recreate()
            scenario.onActivity { assertLocked(it) }
            unlock(scenario)
            scenario.onActivity { it.click("Approvals") }
            scenario.checkPage("approvals", "Review sign-in challenge")

            val key = store.getKey(alias, null) as SecretKey
            val keyInfo = SecretKeyFactory.getInstance("AES", "AndroidKeyStore")
                .getKeySpec(key, KeyInfo::class.java) as KeyInfo
            assertEquals(256, keyInfo.keySize)
            assertTrue(keyInfo.isUserAuthenticationRequired)
            assertNull(key.encoded)
            val envelope = file.readBytes()
            val encoded = envelope.toString(Charsets.ISO_8859_1)
            assertFalse(encoded.contains("test@example.invalid"))
            assertFalse(encoded.contains("12345678901234567890"))
            val (challenge, publicKey) = Vault(context).open().use { session ->
                assertEquals("94287082", Totp.code(session.accounts.single(), 59))
                val credential = session.credentials.single()
                val publicKey = Base64.getUrlDecoder().decode(PqAuth.enrollment(credential).substringAfterLast('|'))
                val nonce = Base64.getUrlEncoder().withoutPadding().encodeToString(ByteArray(32) { it.toByte() })
                val now = System.currentTimeMillis() / 1000
                val request = "VIVO-PQ1.LOGIN|${credential.origin}|${credential.account}|${credential.id}|$nonce|$now|${now + 120}"
                request to publicKey
            }
            scenario.onActivity { activity ->
                activity.click("Review sign-in challenge")
                activity.field("Challenge from your service").setText(challenge)
                activity.click("Review challenge")
                assertTrue(activity.textViews().any { it.text == "Approve sign-in?" })
                assertTrue(activity.textViews().any { it.text == "https://auth.example.invalid" })
                assertTrue(activity.textViews().any { it.text == "test@example.invalid" })
                val number = PqAuth.parseChallenge(challenge).matchingNumber()
                assertTrue(activity.textViews().any { it.text == number })
            }
            scenario.checkPage("approve", "Approve sign-in?")
            scenario.onActivity { it.click("Numbers match · Sign and export") }
            saveResponseToDownloads()
            waitFor("completed document export") {
                var exported = false
                scenario.onActivity { activity ->
                    val labels = activity.textViews().map { it.text.toString() }.toList()
                    assertFalse("Unable to write approved response", labels.any { it.startsWith("Could not write") || it.startsWith("Export interrupted") })
                    exported = "Document exported." in labels
                    if (exported) assertLocked(activity)
                }
                exported
            }
            val proof = shell("cat /sdcard/Download/vivo-sign-in-response.txt").trim().split('|')
            assertEquals(3, proof.size)
            assertEquals("VIVO-PQ1.PROOF", proof[0])
            assertEquals(challenge.split('|')[4], proof[1])
            val verifier = MLDSASigner()
            verifier.init(false, MLDSAPublicKeyParameters(MLDSAParameters.ml_dsa_65, publicKey))
            val message = challenge.toByteArray(Charsets.US_ASCII)
            verifier.update(message, 0, message.size)
            assertTrue(verifier.verifySignature(Base64.getUrlDecoder().decode(proof[2])))

            // Refresh the real credential grant before exercising the two decryption cases.
            unlock(scenario)
            scenario.onActivity { it.click("Lock"); assertLocked(it) }

            val corrupt = envelope.copyOf().also { it[it.lastIndex] = (it.last().toInt() xor 1).toByte() }
            try {
                file.writeBytes(corrupt)
                assertTrue("Authenticated decryption must reject a modified tag", runCatching { Vault(context).open().close() }.isFailure)
                assertArrayEquals(corrupt, file.readBytes())
            } finally {
                file.writeBytes(envelope)
            }
            Vault(context).open().use { assertEquals(1, it.accounts.size) }
        }
    }

    // Only called after the empty vault and disposable AVD checks above. Keep FLAG_SECURE on.
    // Draw the app's laid-out content only, never system windows, inputs or a camera preview.
    private fun ActivityScenario<AuthenticatorActivity>.checkPage(name: String, expected: String) {
        val capture = InstrumentationRegistry.getArguments().getString("studioEvidence") == "true"
        instrumentation.waitForIdleSync()
        var image: Bitmap? = null
        waitFor("layout of $name") {
            var ready = false
            onActivity { activity ->
                assertTrue(activity.window.attributes.flags and WindowManager.LayoutParams.FLAG_SECURE != 0)
                val content = activity.findViewById<ViewGroup>(android.R.id.content)
                val labels = activity.textViews().toList()
                assertFalse(labels.any { it is EditText })
                assertTrue("Expected $expected", labels.any { it.text == expected })
                ready = content.isLaidOut && !content.isLayoutRequested &&
                    labels.any { it.text == expected && it.isShown && it.width > 0 && it.height > 0 }
                if (ready && capture) {
                    image = Bitmap.createBitmap(content.width, content.height, Bitmap.Config.ARGB_8888)
                        .also { content.draw(Canvas(it)) }
                }
            }
            ready
        }
        image?.let { bitmap ->
            val folder = File(context.cacheDir, "studio")
            check(folder.isDirectory || folder.mkdirs())
            File(folder, "$name.png").outputStream().use {
                check(bitmap.compress(Bitmap.CompressFormat.PNG, 100, it))
            }
            bitmap.recycle()
        }
    }

    private fun assertLocked(activity: AuthenticatorActivity) {
        val text = activity.textViews().map { it.text.toString() }.toList()
        assertTrue("Expected lock screen", "Vivo Authenticator" in text)
        assertFalse("Account name exposed while locked", "test@example.invalid" in text)
        assertFalse("Codes exposed while locked", text.any { it.matches(Regex("[0-9]{3,4} [0-9]{3,4}")) })
        assertFalse("Add account" in text)
    }

    private fun unlock(scenario: ActivityScenario<AuthenticatorActivity>) {
        scenario.onActivity { it.click("Unlock") }
        waitForCredentialWindow()
        // The confirmation activity can acquire window focus before its PIN field accepts input.
        waitFor("focused Android PIN entry") {
            val editor = shell("dumpsys input_method | grep mServedView")
            editor.contains("password_entry") || editor.contains("lockPassword") || editor.contains("pinEntry")
        }
        shell("input keyevent KEYCODE_4 KEYCODE_6 KEYCODE_7 KEYCODE_2 KEYCODE_8 KEYCODE_9 KEYCODE_ENTER")
        waitForAppWindow()
        waitFor("unlocked codes screen after Android verification") {
            var unlocked = false
            scenario.onActivity { activity ->
                // A window may regain focus while Android is still delivering the credential result.
                unlocked = activity.textViews().any { it.text == "Authenticator codes" }
                if (activity.textViews().any { it.text.startsWith("Could not unlock the encrypted vault") }) {
                    val cause = runCatching { Vault(context).open().close() }.exceptionOrNull()
                    fail("Vault open failed after device verification (${cause?.javaClass?.simpleName ?: "retry succeeded"})")
                }
            }
            unlocked
        }
    }

    private fun waitForCredentialWindow() = waitFor("Android credential prompt") {
        val root = instrumentation.uiAutomation.rootInActiveWindow
        val promptLabeled = root?.packageName?.toString() in setOf("com.android.settings", "com.android.systemui") &&
            root?.findAccessibilityNodeInfosByText("Unlock Vivo Authenticator")?.isNotEmpty() == true
        promptLabeled || focusedWindow().let { "com.android.settings/" in it && "ConfirmLockPassword" in it }
    }

    private fun waitForAppWindow() = waitFor("Vivo window") {
        instrumentation.uiAutomation.rootInActiveWindow?.packageName?.toString() == context.packageName ||
            "${context.packageName}/" in focusedWindow()
    }

    private fun focusedWindow() = shell("dumpsys window windows | grep mCurrentFocus")

    private fun saveResponseToDownloads() {
        waitFor("system document save action") {
            val root = instrumentation.uiAutomation.rootInActiveWindow ?: return@waitFor false
            if (root.packageName != "com.android.documentsui") return@waitFor false
            val save = root.findAccessibilityNodeInfosByText("Save").firstOrNull {
                it.text?.toString()?.equals("Save", ignoreCase = true) == true && it.isClickable && it.isEnabled
            }
            save?.performAction(AccessibilityNodeInfo.ACTION_CLICK) == true
        }
    }

    private fun waitFor(label: String, predicate: () -> Boolean) {
        val deadline = SystemClock.elapsedRealtime() + 30_000
        while (!predicate()) {
            if (SystemClock.elapsedRealtime() >= deadline) fail("Timed out waiting for $label")
            SystemClock.sleep(150)
        }
    }

    private fun shell(command: String): String =
        ParcelFileDescriptor.AutoCloseInputStream(instrumentation.uiAutomation.executeShellCommand(command))
            .bufferedReader().use { it.readText() }

    private fun AuthenticatorActivity.textViews() = window.decorView.descendants().filterIsInstance<TextView>()
    private fun AuthenticatorActivity.click(label: String) {
        val button = textViews().filterIsInstance<Button>().single { it.text == label }
        assertTrue("Button '$label' must respond", button.performClick())
    }
    private fun AuthenticatorActivity.field(label: String): EditText {
        val caption = textViews().single { it.text == label && it.labelFor != View.NO_ID }
        return findViewById(caption.labelFor)
    }
    private fun View.descendants(): Sequence<View> = sequence {
        yield(this@descendants)
        if (this@descendants is ViewGroup) for (n in 0 until childCount) yieldAll(getChildAt(n).descendants())
    }
}
