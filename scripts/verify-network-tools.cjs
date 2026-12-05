// The current native object-owner proof replaces the older surface atlas test.
// Set MATUMBO_PREVIEW_URL to a running loopback preview of this checkout.
import('../tests/browser-conversation-owners.mjs').catch(error => {
  console.error(error);
  process.exitCode = 1;
});
