# Vivo local ML-DSA-65 verifier

Use Python 3 and OpenSSL 3.5 or later with ML-DSA-65 support. This offline CLI demonstrates manual enrollment and login approval with the Vivo Authenticator Android app. Every command takes the expected origin and account from the local operator. The origin is a binding label. The manual exchange cannot authenticate the initiating browser or prevent someone from relaying a fresh challenge and proof.

1. In the unlocked app, create a login key for `https://login.example.test` and account `alice`. Export the public enrollment document, transfer it to the verifier through a trusted channel and save it as `enrollment.txt`. Compare the public key fingerprint on the device with the one printed by the enrollment command. Run this command from the `verifier` directory.

   ```sh
   python3 vivo_pq.py --db local.sqlite enroll https://login.example.test alice < enrollment.txt
   ```

2. Save a fresh challenge for this login attempt and paste the saved line into the app. The verifier displays six digits on the terminal and writes the full challenge to the file.

   ```sh
   python3 vivo_pq.py --db local.sqlite challenge https://login.example.test alice > challenge.txt
   cat challenge.txt
   ```

3. Compare the six digits on your phone and terminal. Check the origin and account. If you initiated the login and all three match, choose **Numbers match · Sign and export**. Transfer the signed response to the verifier as `response.txt` and verify it before the two-minute deadline.

   ```sh
   python3 vivo_pq.py --db local.sqlite verify https://login.example.test alice --challenge-file challenge.txt < response.txt
   ```

Successful verification consumes the challenge in SQLite and prints the account and origin. Replaying the same response exits with an error. Preserve the verifier database between commands and keep it in an operator-controlled directory. Use a shared, accurate clock on the two devices. This CLI provides no network listener, browser session or connection to an existing account provider.

## Lost phone or key replacement

Save the public fingerprint from the enrollment receipt in the operator's account records. After authorizing recovery for the account, use that fingerprint to revoke the old key. Set `old_fingerprint` to the full receipt value.

```sh
python3 vivo_pq.py --db local.sqlite revoke https://login.example.test alice --fingerprint="$old_fingerprint"
```

This local command removes the matching registration and its outstanding login challenges in one transaction. A stale fingerprint fails if a replacement key has already been enrolled. Create a fresh key on the replacement device and repeat the enrollment step. For a real account, its service owns identity verification, recovery authorization and revocation of any active sessions.

## Protocol

Each message is a single ASCII line with fields separated by a literal pipe. The signed message consists of the exact challenge line excluding its line ending. Identifiers, keys and signatures use canonical, unpadded base64url. Version 1 fixes the algorithm to pure FIPS 204 ML-DSA-65 with an empty context. The Android signer uses a fresh randomized signature. The relying party reconstructs the challenge from its own state.

```text
VIVO-PQ1.ENROLL|origin|account|SHA256-public-key|1952-byte-public-key
VIVO-PQ1.LOGIN|origin|account|SHA256-public-key|32-byte-nonce|issued-unix-seconds|expires-unix-seconds
VIVO-PQ1.PROOF|32-byte-nonce|3309-byte-signature
```

The registry permits one public key per origin and account and one binding per key. Repeat enrollment of the same key is idempotent. Account names are case sensitive and use 1–128 ASCII letters, digits, or `@._+-`. Origins use lowercase HTTPS DNS hostnames and an optional non-default port. Verification uses the standard ML-DSA-65 SubjectPublicKeyInfo encoding with OpenSSL. The app stores the private seed in its encrypted vault and loads it into app memory for signing.

The six-digit number is a public comparison aid. Both sides calculate SHA-256 over the exact ASCII challenge, read the first four bytes as an unsigned big-endian integer, reduce modulo one million and pad with leading zeros. Numbers may collide. Authentication always requires a valid signature over the full challenge and the original pending login record.

Run verifier tests with `python3 -m unittest -v test_vivo_pq.py` from this directory. The Android module's `PqAuthTest` exercises parsing, key generation and binding. Its optional host integration test runs the Android Kotlin signer against the local CLI when the verifier path is supplied in `VIVO_PQ_VERIFIER`.
