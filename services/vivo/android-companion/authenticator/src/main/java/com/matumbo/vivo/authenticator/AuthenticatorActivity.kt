package com.matumbo.vivo.authenticator

import android.Manifest
import android.app.Activity
import android.app.KeyguardManager
import android.content.pm.PackageManager
import android.graphics.Typeface
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.view.View
import android.view.WindowManager
import android.view.inputmethod.InputMethodManager
import android.widget.TextView
import android.widget.ProgressBar
import androidx.activity.ComponentActivity
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.contract.ActivityResultContracts
import com.google.zxing.BarcodeFormat
import com.journeyapps.barcodescanner.BarcodeCallback
import com.journeyapps.barcodescanner.DecoratedBarcodeView
import com.journeyapps.barcodescanner.DefaultDecoderFactory
import java.security.GeneralSecurityException
import java.text.DateFormat
import java.util.Date

/** Deadlines use elapsed device time so a wall-clock correction cannot extend an unlock. */
internal class UnlockWindow(private val start: Long) {
    private val idleTimeout = 120_000L
    private val hardDeadline = start + (Vault.AUTH_VALIDITY_SECONDS - 60) * 1000L
    private var lastInteraction = start
    fun remaining(now: Long): Long = minOf(hardDeadline, lastInteraction + idleTimeout) - now
    fun active(now: Long) = now >= start && remaining(now) > 0
    fun interact(now: Long) {
        if (active(now) && now >= lastInteraction) lastInteraction = now
    }
}

class AuthenticatorActivity : ComponentActivity() {
    private lateinit var ui: AuthenticatorViews
    private val keyguard by lazy { getSystemService(KeyguardManager::class.java) }
    private val tick = Handler(Looper.getMainLooper())
    private val expiryTimer = Handler(Looper.getMainLooper())
    private var unlockWindow: UnlockWindow? = null
    private var vault: VaultSession? = null
    private var pendingAccount: TotpAccount? = null
    private var scanner: DecoratedBarcodeView? = null
    private var back: (() -> Unit)? = null
    private var awaitingCredential = false
    private var verifiedAt: Long? = null
    private var pendingPublicExport: String? = null
    private var lockMessage = ""
    private var resumed = false

    private val confirmCredential = registerForActivityResult(ActivityResultContracts.StartActivityForResult()) {
        // A result delivered to a newly created Activity cannot authorize the new instance.
        val requested = awaitingCredential
        awaitingCredential = false
        verifiedAt = if (requested && it.resultCode == Activity.RESULT_OK) SystemClock.elapsedRealtime() else null
        if (verifiedAt == null) lockMessage = "Unlock canceled."
        if (resumed) returnToScreen()
    }

    private val requestCamera = registerForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
        if (vault != null && resumed && granted) scan()
        else {
            lockMessage = if (granted) "Camera access granted. Unlock to scan your QR code."
            else "Camera access was declined. You can enter a setup key or paste a setup link."
            if (resumed && vault == null) locked()
            if (resumed && vault != null) addMenu(lockMessage)
        }
    }

    private val createDocument = registerForActivityResult(ActivityResultContracts.CreateDocument("text/plain")) { uri ->
        val document = pendingPublicExport
        pendingPublicExport = null
        lockMessage = when {
            uri == null -> "Export canceled."
            document == null -> "Export interrupted. Unlock and export again."
            else -> try {
                val stream = contentResolver.openOutputStream(uri, "wt") ?: error("Unavailable document")
                stream.use { it.write(document.toByteArray(Charsets.UTF_8)) }
                "Document exported."
            } catch (_: Exception) {
                "Could not write the document. Unlock and choose another destination."
            }
        }
        if (resumed) returnToScreen()
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        window.addFlags(WindowManager.LayoutParams.FLAG_SECURE)
        super.onCreate(savedInstanceState)
        if (Build.VERSION.SDK_INT >= 30) window.setDecorFitsSystemWindows(false)
        window.setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE)
        ui = AuthenticatorViews(this, ::noteInteraction)
        setContentView(ui.root)
        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                back?.invoke() ?: finish()
            }
        })
        locked()
    }

    override fun onResume() {
        super.onResume()
        resumed = true
        returnToScreen()
    }

    override fun onPause() {
        resumed = false
        lock()
        super.onPause()
    }

    override fun onTopResumedActivityChanged(isTopResumedActivity: Boolean) {
        super.onTopResumedActivityChanged(isTopResumedActivity)
        // On Android 10+ another split-screen window can take focus without pausing this Activity.
        if (!isTopResumedActivity && vault != null) lock()
    }

    private fun returnToScreen() {
        val confirmation = verifiedAt
        if (confirmation != null) {
            verifiedAt = null
            val interval = UnlockWindow(confirmation)
            if (interval.active(SystemClock.elapsedRealtime()) && keyguard.isDeviceSecure && !keyguard.isDeviceLocked) {
                try {
                    vault = Vault(this).open()
                    unlockWindow = interval
                    scheduleExpiry()
                    lockMessage = ""
                    home()
                    return
                } catch (_: Exception) {
                    lockMessage = "Could not unlock the encrypted vault. Check the device lock and try again."
                    lock()
                    return
                }
            }
        }
        if (vault == null) locked()
    }

    override fun onUserInteraction() {
        super.onUserInteraction()
        noteInteraction()
    }

    private fun noteInteraction() {
        val interval = unlockWindow ?: return
        interval.interact(SystemClock.elapsedRealtime())
        scheduleExpiry()
    }

    private fun scheduleExpiry() {
        expiryTimer.removeCallbacksAndMessages(null)
        val interval = unlockWindow ?: return
        expiryTimer.postDelayed({
            if (!interval.active(SystemClock.elapsedRealtime())) expire() else scheduleExpiry()
        }, interval.remaining(SystemClock.elapsedRealtime()).coerceAtLeast(0))
    }

    private fun expire() {
        lockMessage = "Session expired. Unlock to continue."
        lock()
    }

    private fun activeSession(): VaultSession? {
        if (unlockWindow?.active(SystemClock.elapsedRealtime()) != true) {
            expire()
            return null
        }
        return vault
    }

    private fun clearScreen() {
        tick.removeCallbacksAndMessages(null)
        scanner?.pause()
        scanner = null
        pendingAccount?.secret?.fill(0)
        pendingAccount = null
        currentFocus?.let {
            getSystemService(InputMethodManager::class.java).hideSoftInputFromWindow(it.windowToken, 0)
        }
        ui.clear()
    }

    private fun page(title: String, category: String = "Account setup", goBack: (() -> Unit)?) {
        clearScreen()
        back = goBack
        ui.header(title, category, goBack == null) { lockMessage = ""; lock() }
    }

    private fun cancelButton() = ui.button("Cancel") { back?.invoke() }

    private fun lock() {
        verifiedAt = null
        unlockWindow = null
        expiryTimer.removeCallbacksAndMessages(null)
        vault?.close()
        vault = null
        locked()
    }

    private fun locked() {
        page("Vivo Authenticator", "Device vault", null)
        if (lockMessage.isNotEmpty()) ui.note(lockMessage)
        if (keyguard.isDeviceSecure) {
            ui.note("Use your Android screen lock to view offline codes and approve sign-ins.")
            ui.button("Unlock", true) { unlock() }
            ui.policy()
        } else {
            ui.note("Set a PIN, pattern, or password in Android settings to use your authenticator.")
        }
    }

    @Suppress("DEPRECATION")
    private fun unlock() {
        if (!resumed || awaitingCredential) return
        val intent = keyguard.createConfirmDeviceCredentialIntent(
            "Unlock Vivo Authenticator", "Confirm your Android screen lock."
        )
        if (intent == null) {
            lockMessage = "Android could not start device verification."
            locked()
            return
        }
        awaitingCredential = true
        try {
            confirmCredential.launch(intent)
        } catch (_: RuntimeException) {
            awaitingCredential = false
            lockMessage = "Android could not start device verification."
            locked()
        }
    }

    private class CodeRow(val entry: TotpAccount, val code: TextView, val timer: TextView, val bar: ProgressBar) {
        var lastPeriod = Long.MIN_VALUE
    }

    private fun home(message: String = "") {
        val session = activeSession() ?: return
        page("Authenticator codes", "Offline vault") { lock() }
        ui.tabs(false, { home() }, ::approvals)
        if (message.isNotEmpty()) ui.note(message)
        val rows = session.accounts.map { entry ->
            val card = ui.card()
            ui.label(entry.issuer.ifBlank { entry.account }, 18, ui.ink, card, true)
            if (entry.issuer.isNotBlank()) ui.label(entry.account, 15, ui.muted, card)
            val code = ui.label("", 32, ui.accent, card, true).apply { typeface = Typeface.MONOSPACE }
            val row = CodeRow(entry, code, ui.label("", 14, ui.muted, card), ui.timeBar(card, entry.period))
            ui.button("Manage account", parent = card) { manageAccount(entry) }
            row
        }
        if (rows.isEmpty()) ui.note("Add an account using the QR code or setup key from its two-step verification settings.")
        ui.button("Add account", true) { addMenu() }
        if (rows.isNotEmpty()) {
            val refresh = object : Runnable {
                override fun run() {
                    val now = System.currentTimeMillis()
                    val seconds = now / 1000
                    for (row in rows) {
                        val step = seconds / row.entry.period
                        if (step != row.lastPeriod) {
                            val code = Totp.code(row.entry, seconds)
                            val split = code.length / 2
                            row.code.text = getString(R.string.code_groups, code.take(split), code.drop(split))
                            row.lastPeriod = step
                        }
                        val remaining = row.entry.period - (seconds % row.entry.period).toInt()
                        row.timer.text = getString(R.string.remaining_seconds, remaining)
                        row.bar.progress = remaining
                    }
                    tick.postDelayed(this, 1000 - now % 1000)
                }
            }
            refresh.run()
        }
    }

    private fun approvals() {
        val session = activeSession() ?: return
        page("Service credentials", "ML-DSA-65") { home() }
        ui.tabs(true, { home() }, ::approvals)
        if (session.credentials.isEmpty()) {
            ui.note("Create a signing key for a service that supports Vivo approvals. Only the public enrollment document goes to the service.")
        } else {
            ui.button("Review sign-in challenge", true) { enterChallenge() }
        }
        session.credentials.forEach { entry ->
            val card = ui.card()
            ui.label(entry.origin, 17, ui.ink, card, true)
            ui.label(entry.account, 15, ui.muted, card)
            ui.button("Manage credential", parent = card) { manageCredential(entry) }
        }
        ui.button("Create service credential", session.credentials.isEmpty()) { newCredential() }
    }

    private fun addMenu(message: String = "") {
        page("Add account") { home() }
        if (message.isNotEmpty()) ui.note(message)
        ui.note("Open two-step verification in your service’s security settings. Choose an authenticator app, then use one of these methods.")
        ui.button("Scan QR code", true) { requestScan() }
        ui.button("Enter setup key") { manual() }
        ui.button("Paste setup link") { pasteUri() }
        ui.note("Keep the service’s recovery codes somewhere safe outside this device.")
        cancelButton()
    }

    private fun manual() {
        page("Enter setup key") { addMenu() }
        val issuer = ui.input("Service", "Example")
        val account = ui.input("Account", "name@example.com")
        val secret = ui.input("Setup key", sensitive = true, maxLength = 513)
        ui.note("Use the settings supplied by the service. Most use SHA1, six digits and 30 seconds.")
        val algorithm = ui.input("Algorithm", "SHA1, SHA256 or SHA512", maxLength = 8)
        val digits = ui.input("Digits", "6", numeric = true, maxLength = 1)
        val period = ui.input("Period in seconds", "30", numeric = true, maxLength = 5)
        val feedback = feedback()
        ui.button("Review account", true) {
            try {
                reviewAccount(Totp.manual(issuer.text.toString(), account.text.toString(), secret.text.toString(),
                    algorithm.text.toString().ifBlank { "SHA1" }, digits.text.toString().ifBlank { "6" }.toInt(),
                    period.text.toString().ifBlank { "30" }.toInt()))
            } catch (_: IllegalArgumentException) {
                showError(feedback, "Check the account, Base32 setup key, algorithm, digits and period.")
            }
        }
        cancelButton()
    }

    private fun pasteUri() {
        page("Paste setup link") { addMenu() }
        val uri = ui.input("Authenticator setup link", "otpauth://totp/…", sensitive = true, maxLength = 8193)
        val feedback = feedback()
        ui.button("Review account", true) {
            try {
                reviewAccount(Totp.parseUri(uri.text.toString()))
            } catch (_: IllegalArgumentException) {
                showError(feedback, "Enter a valid otpauth TOTP link from your service.")
            }
        }
        cancelButton()
    }

    private fun requestScan() {
        if (checkSelfPermission(Manifest.permission.CAMERA) != PackageManager.PERMISSION_GRANTED) {
            requestCamera.launch(Manifest.permission.CAMERA)
        } else scan()
    }

    private fun scan() {
        page("Scan QR code") { addMenu() }
        ui.note("Point the camera at the setup QR code in your service’s two-step verification settings.")
        val reader = DecoratedBarcodeView(this)
        scanner = reader
        reader.statusView.visibility = View.GONE
        reader.barcodeView.decoderFactory = DefaultDecoderFactory(listOf(BarcodeFormat.QR_CODE))
        ui.custom(reader, 270)
        reader.barcodeView.addStateListener(object : com.journeyapps.barcodescanner.CameraPreview.StateListener {
            override fun previewSized() {}
            override fun previewStarted() {}
            override fun previewStopped() {}
            override fun cameraClosed() {}
            override fun cameraError(error: Exception) {
                if (resumed && scanner === reader) addMenu("Camera unavailable. Enter a setup key or paste a link.")
            }
        })
        reader.decodeSingle(BarcodeCallback { result ->
            if (resumed && scanner === reader) {
                val entry = try { Totp.parseUri(result.text) } catch (_: IllegalArgumentException) { null }
                if (entry == null) addMenu("This QR code does not contain a supported authenticator setup link.")
                else reviewAccount(entry)
            }
        })
        cancelButton()
        reader.resume()
    }

    private fun reviewAccount(entry: TotpAccount) {
        page("Review account") { addMenu() }
        pendingAccount = entry
        if (entry.issuer.isNotEmpty()) ui.label(entry.issuer, 21, ui.ink, bold = true)
        ui.label(entry.account, 17, ui.ink)
        ui.note("${entry.digits} digits · ${entry.period} seconds · ${entry.algorithm}")
        ui.button("Save account", true) {
            val session = activeSession() ?: return@button
            try {
                session.addAccount(entry)
                pendingAccount = null // The vault now owns the seed.
                home("Account added.")
            } catch (_: DuplicateEnrollmentException) {
                addMenu("This account and setup key are already in your authenticator.")
            } catch (_: IllegalArgumentException) {
                addMenu("Could not add this account. Check the account settings or vault capacity.")
            } catch (_: Exception) {
                saveFailed()
            }
        }
        cancelButton()
    }

    private fun manageAccount(entry: TotpAccount) {
        page("Manage account", "Offline vault") { home() }
        ui.label(entry.issuer, 20, ui.ink, bold = true)
        ui.label(entry.account, 17, ui.ink)
        ui.note("${entry.digits} digits · ${entry.period} seconds · ${entry.algorithm}")
        ui.button("Remove account") {
            confirmRemoval("${entry.issuer} ${entry.account}".trim()) { it.removeAccount(entry.id) }
        }
        ui.button("Back") { home() }
    }

    private fun confirmRemoval(name: String, remove: (VaultSession) -> Unit) {
        page("Remove from this device?", "Account recovery") { home() }
        ui.label(name, 18, ui.ink, bold = true)
        ui.note("You may need another sign-in method or a recovery code to access the service.")
        ui.button("Remove from device") {
            val session = activeSession() ?: return@button
            try {
                remove(session)
                home("Removed from this device.")
            } catch (_: Exception) { saveFailed() }
        }
        cancelButton()
    }

    private fun newCredential() {
        page("Create service credential", "ML-DSA-65") { approvals() }
        ui.note("Enter the HTTPS origin and account supplied by the service. After creation, export its public enrollment document.")
        val origin = ui.input("HTTPS origin", "https://login.example.com", maxLength = 268)
        val account = ui.input("Account", "name@example.com", maxLength = 128)
        val feedback = feedback()
        ui.button("Create credential", true) {
            val session = activeSession() ?: return@button
            val credential = try {
                PqAuth.generate(origin.text.toString(), account.text.toString())
            } catch (_: IllegalArgumentException) {
                showError(feedback, "Check the HTTPS origin and account. Use an origin without a path and an account using letters, digits, @, ., _, + or -.")
                return@button
            } catch (_: GeneralSecurityException) {
                showError(feedback, "Could not generate the signing key.")
                return@button
            }
            try {
                session.addCredential(credential)
            } catch (_: DuplicateEnrollmentException) {
                credential.privateKey.fill(0)
                showError(feedback, "This account already has a credential. Open Manage credential to export it.")
                return@button
            } catch (_: IllegalArgumentException) {
                credential.privateKey.fill(0)
                showError(feedback, "Could not add this credential. Check the account settings or vault capacity.")
                return@button
            } catch (_: Exception) {
                credential.privateKey.fill(0)
                saveFailed()
                return@button
            }
            manageCredential(credential)
        }
        cancelButton()
    }

    private fun manageCredential(entry: PqCredential) {
        page("Service credential", "ML-DSA-65") { approvals() }
        ui.label(entry.origin, 20, ui.ink, bold = true)
        ui.label(entry.account, 17, ui.ink)
        ui.label("Public key fingerprint", 15, ui.muted, bold = true)
        ui.label(entry.id, 16, ui.ink).typeface = Typeface.MONOSPACE
        ui.note("Export the public enrollment document and submit it to this service through its authenticated registration process.")
        ui.button("Export enrollment document", true) {
            activeSession() ?: return@button
            exportPublic(PqAuth.enrollment(entry), "vivo-enrollment.txt")
        }
        ui.button("Review sign-in challenge") { enterChallenge() }
        ui.button("Remove credential") {
            confirmRemoval("${entry.origin} · ${entry.account}") { it.removeCredential(entry.id) }
        }
        ui.button("Back") { approvals() }
    }

    private fun enterChallenge() {
        page("Review sign-in challenge", "ML-DSA-65") { approvals() }
        val text = ui.input("Challenge from your service", maxLength = 1025, multiline = true)
        val feedback = feedback()
        ui.button("Review challenge", true) {
            val challenge = try {
                PqAuth.parseChallenge(text.text.toString())
            } catch (_: IllegalArgumentException) {
                showError(feedback, "This challenge is invalid or expired. Request a new challenge from your service.")
                return@button
            }
            val session = activeSession() ?: return@button
            val entry = session.credentials.find {
                it.id == challenge.credentialId && it.origin == challenge.origin && it.account == challenge.account
            }
            if (entry == null) showError(feedback, "No credential on this device matches the service and account.")
            else confirmChallenge(entry, challenge)
        }
        cancelButton()
    }

    private fun confirmChallenge(entry: PqCredential, challenge: PqChallenge) {
        page("Approve sign-in?", "ML-DSA-65") { approvals() }
        ui.note("Check that these six digits match the sign-in you started. Cancel if the number, service or account differs.")
        ui.label(challenge.matchingNumber(), 36, ui.accent, ui.card(), true).typeface = Typeface.MONOSPACE
        ui.label("Service", 15, ui.muted, bold = true)
        ui.label(challenge.origin, 21, ui.ink, bold = true)
        ui.label("Account", 15, ui.muted, bold = true)
        ui.label(challenge.account, 19, ui.ink)
        val expiry = DateFormat.getDateTimeInstance(DateFormat.SHORT, DateFormat.MEDIUM)
            .format(Date(challenge.expiresAt * 1000))
        ui.note("Expires $expiry")
        val feedback = feedback()
        ui.button("Numbers match · Sign and export", true) {
            activeSession() ?: return@button
            try {
                exportPublic(PqAuth.sign(entry, challenge), "vivo-sign-in-response.txt")
            } catch (_: IllegalArgumentException) {
                showError(feedback, "This challenge is no longer valid. Request a new challenge.")
            } catch (_: GeneralSecurityException) {
                showError(feedback, "Could not sign this challenge.")
            }
        }
        cancelButton()
    }

    private fun exportPublic(document: String, filename: String) {
        // Only a public enrollment document or an approved, short-lived signed response crosses into SAF.
        pendingPublicExport = document
        lockMessage = ""
        lock()
        try {
            createDocument.launch(filename)
        } catch (_: RuntimeException) {
            pendingPublicExport = null
            lockMessage = "Android could not open a document destination."
            locked()
        }
    }

    private fun feedback(): TextView = ui.note("").apply {
        visibility = View.GONE
        accessibilityLiveRegion = View.ACCESSIBILITY_LIVE_REGION_POLITE
    }

    private fun showError(field: TextView, message: String) {
        field.text = message
        field.visibility = View.VISIBLE
    }

    private fun saveFailed() {
        lockMessage = "Could not save the change. Unlock again and retry."
        lock()
    }
}
