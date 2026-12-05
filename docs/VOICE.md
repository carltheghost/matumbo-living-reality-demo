# Reviewed voice input and local audio notes

Voice extends the current Reality Assembly and its ordinary editable controls. Opening Voice or the audio notebook does not request microphone access. Capture starts only from **Start dictation** or **Record voice**.

## Use Voice

The **Voice** button lives in the existing Assembly header. You can also press **Alt + Shift + V**. Focus a text field, open Voice, confirm the destination and language, then start dictation. Stop, review or edit the transcript, and choose **Insert into field**. Search and Send stay separate actions. Passwords and fields marked `data-voice-exclude` are excluded. When the selected object or destination changes, choose the destination again; reviewed words remain available.

**Search app** explicitly fills and submits the existing visible object search form. When that search is hidden by the mobile layout or another view, Voice retains the words and explains that the object search must be opened first. No recognition callback searches automatically. **AI tools** opens the existing Web + AI feature. Its **MY GPT** tab supports reviewed dictation and an optional separately consented voice dialogue; [My GPT](MY_GPT.md) explains provider setup and its destination/lifecycle controls.

Number fields replace the whole value and retain minimum, maximum, step and validation constraints. Use digits such as `12.5`; ambiguous number words stay available for review. Date and time fields accept the exact ISO-shaped format shown in Voice. Invalid dates or values leave the destination unchanged. File inputs retain their native controls.

For a website embedded from another origin, choose **Copy words** and paste into that website's own field. If automatic copying is unavailable, select the transcript and use the device's copy controls.

## Save a local voice message

Choose **Voice messages** in the Voice panel. The notebook is separate from the existing canonical Rooms membership projection. It stores up to eight recordings in this browser, with a per-clip limit of 60 seconds and 384,000 bytes.

1. Choose **Record voice**, then **Stop recording** and **Preview take**.
2. Encrypted audio is the default. Choose **Encrypt & show unlock code**, keep the code separately, confirm that you saved it, then choose **Save voice message**. Readable audio is an explicit alternative.
3. Open **Saved messages** to play, unlock, export or delete a saved clip, or import an encrypted envelope. Playback starts only from its own control.
4. If another tab changes the archive, choose **Reload messages** before retrying. The reviewed recording and its unsaved code are retained through that conflict.

The notebook uses the separate `matumbo.voice-notes.v1` storage key. It supplies no recipient delivery or inbox. An explicit device share action shares only an encrypted audio envelope, or downloads it when device sharing is unavailable. The user chooses any recipient in their own application and shares the unlock code separately.

Audio encryption uses Web Crypto AES-GCM with a random 256-bit key and fresh 96-bit nonce. Its 43-character unlock code is never persisted with the audio envelope. The recording and explicitly unlocked playback are plaintext in memory while in use. Dates, MIME type, duration and byte length remain readable and are authenticated with the ciphertext. Losing the code makes that recording unrecoverable through this app. Closing the notebook, changing owner, hiding the page or disposing the controller releases active capture/playback and clears unlock codes.

## Browser behavior

- Browser speech recognition may send microphone audio to an online browser service. The UI states this before capture. Recognition is not promised to work offline or in every browser.
- Recording needs a microphone, browser permission and a secure context such as HTTPS or localhost. Permission denial, missing devices and ignored prompts produce visible status messages. Recognition and recording support are checked separately.
- Each recognition take is bounded to 90 seconds and 8,000 characters. Local recordings negotiate supported WebM/Opus, Ogg/Opus or MP4 formats; the code does not relabel unsupported bytes.
- If the 3D bootstrap fails, the independent Voice fallback still supports reviewed dictation and copying. App navigation and the audio notebook require their current feature owners to load. A successful later boot retains reviewed fallback words and language while requiring a fresh destination.
- One active capture/playback claim is shared across same-origin owners. New activity stops the previous owner. Third-party frames retain the browser's origin boundary.

## Module contracts

| Module | Purpose |
| --- | --- |
| `src/render/reality-voice-tools.js` | Composes reviewed dictation and the audio notebook with the existing navigator and search form. |
| `src/render/voice-session.js` | Explicit-start recognition, recording and speech output; shared activity claims; lifecycle and visibility cleanup. |
| `src/render/voice-text-target.js` | Captures the field and selection, checks for newer edits, validates input and dispatches ordinary editing events. |
| `src/render/voice-dictation.js` | Transcript review, explicit insertion/search/copy, language and destination selection. |
| `src/render/local-voice-notes.js` | Local recording, encryption, preview, persistence, import/export and unlock/lock. |
| `src/domains/voice-message.js` | Bounded audio-envelope validation and Web Crypto operations. |
| `src/domains/voice-dialogue.js` | Tested explicit-consent half-duplex controller for future authorized host integrations. No current chat owner invokes it. |
| `src/domains/room-workspace.js` | Tested browser-local archive API retained from the historical PR. The current Rooms renderer is unchanged; this API does not grant canonical membership. |

A new host should supply a stable, content-free context that changes with its owner, conversation, account, provider, selected object or visibility. Do not include transcript text or animation counters. Keep existing submission, validation, authorization and provider setup with that host. Call `destroy()` on final teardown and `watchVoiceOwnerVisibility` when a panel manager can hide an owner indirectly.

## Portable browser package

```sh
python scripts/build_voice_kit.py
python -m unittest discover -s tests -p test_voice_kit.py
```

The default output is `work/voice-kit/`. The builder refuses to replace an existing archive or manifest; use a new `--output` directory for another snapshot. It copies an explicit allowlist of browser modules, tests, documentation and an adoption example, preserving relative imports. It adds no credentials, provider bridge, server, delivery service or external dependency. Every payload file has a size and SHA-256 in the manifest; a separate checksum covers the complete ZIP. The source revision identifies the base while source hashes identify actual working-copy bytes.

After extracting, run `python -m http.server 8090 --bind 127.0.0.1` in that directory and visit `http://127.0.0.1:8090/examples/`. Run `npm test` in the extracted package to verify its independent imports and local encryption round trips. Its Node tests use browser doubles and do not establish physical microphone quality or device rendering. A separate application still needs its own integration and verification.


## Rooms

The existing Rooms object now also owns a bounded local conversation workspace. Create a local room or enter one where the canonical projection permits writing; an observer projection stays read-only. Text/captions remain readable browser data. Voice defaults to the same audio-only encryption with a separately retained code. Leaving keeps saved history. Closing the object, changing rooms, losing projected membership, or hiding the page stops recording/unlocked playback. No local room action delivers a message to another person or grants canonical membership.
