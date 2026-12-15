# Vivo Authenticator for Android

Vivo Authenticator generates time-based verification codes offline on Android 9 and later. The Vivo world, chat agents and WebView have separate app storage. The authenticator has no internet permission.

## Add your first account

1. Set a screen lock on your phone. Install the Authenticator APK and open **Vivo Authenticator**.
2. At the service you want to protect, open its two-step verification settings and choose **Authenticator app**. Save the service's recovery codes somewhere you can reach if you lose your phone.
3. Unlock Vivo Authenticator with the device credential. Add an account by scanning the service's setup QR or by entering its setup key. A standard `otpauth://totp/` setup link also works. Enter setup secrets only inside the authenticator.
4. Enter the current code back at the service to finish enrollment. Use automatic date and time on the phone. Keep your existing sign-in method until the service accepts a code from Vivo.

Most accounts use six digits and a 30-second period. The app also supports eight digits and the SHA-256 and SHA-512 HMAC variants when provisioned. Microsoft or Google accounts can use this flow wherever they offer a standard authenticator setup. Microsoft's proprietary push and number-matching prompts require the provider's own integration.

## Storage and recovery

Android Keystore protects the AES-256-GCM key used to encrypt the vault. Device authentication gates use of this key. The vault contains setup secrets, account labels and any ML-DSA signing seeds. The app locks when it goes into the background, after two minutes of inactivity, or after nine minutes of continuous use. Android backup and device transfer are disabled for this app.

Uninstalling the authenticator, clearing its storage, or losing access to its device key can make the enrolled credentials unrecoverable. Use each service's recovery codes or another previously registered factor to enroll a new phone. For a custom service using a Vivo signing credential, use the service operator's recovery process to replace the registered public key.

## Post-quantum signatures

The optional signing flow uses ML-DSA-65, standardized in NIST FIPS 204. Create a service credential for an exact HTTPS origin and account, then give the service operator the public enrollment file through a trusted channel. For a sign-in, check that the six digits on your phone match those displayed by the service. Confirm the origin and account, then sign the challenge and return the signed response. The verifier requires the full signature. Production services must integrate enrollment, session binding, verification and account recovery in their own sign-in flow. [Reference verifier](verifier/) · [FIPS 204](https://csrc.nist.gov/pubs/fips/204/final)

Post-quantum protection applies to the challenge signature. Ordinary TOTP codes and manually relayed challenges can still be phished. Device compromise, enrollment mistakes, recovery and the security of the service itself also affect an account. This preview has had no independent security audit.

## Build

From `services/vivo/android-companion`, use JDK 17, Gradle 8.11.1, Android SDK Platform 35 and Build Tools 35.0.0.

```sh
gradle :authenticator:testDebugUnitTest :authenticator:assembleDebug
```

The APK is at `authenticator/build/outputs/apk/debug/authenticator-debug.apk`. The companion's launcher checks the Authenticator package name and signing certificate. Android also opens the authenticator directly from its own launcher icon. Android app updates must be signed with a compatible certificate. Keep a stable signing key for releases that will hold real credentials.

## Run the checks

The full verifier suite needs Python 3 and OpenSSL 3.5 or later. Set the verifier path to include the Kotlin-to-OpenSSL interoperability test in the Gradle run.

```sh
export VIVO_PQ_VERIFIER="$PWD/authenticator/verifier/vivo_pq.py"
gradle :authenticator:testDebugUnitTest :authenticator:lintRelease
python3 -m unittest discover -v -s authenticator/verifier
```

The connected Android tests include a credential lifecycle test that creates and modifies a disposable vault. That test requires a fresh AOSP emulator configured with the fixture PIN specified in `AuthenticatorDeviceTest.kt` and the instrumentation argument `disposableVivoAvd=true`.

## Vivo Studio layout

[View phone and wide-screen captures from the emulator](verification/README.md)

**Codes** shows the current time-based codes and the remaining lifetime of each. **Approvals** manages ML-DSA-65 credentials and opens the challenge review. The six-digit comparison is a human check. The service still has to verify the complete signed response for the correct login. **Lock** closes either tab and discards the session. On screens at least 720 dp wide the vault illustration sits beside the controls.

## Disposable emulator checks

Use an isolated test AVD with the test PIN, empty Authenticator storage and no real accounts. Build and install the matching debug and instrumentation packages on this AVD only. Never clear or reuse a personal vault for these tests. Select the emulator explicitly with ANDROID_SERIAL. The lifecycle and QR tests each need a separate clean installation. The QR test uses the public RFC test key and a fictional account. Start that AVD with the rear camera set to `-camera-back imagefile:/absolute/path/to/authenticator/verification/qr-fixture.png` and grant the app camera access in its test settings.

```sh
runner=com.matumbo.vivo.authenticator.test/androidx.test.runner.AndroidJUnitRunner
suite=com.matumbo.vivo.authenticator.AuthenticatorDeviceTest
# First fresh test instance
adb shell am instrument -w -e disposableVivoAvd true -e studioEvidence true \
  -e class "$suite#deviceCredentialProtectsEnrollmentSigningAndRecovery" "$runner"
# Separate fresh QR test instance
adb shell am instrument -w -e disposableVivoAvd true -e studioEvidence true -e studioQr true \
  -e class "$suite#scanSyntheticCameraAndCompareSixDigits" "$runner"
```

The optional studioEvidence argument renders the app view into the test installation’s private cache/studio directory. It excludes system dialogs, camera previews and editable fields. The instrumentation checks FLAG_SECURE at every capture. The production app has no screenshot path.
