# Vivo Studio on Android

These are app-content captures from the native Android Activity on a disposable emulator. All accounts are fictional. The runner renders the laid-out view after checking that Android’s secure window flag is on. The production app cannot export screenshots. System credential dialogs, input fields and camera previews are excluded.

## Android 11 phone layout

| Locked vault | First use | Add account |
| --- | --- | --- |
| ![Vault with Android unlock](phone/locked.png) | ![Empty codes tab](phone/empty.png) | ![QR scan, setup key and setup link choices](phone/add-account.png) |

| Eight-digit fixture | Recovery warning | Signed approvals |
| --- | --- | --- |
| ![Time-based code with countdown](phone/codes.png) | ![Removal requires a second action](phone/removal.png) | ![Service credentials in the Approvals tab](phone/approvals.png) |

## Two kinds of six-digit numbers

| Authenticator code after a camera scan | Approval for a specific sign-in |
| --- | --- |
| ![Offline TOTP from a synthetic setup QR](phone/qr-enrolled.png) | ![Six-digit comparison for a fictional service](phone/approve.png) |
| The code changes every 30 seconds for this test account. | The service must verify the full signature. |

## Android 11 wide layout

![Wide codes with the Studio vault beside the controls](tablet/codes.png)

[View the wide lock screen](tablet/locked.png)

## Checks

The app build under test is `aeeea06`. The [test instructions](../README.md#disposable-emulator-checks) describe the separate clean installations. A distinct camera test uses the public RFC test secret in the supplied fixture. Never enroll that test secret for an actual account.

- All 15 authenticator and 14 companion JVM checks passed with no skips. The OpenSSL interop test rejects a six-digit number submitted in place of an ML-DSA-65 signature.
- The six verifier tests and eight Android bundle tests passed. A separate comparison against PyOTP 2.9.0 matched all 600 cases across SHA-1, SHA-256, SHA-512, six and eight digits, and five time steps.
- The release build and Android release lint passed with no lint issues.
- Android 9 and 11 verified the offline, locked launch and session deadlines. Both confirmed enrollment, cancellation of account removal, credential creation, Android Keystore protection, signed response verification, lock on pause, tag tampering rejection and recovery of the unmodified vault.
- In a separate Android 11 run, the emulator rear camera presented a synthetic QR to the app scanner. The app reviewed and saved the fixture. Its displayed six digits matched an independent HMAC-SHA1 implementation at device time. Camera permission was pre-granted on this test instance.
- No physical phone, external identity provider or real account was used.
