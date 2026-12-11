import concurrent.futures
from contextlib import closing
import hashlib
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch

import vivo_pq as rp


class RelyingPartyTest(unittest.TestCase):
    origin = "https://login.example.test"
    account = "alice"

    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.folder = Path(temp.name)
        self.db_path = self.folder / "state.sqlite"
        self.db = rp.open_store(self.db_path)
        self.addCleanup(self.db.close)
        self.enrollment = self.make_enrollment(self.account, "test.key")
        rp.enroll(self.db, self.origin, self.account, self.enrollment)

    def make_enrollment(self, account, key_file):
        self.openssl("genpkey", "-algorithm", "ML-DSA-65", "-out", key_file)
        spki = self.openssl("pkey", "-in", key_file, "-pubout", "-outform", "DER")
        self.assertTrue(spki.startswith(rp.SPKI_HEADER))
        public = spki[len(rp.SPKI_HEADER):]
        self.assertEqual(len(public), rp.PUBLIC_BYTES)
        kid = rp.encode(hashlib.sha256(public).digest())
        return "|".join(("VIVO-PQ1.ENROLL", self.origin, account, kid, rp.encode(public)))

    def openssl(self, *args):
        return subprocess.run(["openssl", *args], cwd=self.folder, check=True, capture_output=True,
                              timeout=10).stdout

    def issue(self):
        return rp.challenge(self.db, self.origin, self.account)

    def sign(self, challenge, key_file="test.key"):
        (self.folder / "login").write_bytes(challenge.encode("ascii"))
        sig = self.openssl("pkeyutl", "-sign", "-rawin", "-inkey", key_file, "-in", "login")
        return "|".join(("VIVO-PQ1.PROOF", challenge.split("|")[4], rp.encode(sig)))

    def verify(self, challenge, proof):
        return rp.verify(self.db, self.origin, self.account, challenge, proof)

    def test_consumes_only_valid_proof_for_the_expected_login(self):
        first, second = self.issue(), self.issue()
        proof = self.sign(first)
        with self.assertRaises(ValueError):
            self.verify(second, proof)
        for origin, account in ((self.origin, "Alice"), ("https://other.example.test", self.account)):
            with self.assertRaises(ValueError):
                rp.verify(self.db, origin, account, first, proof)
        wrong_signature = self.sign(first.replace(self.account, "Alice"))
        with self.assertRaisesRegex(ValueError, "verification failed"):
            self.verify(first, wrong_signature)
        self.assertIn("Verified", self.verify(first, proof))
        with self.assertRaises(ValueError):
            self.verify(first, proof)
        self.assertIn("Verified", self.verify(second, self.sign(second)))

    def test_expiry_and_future(self):
        challenge = self.issue()
        issued, expires = map(int, challenge.split("|")[-2:])
        self.assertEqual(120, expires - issued)
        proof = self.sign(challenge)
        for moment in (issued - 1, expires, expires + 1):
            with patch.object(rp, "now", return_value=moment), self.assertRaises(ValueError):
                self.verify(challenge, proof)

    def test_concurrent_consumption(self):
        challenge = self.issue()
        proof = self.sign(challenge)

        def attempt():
            with closing(rp.open_store(self.db_path)) as db:
                try:
                    rp.verify(db, self.origin, self.account, challenge, proof)
                    return True
                except ValueError:
                    return False

        with concurrent.futures.ThreadPoolExecutor(max_workers=2) as pool:
            results = [pool.submit(attempt) for _ in range(2)]
            self.assertEqual([False, True], sorted(item.result() for item in results))

    def test_enrollment_binding_and_replacement(self):
        receipt = rp.enroll(self.db, self.origin, self.account, self.enrollment)
        self.assertEqual(["Enrolled alice at https://login.example.test", "SHA-256 public key fingerprint",
                          self.enrollment.split("|")[3]], receipt.splitlines())
        with self.assertRaises(ValueError):
            rp.enroll(self.db, self.origin, "another", self.enrollment)
        with self.assertRaises(ValueError):
            rp.enroll(self.db, self.origin, "another", self.enrollment.replace("|alice|", "|another|"))
        another = b"x" * rp.PUBLIC_BYTES
        alternate = "|".join(("VIVO-PQ1.ENROLL", self.origin, self.account,
                              rp.encode(hashlib.sha256(another).digest()), rp.encode(another)))
        with self.assertRaises(ValueError):
            rp.enroll(self.db, self.origin, self.account, alternate)

    def test_revoke_exact_key_and_replace(self):
        old_id = self.enrollment.split("|")[3]
        old_logins = [self.issue(), self.issue()]
        old_proofs = [self.sign(login) for login in old_logins]

        other = self.make_enrollment("bob", "bob.key")
        rp.enroll(self.db, self.origin, "bob", other)
        other_login = rp.challenge(self.db, self.origin, "bob")
        other_proof = self.sign(other_login, "bob.key")
        for origin, account, kid in ((self.origin, "bob", old_id), ("https://other.test", self.account, old_id),
                                     (self.origin, self.account, other.split("|")[3])):
            with self.assertRaisesRegex(ValueError, "No current registration"):
                rp.revoke(self.db, origin, account, kid)

        command = [sys.executable, rp.__file__, "--db", str(self.db_path), "revoke", self.origin,
                   self.account, "--fingerprint=" + old_id]
        receipt = subprocess.run(command, check=True, capture_output=True, text=True, timeout=10)
        self.assertIn(old_id, receipt.stdout)
        with self.assertRaisesRegex(ValueError, "Unknown registration"):
            self.issue()

        replacement = self.make_enrollment(self.account, "replacement.key")
        rp.enroll(self.db, self.origin, self.account, replacement)
        with self.assertRaisesRegex(ValueError, "No current registration"):
            rp.revoke(self.db, self.origin, self.account, old_id)
        for login, proof in zip(old_logins, old_proofs):
            with self.assertRaisesRegex(ValueError, "Unknown, consumed, or mismatched"):
                self.verify(login, proof)
        login = self.issue()
        self.assertIn("Verified", self.verify(login, self.sign(login, "replacement.key")))
        self.assertIn("Verified", rp.verify(self.db, self.origin, "bob", other_login, other_proof))

    def test_malformed_input(self):
        for origin in ("http://login.test", "https://evil.test@host.test", "https://host.test:443",
                       "https://host.test:0001", "https://host.test/", "https://host.TEST", "https://test.."):
            with self.assertRaises(ValueError):
                rp.validate_binding(origin, self.account)
        with self.assertRaises(ValueError):
            rp.decode("A" * 42 + "B", 32)
        for text in ("", self.enrollment + "=", self.enrollment + "|x", self.enrollment + "\n\n", "A" * 7000):
            with self.assertRaises(ValueError):
                rp.enroll(self.db, self.origin, self.account, text)


if __name__ == "__main__":
    unittest.main()
