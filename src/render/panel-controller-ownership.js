/** Native controllers keep their own focus, visibility and close lifecycle. */
export function isControllerOwnedPanel(element) {
  for (let owner = element; owner; owner = owner.parentElement ?? owner.parentNode) {
    const kind = owner.getAttribute?.('data-controller-owned');
    if (kind === 'tracking' || kind === 'voice' || kind === 'reality-inspector') return true;
  }
  return false;
}
