package com.matumbo.vivo.authenticator

import android.content.Context
import android.os.Build
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import java.io.ByteArrayInputStream
import java.io.ByteArrayOutputStream
import java.io.Closeable
import java.io.DataInputStream
import java.io.DataOutputStream
import java.io.File
import java.io.FileOutputStream
import java.nio.channels.FileChannel
import java.nio.file.Files
import java.nio.file.StandardCopyOption
import java.nio.file.StandardOpenOption
import java.security.KeyStore
import java.security.MessageDigest
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

class PqCredential(
    val id: String, val origin: String, val account: String, val publicKey: ByteArray, val privateKey: ByteArray
)

class DuplicateEnrollmentException(message: String) : IllegalArgumentException(message)

internal data class VaultContents(
    val accounts: List<TotpAccount> = emptyList(),
    val credentials: List<PqCredential> = emptyList()
) {
    fun clear() {
        accounts.forEach { it.secret.fill(0) }
        credentials.forEach { it.privateKey.fill(0) }
    }
}

internal interface VaultKeys {
    fun existing(): SecretKey?
    fun create(): SecretKey
}

private class DeviceVaultKeys : VaultKeys {
    private val alias = "vivo.authenticator.vault.v1"

    override fun existing(): SecretKey? {
        val store = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
        if (!store.containsAlias(alias)) return null
        return checkNotNull(store.getKey(alias, null) as? SecretKey) { "Vault key unavailable" }
    }

    @Suppress("DEPRECATION")
    override fun create(): SecretKey {
        val spec = KeyGenParameterSpec.Builder(alias, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
            .setKeySize(256)
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
            .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
            .setRandomizedEncryptionRequired(true)
            .setUserAuthenticationRequired(true)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            spec.setUserAuthenticationParameters(Vault.AUTH_VALIDITY_SECONDS, KeyProperties.AUTH_DEVICE_CREDENTIAL)
        } else {
            // API 28-29 provide the validity interval API. The UI requires a Keyguard credential confirmation.
            spec.setUserAuthenticationValidityDurationSeconds(Vault.AUTH_VALIDITY_SECONDS)
        }
        return KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore").run {
            init(spec.build())
            generateKey()
        }
    }
}

private const val MAX_RECORDS = 512
private const val MAX_VAULT_BYTES = 4 * 1024 * 1024
private const val IV_LENGTH = 12
private val header = byteArrayOf(0x56, 0x49, 0x56, 0x4f, 1)

private fun validateCredential(credential: PqCredential) {
    require(credential.id.length == 43 && credential.origin.length in 1..267 && credential.account.length in 1..128 &&
        credential.publicKey.size == 1952 && credential.privateKey.size == 32) { "Invalid ML-DSA-65 credential" }
}

private class SensitiveOutput : ByteArrayOutputStream() {
    override fun write(value: Int) {
        val previous = buf
        super.write(value)
        if (buf !== previous) previous.fill(0)
    }

    override fun write(bytes: ByteArray, offset: Int, length: Int) {
        val previous = buf
        super.write(bytes, offset, length)
        if (buf !== previous) previous.fill(0)
    }

    fun clear() { buf.fill(0) }
}

private fun encode(contents: VaultContents): ByteArray {
    require(contents.accounts.size + contents.credentials.size <= MAX_RECORDS) { "The vault is full" }
    val buffer = SensitiveOutput()
    try {
        DataOutputStream(buffer).use { out ->
            out.writeInt(contents.accounts.size)
            for (account in contents.accounts) {
                Totp.validate(account)
                out.writeUTF(account.id)
                out.writeUTF(account.issuer)
                out.writeUTF(account.account)
                out.writeUTF(account.algorithm)
                out.writeInt(account.digits)
                out.writeInt(account.period)
                out.writeInt(account.secret.size)
                out.write(account.secret)
            }
            out.writeInt(contents.credentials.size)
            for (credential in contents.credentials) {
                validateCredential(credential)
                out.writeUTF(credential.id)
                out.writeUTF(credential.origin)
                out.writeUTF(credential.account)
                out.write(credential.publicKey)
                out.write(credential.privateKey)
            }
        }
        return buffer.toByteArray()
    } finally {
        buffer.clear()
    }
}

private fun decode(bytes: ByteArray): VaultContents {
    val accounts = mutableListOf<TotpAccount>()
    val credentials = mutableListOf<PqCredential>()
    val contents = VaultContents(accounts, credentials)
    try {
        DataInputStream(ByteArrayInputStream(bytes)).use { input ->
            val n = input.readInt()
            require(n in 0..MAX_RECORDS) { "Invalid vault record count" }
            repeat(n) {
                val id = input.readUTF()
                val issuer = input.readUTF()
                val account = input.readUTF()
                val algorithm = input.readUTF()
                val digits = input.readInt()
                val period = input.readInt()
                val size = input.readInt()
                require(size in 10..128) { "Invalid vault secret length" }
                val record = TotpAccount(id, issuer, account, ByteArray(size), algorithm, digits, period)
                accounts.add(record)
                input.readFully(record.secret)
                Totp.validate(record)
            }
            val m = input.readInt()
            require(m in 0..(MAX_RECORDS - n)) { "Invalid vault record count" }
            repeat(m) {
                val record = PqCredential(input.readUTF(), input.readUTF(), input.readUTF(), ByteArray(1952), ByteArray(32))
                credentials.add(record)
                input.readFully(record.publicKey)
                input.readFully(record.privateKey)
                validateCredential(record)
            }
            require(input.read() == -1 && accounts.distinctBy { it.id }.size == n && credentials.distinctBy { it.id }.size == m) {
                "Invalid vault contents"
            }
        }
        return contents
    } catch (e: Exception) {
        contents.clear()
        throw e
    }
}

/** All processes serialize initialization and compare-and-replace under the same app-private file lock. */
class Vault internal constructor(private val directory: File, private val keys: VaultKeys) {
    constructor(context: Context) : this(context.applicationContext.noBackupFilesDir, DeviceVaultKeys())

    private val file = File(directory, "vivo-authenticator.v1")
    private val initializing = File(directory, "vivo-authenticator.initializing")
    private val lock = File(directory, "vivo-authenticator.lock")

    private fun <T> locked(block: () -> T): T = synchronized(processLock) {
        FileChannel.open(lock.toPath(), StandardOpenOption.CREATE, StandardOpenOption.WRITE).use { channel ->
            channel.lock().use { block() }
        }
    }

    fun open(): VaultSession = locked {
        val existing = keys.existing()
        if (Files.notExists(file.toPath())) {
            // A crash between key generation and first commit may leave this marker. It is removed after commit.
            if (Files.notExists(initializing.toPath())) {
                check(existing == null) { "Vault file is missing" }
                Files.createFile(initializing.toPath())
            }
            val empty = VaultContents()
            val revision = persist(empty, existing ?: keys.create())
            Files.deleteIfExists(initializing.toPath())
            VaultSession(this, empty, revision)
        } else {
            val key = checkNotNull(existing) { "Vault key unavailable" }
            val envelope = readEnvelope()
            require(envelope.size >= header.size + IV_LENGTH + 16 && header.indices.all { header[it] == envelope[it] }) {
                "Unsupported vault file"
            }
            val cipher = Cipher.getInstance("AES/GCM/NoPadding")
            cipher.init(Cipher.DECRYPT_MODE, key, GCMParameterSpec(128, envelope, header.size, IV_LENGTH))
            cipher.updateAAD(header)
            val offset = header.size + IV_LENGTH
            val plaintext = cipher.doFinal(envelope, offset, envelope.size - offset)
            try {
                Files.deleteIfExists(initializing.toPath())
                VaultSession(this, decode(plaintext), hash(envelope))
            } finally {
                plaintext.fill(0)
            }
        }
    }

    internal fun replace(contents: VaultContents, revision: ByteArray): ByteArray = locked {
        check(hash(readEnvelope()).contentEquals(revision)) { "Vault has changed. Unlock again." }
        persist(contents, checkNotNull(keys.existing()) { "Vault key unavailable" })
    }

    private fun readEnvelope(): ByteArray {
        val size = Files.size(file.toPath())
        require(size in 1..MAX_VAULT_BYTES.toLong()) { "Invalid vault file length" }
        return Files.readAllBytes(file.toPath())
    }

    private fun persist(contents: VaultContents, key: SecretKey): ByteArray {
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.ENCRYPT_MODE, key)
        val iv = cipher.iv
        check(iv.size == IV_LENGTH) { "Unexpected GCM nonce length" }
        cipher.updateAAD(header)
        val plaintext = encode(contents)
        val ciphertext = try { cipher.doFinal(plaintext) } finally { plaintext.fill(0) }
        val envelope = header + iv + ciphertext
        check(envelope.size <= MAX_VAULT_BYTES) { "Vault is too large" }
        val next = File(directory, "vivo-authenticator.next")
        try {
            FileOutputStream(next).use { stream ->
                stream.write(envelope)
                stream.fd.sync()
            }
            Files.move(next.toPath(), file.toPath(), StandardCopyOption.ATOMIC_MOVE, StandardCopyOption.REPLACE_EXISTING)
        } finally {
            Files.deleteIfExists(next.toPath())
        }
        return hash(envelope)
    }

    private fun hash(bytes: ByteArray): ByteArray = MessageDigest.getInstance("SHA-256").digest(bytes)

    companion object {
        const val AUTH_VALIDITY_SECONDS = 600
        private val processLock = Any()
    }
}

/** A successful add transfers the secret byte arrays to the session. Close on background or timeout. */
class VaultSession internal constructor(
    private val vault: Vault, private var contents: VaultContents, private var revision: ByteArray
) : Closeable {
    private var closed = false

    val accounts: List<TotpAccount>
        @Synchronized get() {
            ensureOpen()
            return contents.accounts.toList()
        }
    val credentials: List<PqCredential>
        @Synchronized get() {
            ensureOpen()
            return contents.credentials.toList()
        }

    @Synchronized fun addAccount(account: TotpAccount) {
        ensureOpen()
        if (contents.accounts.any {
            it.id == account.id || (
                it.issuer == account.issuer && it.account == account.account && it.algorithm == account.algorithm &&
                it.digits == account.digits && it.period == account.period && MessageDigest.isEqual(it.secret, account.secret)
            )
        }) throw DuplicateEnrollmentException("This account and setup key are already enrolled.")
        update(contents.copy(accounts = contents.accounts + account))
    }

    @Synchronized fun addCredential(credential: PqCredential) {
        ensureOpen()
        if (contents.credentials.any { it.id == credential.id || (it.origin == credential.origin && it.account == credential.account) }) {
            throw DuplicateEnrollmentException("A credential already exists for this account or key.")
        }
        update(contents.copy(credentials = contents.credentials + credential))
    }

    @Synchronized fun removeAccount(id: String) {
        ensureOpen()
        val account = requireNotNull(contents.accounts.find { it.id == id }) { "Unknown account" }
        update(contents.copy(accounts = contents.accounts - account))
        account.secret.fill(0)
    }

    @Synchronized fun removeCredential(id: String) {
        ensureOpen()
        val credential = requireNotNull(contents.credentials.find { it.id == id }) { "Unknown credential" }
        update(contents.copy(credentials = contents.credentials - credential))
        credential.privateKey.fill(0)
    }

    private fun ensureOpen() = check(!closed) { "Vault is locked" }

    private fun update(next: VaultContents) {
        revision = vault.replace(next, revision)
        contents = next
    }

    @Synchronized override fun close() {
        contents.clear()
        contents = VaultContents()
        closed = true
    }
}
