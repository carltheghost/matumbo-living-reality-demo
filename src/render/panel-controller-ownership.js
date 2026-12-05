/** Voice and tracking keep their own capture, focus and close lifecycle. */
export function isControllerOwnedPanel(element) {
  for (let owner = element; owner; owner = owner.parentElement ?? owner.parentNode) {
    const kind = owner.getAttribute?.('data-controller-owned');
    if (kind === 'tracking' || kind === 'voice') return true;
  }
  return false;
}
