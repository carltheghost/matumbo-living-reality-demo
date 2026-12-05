/** Join the existing Music facet to one verified Object-One record.
 * This is identity/topology validation, NOT a grant or a protected read.
 * No service plaintext, browser cargo, credentials or signing keys are returned.
 * Do not mount a protected region until the canonical authority authorizes it.
 */
import {assertCanonicalUniversalEntity} from '../universal/universal-entity.js';
import {musicInteriorIdentity} from './music-object.js';
import {canonicalJson} from './living-object-integrity.js';

export async function bindMusicCanonicalRecord(record, musicSnapshot) {
  // Clone before the asynchronous hash validation; don't accept a caller's
  // mutation between verification and binding. Never rewrite either input.
  const canonical = structuredClone(record);
  // Music snapshots are deep read-only proxies, not structured-cloneable.
  // Capture only identity and topology before awaiting canonical verification.
  const music = {
    schema: musicSnapshot?.schema, featureId: musicSnapshot?.featureId,
    identity: {...musicSnapshot?.identity}, revision: musicSnapshot?.revision,
    interior: musicSnapshot?.interior == null ? null : canonicalJson(musicSnapshot.interior),
  };
  await assertCanonicalUniversalEntity(canonical);
  const identity = canonical.identity;
  if (identity.kind !== 'media' || music?.schema !== 'matumbo.music-object/2' ||
      music.featureId !== 'youtube' || music.identity?.legacyId !== 'youtube' ||
      !['objectId','lineageId','parentObjectId','lineageRole'].every(k =>
        music.identity?.[k] === identity[k])) {
    throw new Error('MUSIC_CANONICAL_IDENTITY_MISMATCH');
  }
  const interior = musicInteriorIdentity(identity.objectId);
  if (music.interior !== canonicalJson(interior) ||
      !Number.isSafeInteger(music.revision) || music.revision < 0) {
    throw new Error('MUSIC_CANONICAL_FACET_INVALID');
  }
  // Stable compartment addresses are not child canonical identities or ACLs.
  return Object.freeze({
    objectId: identity.objectId,
    lineageId: identity.lineageId,
    objectRevision: canonical.revision.aggregate,
    browserRevision: music.revision,
    regionId: interior.regionId,
    compartments: Object.freeze(interior.children.map(({id,kind}) =>
      Object.freeze({regionId:id,kind}))),
  });
}
