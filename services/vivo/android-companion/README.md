# Vivo Android Companion

The Companion opens the canonical GitHub Pages Vivo app in an Android WebView. After that canonical page loads, it imports the additive `phone/bootstrap.mjs` stage into the page. It adds an explicit capability broker, local multi-hand tracker, and permission-gated tools without shipping an alternate world renderer.

## Build

Requirements: JDK 17, Android SDK Platform 35, Gradle 8.11.1.

```sh
gradle testDebugUnitTest assembleDebug
```

The debug APK is written under `app/build/outputs/apk/debug/`. The app loads `https://carltheghost.github.io/matumbo-living-reality-demo/services/vivo/web/`; change the source constant only when the canonical Pages URL changes.

## Vivo Authenticator

Install the companion's separate Authenticator APK to generate verification codes offline. Open **Vivo Authenticator** from Android, or tap **Authenticator** in the companion when both APKs share a signing certificate. The authenticator has its own Android app identity and encrypted storage. [Setup, recovery and post-quantum sign-in](authenticator/README.md)

The companion requires full-screen mode for agent taps and swipes so that their screen coordinates cannot land in a neighboring app.

## Permissions and privacy

No capability is granted by default. Select capabilities in the app, then satisfy Android runtime and device gates. The optional AccessibilityService requires a second explicit in-app enable switch and Android's Accessibility settings switch. The app's kill-switch immediately stops agent actions and hides those tools.

Camera frames remain in WebView memory and the phone-owned local Worker; up to two hands and all 21 landmarks per hand are tracked, with all five fingers classified. The WebView bridge accepts messages only from the canonical GitHub Pages origin and the top frame. It rejects audio capture requests, local files, and non-HTTPS navigation. Agent action audit records omit all arguments, including typed text, clipboard contents, and document data.

Projection is a system-consent/cast-settings hook only. The app does not capture its display or implement a Cast receiver/session. See `docs/vivo-phone-capability-matrix.md` and `docs/vivo-phone-device-checklist.md` for behavior and device validation requirements.

