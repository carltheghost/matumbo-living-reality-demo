import { mountLocalVoiceNotes } from './local-voice-notes.js';
import { handoverVoiceDictation } from './voice-dictation.js';
import { captureVoiceTarget, insertVoiceTranscript } from './voice-text-target.js';

/** Reviewed voice input reuses current navigation and its ordinary search form. */
export function mountRealityVoiceTools({
  documentRoot = globalThis.document,
  windowRoot = globalThis.window,
  featureNavigator,
  getOwnerContext = () => '',
  triggerHost = null,
  searchField = null,
  speechFactory,
  recorderFactory,
} = {}) {
  if (!featureNavigator?.select || !featureNavigator?.getSnapshot) throw new Error('Voice tools need the current feature navigator.');
  const context = () => JSON.stringify([
    String(windowRoot.location?.href ?? ''),
    featureNavigator.getSnapshot().activeId ?? null,
    getOwnerContext(),
  ]);
  const localVoiceNotes = mountLocalVoiceNotes({ documentRoot, windowRoot, getContext: context, recorderFactory });
  const dictation = handoverVoiceDictation(windowRoot.__TUMBO_VOICE__, {
    documentRoot, windowRoot, getContext: context, speechFactory,
    onOpen: () => localVoiceNotes.close(),
    onNavigate(id) {
      if (id === 'rooms' || id === 'voice-messages') {
        featureNavigator.close();
        localVoiceNotes.open();
        return;
      }
      featureNavigator.select(id, 'voice-panel');
      featureNavigator.close();
    },
    onSearch: searchField ? words => {
      if (!searchField.isConnected || !searchField.getClientRects().length) throw new Error('Open the object search first. Your transcript is retained.');
      searchField.focus();
      searchField.select();
      insertVoiceTranscript(captureVoiceTarget(searchField), words);
      const form = searchField.closest('form');
      if (!form?.requestSubmit) throw new Error('The search is ready. Use its Locate button.');
      form.requestSubmit();
    } : null,
  });
  const trigger = documentRoot.getElementById('voice-dictation-trigger');
  if (triggerHost && trigger) triggerHost.append(trigger);
  const aiButton = documentRoot.querySelector('[data-vd-gpt]');
  if (aiButton) aiButton.textContent = 'AI tools';
  windowRoot.__TUMBO_VOICE__ = dictation;
  windowRoot.__TUMBO_LOCAL_VOICE_NOTES__ = localVoiceNotes;
  let disposed = false;
  return Object.freeze({
    dictation, localVoiceNotes,
    destroy() {
      if (disposed) return;
      disposed = true;
      dictation.destroy();
      localVoiceNotes.destroy();
      if (windowRoot.__TUMBO_VOICE__ === dictation) delete windowRoot.__TUMBO_VOICE__;
      if (windowRoot.__TUMBO_LOCAL_VOICE_NOTES__ === localVoiceNotes) delete windowRoot.__TUMBO_LOCAL_VOICE_NOTES__;
    },
  });
}
