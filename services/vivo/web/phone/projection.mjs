/** Projection is an output route, separate from local camera input.
 * A browser transport connection is not evidence of a synchronized world.
 * The Android consent/settings hook is not a connected display.
 */
export class HandsFreeProjection extends EventTarget {
  constructor({ bridge = null, camera = null, scope = globalThis } = {}) {
    super();
    this.bridge = bridge; this.camera = camera; this.scope = scope;
    this.active = false; this.route = 'none'; this.phase = 'idle';
    this.pending = null; this.connection = null; this.connectionListeners = null;
    this.message = ''; this.destroyed = false;
    this.onVisibility = () => this.refreshInput();
    this.onPageHide = event => { if (event.persisted) this.stop(); else this.destroy(); };
    scope.document?.addEventListener?.('visibilitychange', this.onVisibility);
    scope.addEventListener?.('pagehide', this.onPageHide);
    this.publishFlags();
  }

  publishFlags() {
    this.active = this.phase === 'connected' && this.connection?.state === 'connected';
    // Never override the camera's hidden-page release or permission lifecycle.
    this.scope.VivoPhoneProjection = { active: this.active, keepCameraAlive: false };
  }

  setState(phase, route = 'none', message = '') {
    this.phase = phase; this.route = route; this.message = message;
    this.emit(phase);
  }

  refreshInput() { if (!this.destroyed) this.emit('input-change'); }

  async start() {
    if (this.destroyed) throw new Error('Projection controller is closed. Reopen Vivo.');
    if (this.pending || this.connection) throw new Error('Finish or stop the current projection request first.');
    if (this.phase === 'stop-unconfirmed') throw new Error('End the display session using browser controls, then reopen Vivo.');
    if (!this.status().handTrackingActive) {
      const message = !this.camera?.stream ? 'Start the phone camera and hand tracker first.' : 'Hand tracking is not ready or the phone page is hidden.';
      this.setState('failed', 'none', message); throw new Error(message);
    }
    const attempt = { canceled: false, safeError: '' };
    this.pending = attempt;
    this.setState('connecting');
    try {
      if (this.bridge?.available) {
        const result = await this.bridge.invoke('phone.projection');
        if (attempt.canceled || this.destroyed) return this.status();
        if (result?.consent !== 'granted') { attempt.safeError = 'Android projection consent was not confirmed.'; throw new Error(attempt.safeError); }
        const route = ['android-cast-settings-hook', 'android-display-settings-hook', 'media-projection-consent-hook'].includes(result.route)
          ? result.route : 'android-settings-hook';
        this.setState('settings-opened', route, 'Android consent granted. Choose a display in system settings; Vivo cannot verify or stop OS casting.');
      } else if (typeof this.scope.PresentationRequest === 'function') {
        // Preserve the legacy secondary-page route, but do not forward URL
        // credentials, query parameters or fragments to another display.
        const url = new URL(this.scope.location.href);
        if (url.protocol !== 'https:' || url.username || url.password) { attempt.safeError = 'Browser presentation requires an HTTPS page without URL credentials.'; throw new Error(attempt.safeError); }
        url.search = ''; url.hash = '';
        const request = new this.scope.PresentationRequest([url.href]);
        const connection = await request.start();
        if (attempt.canceled || this.destroyed) {
          if (!this.endConnection(connection)) this.setState('stop-unconfirmed', 'none', 'A late browser session could not be closed. End it using browser display controls.');
          return this.status();
        }
        if (!connection || typeof connection.addEventListener !== 'function') {
          this.connection = connection;
          attempt.safeError = 'No usable browser presentation connection was returned.';
          throw new Error(attempt.safeError);
        }
        this.attachConnection(connection);
        this.connectionChanged();
      } else {
        attempt.safeError = 'This browser has no presentation route. Use Android screen casting or mirror the display from system settings.';
        throw new Error(attempt.safeError);
      }
    } catch (error) {
      if (attempt.canceled || this.destroyed) return this.status();
      const connection = this.connection;
      this.detachConnection();
      const closed = this.endConnection(connection);
      this.setState(closed ? 'failed' : 'stop-unconfirmed', 'none', closed
        ? attempt.safeError || 'Projection request failed. Retry or use system display controls.'
        : 'Projection request failed and browser session closure was not confirmed.');
      // Do not persist arbitrary native/browser errors in the UI or diagnostics.
      throw new Error(this.message, { cause: error });
    } finally {
      if (this.pending === attempt) this.pending = null;
      this.emit('request-settled');
    }
    return this.status();
  }

  attachConnection(connection) {
    this.connection = connection;
    const changed = () => { if (this.connection === connection) this.connectionChanged(); };
    this.connectionListeners = { connection, changed };
    for (const type of ['connect', 'close', 'terminate']) connection.addEventListener(type, changed);
  }

  detachConnection() {
    const listeners = this.connectionListeners;
    this.connection = null; this.connectionListeners = null;
    if (listeners) for (const type of ['connect', 'close', 'terminate']) listeners.connection.removeEventListener?.(type, listeners.changed);
  }

  connectionChanged() {
    const state = this.connection?.state;
    if (state === 'connected') this.setState('connected', 'browser-presentation', 'Secondary page connected; independent Vivo world synchronization is not verified.');
    else if (state === 'connecting') this.setState('connecting', 'browser-presentation', 'Waiting for the browser display connection.');
    else {
      const connection = this.connection;
      this.detachConnection();
      if (state === 'closed' || state === 'terminated') this.setState('disconnected', 'none', 'Browser display disconnected. You can retry.');
      else if (!this.endConnection(connection)) this.setState('stop-unconfirmed', 'none', 'Browser connection state is unknown; use browser display controls.');
      else this.setState('failed', 'none', 'Browser did not confirm a usable display connection.');
    }
  }

  endConnection(connection) {
    if (!connection || ['closed', 'terminated'].includes(connection.state)) return true;
    // Terminate only the browser presentation created by this controller.
    try { if (typeof connection.terminate === 'function') { connection.terminate(); return true; } } catch { /* try local close */ }
    try { if (typeof connection.close === 'function') { connection.close(); return false; } } catch { /* report uncertainty */ }
    return false;
  }

  stop() {
    if (this.pending) this.pending.canceled = true;
    if (this.phase === 'stop-unconfirmed' && !this.connection) return this.status();
    const connection = this.connection, wasAndroid = this.phase === 'settings-opened' || (this.pending && this.bridge?.available);
    this.detachConnection();
    const ended = this.endConnection(connection);
    this.setState(ended ? 'idle' : 'stop-unconfirmed', 'none', wasAndroid
      ? 'Local projection request cleared. Stop any OS casting in Android settings.'
      : ended ? 'Local projection stopped. Any owned browser termination was requested; camera remains under your control.' : 'Local projection cleared; remote browser session termination was not confirmed. End it in browser controls, then reopen Vivo.');
    return this.status();
  }

  destroy() {
    if (this.destroyed) return;
    this.destroyed = true; this.stop();
    this.scope.document?.removeEventListener?.('visibilitychange', this.onVisibility);
    this.scope.removeEventListener?.('pagehide', this.onPageHide);
  }

  status() {
    const track = this.camera?.stream?.getVideoTracks?.()[0];
    const pageVisible = this.scope.document?.visibilityState !== 'hidden';
    const handTrackingActive = Boolean(pageVisible && track?.readyState === 'live' && this.camera?.worker && this.camera?.ready);
    return { active: this.phase === 'connected' && this.connection?.state === 'connected', route: this.route,
      phase: this.phase, message: this.message, cameraTrack: track?.readyState || 'unavailable', pageVisible,
      handTrackingActive, pending: Boolean(this.pending), canStart: !this.destroyed && !this.pending && !this.connection && this.phase !== 'stop-unconfirmed' && handTrackingActive,
      canStop: Boolean(this.pending || this.connection || this.phase === 'settings-opened'),
      remoteWorldVerified: false, screenMirroringVerified: false, framesUploaded: false };
  }

  emit(type) {
    this.publishFlags();
    this.dispatchEvent(new CustomEvent('change', { detail: { type, ...this.status() } }));
  }
}

export function formatProjectionStatus(state) {
  const title = state.message || ({ idle: 'Projection not connected.', connecting: 'Waiting for display selection.' }[state.phase] ?? 'Projection status unavailable.');
  const input = state.handTrackingActive ? 'Hands active locally.' : 'Hands inactive; start tracking while Vivo is visible.';
  return `${title} ${input} Camera frames are not uploaded by Vivo.`;
}

/** Render only the existing projection controls; no new overlay or renderer. */
export function renderProjectionControls(state, { label, start, stop } = {}) {
  if (label) label.textContent = formatProjectionStatus(state);
  if (start) start.disabled = !state.canStart;
  if (stop) stop.disabled = !state.canStop;
}
