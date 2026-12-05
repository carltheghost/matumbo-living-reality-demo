/** Declarative Creator design data. No economic or settlement authority. */
import { REALITY_TAB_FORM_IDS } from './reality-tab-layout.js?v=20261204-reviewed-backlog1';

export const CREATOR_LICENSES = Object.freeze(['attribution', 'attribution-sharealike']);

export const DEFAULT_DESIGN_DESCRIPTOR = deepFreeze({
  palette: {
    accent: '#39b9ff',
    background: '#07111f'
  },
  layout: 'spaces',
  density: 'comfortable',
  motion: 'reduced',
  navigation: 'guided',
  surface: null,
  objects: [],
  steps: [],
});

function fail(message, code = 'CREATOR_INVALID') {
  const error = new Error(message);
  error.code = code;
  throw error;
}

function plain(value, label) {
  if (!value || typeof value !== 'object' || Array.isArray(value) || ![Object.prototype, null].includes(Object.getPrototypeOf(value))) fail(`${label} must be a plain object`);
  return value;
}

function fields(value, allowed, label) {
  plain(value, label);
  for (const key of Object.keys(value))
    if (!allowed.includes(key)) fail(`Unsupported ${label} field: ${key}`);
}

function text(value, label, max = 120) {
  if (typeof value !== 'string' || !value.trim() || value.length > max || /[\u0000-\u001f<>]/.test(value)) fail(`${label} must be bounded plain text`);
  return value.trim();
}

function identity(value) {
  const id = text(value, 'Creator identity', 66);
  if (!/^u:[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(id)) fail('Use a canonical local u:<identity> participant account');
  return id;
}

function id(value, label = 'Identifier') {
  const result = text(value, label, 120);
  if (!/^[a-zA-Z0-9_.:-]+$/.test(result)) fail(`${label} contains unsupported characters`);
  return result;
}


function one(value, choices, label) {
  if (!choices.includes(value)) fail(`Unsupported ${label}: ${value}`);
  return value;
}

function color(value) {
  if (typeof value !== 'string' || !/^#[a-fA-F0-9]{6}$/.test(value)) fail('Colors must use six-digit hex');
  return value.toLowerCase();
}

function deepFreeze(value) {
  if (value && typeof value === 'object') {
    for (const child of Object.values(value)) deepFreeze(child);
    Object.freeze(value);
  }
  return value;
}


function stable(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(stable).join(',')}]`;
  return `{${Object.keys(value).sort().map(key => `${JSON.stringify(key)}:${stable(value[key])}`).join(',')}}`;
}

/** Safe declarative data only. Unknown fields (code/URLs/HTML) are rejected. */
export function normalizeDesignDescriptor(input = DEFAULT_DESIGN_DESCRIPTOR) {
  fields(input, ['palette', 'layout', 'density', 'motion', 'navigation', 'surface', 'objects', 'steps'], 'descriptor');
  const palette = input.palette ?? DEFAULT_DESIGN_DESCRIPTOR.palette;
  fields(palette, ['accent', 'background'], 'palette');
  const objects = input.objects ?? [];
  const steps = input.steps ?? [];
  if (!Array.isArray(objects) || objects.length > 24 || !Array.isArray(steps) || steps.length > 24) fail('Designs allow at most 24 objects and 24 steps');
  const objectIds = new Set();
  let surface = null;
  if (input.surface != null) {
    fields(input.surface, ['scope', 'shape'], 'surface');
    surface = {
      scope: one(input.surface.scope ?? 'selected', ['selected', 'all'], 'surface scope'),
      shape: one(input.surface.shape, REALITY_TAB_FORM_IDS, 'surface shape')
    };
  }
  const result = {
    palette: {
      accent: color(palette.accent ?? DEFAULT_DESIGN_DESCRIPTOR.palette.accent),
      background: color(palette.background ?? DEFAULT_DESIGN_DESCRIPTOR.palette.background)
    },
    layout: one(input.layout ?? 'spaces', ['spaces', 'grid', 'focus', 'flow'], 'layout'),
    density: one(input.density ?? 'comfortable', ['compact', 'comfortable', 'spacious'], 'density'),
    motion: one(input.motion ?? 'reduced', ['reduced', 'full', 'off'], 'motion'),
    navigation: one(input.navigation ?? 'guided', ['guided', 'search', 'minimal'], 'navigation'),
    surface,
    objects: objects.map(object => {
      fields(object, ['id', 'kind', 'label', 'shape', 'color'], 'object');
      const objectId = id(object.id, 'Object ID');
      if (objectIds.has(objectId)) fail('Object IDs must be unique');
      objectIds.add(objectId);
      return {
        id: objectId,
        kind: one(object.kind, ['surface', 'tool', 'agent', 'workflow', 'experience'], 'object kind'),
        label: text(object.label, 'Object label', 80),
        shape: one(object.shape ?? 'rectangle', REALITY_TAB_FORM_IDS, 'shape'),
        color: color(object.color ?? '#39b9ff')
      };
    }),
    steps: steps.map(step => {
      fields(step, ['id', 'action', 'target', 'label'], 'step');
      const target = id(step.target, 'Step target');
      if (!/^[a-zA-Z0-9_.-]{1,100}$/.test(target)) fail('Step targets are local IDs, not executable URLs');
      return {
        id: id(step.id, 'Step ID'),
        action: one(step.action, ['navigate', 'inspect', 'preview', 'ask', 'confirm'], 'step action'),
        target,
        label: text(step.label, 'Step label', 100)
      };
    }),
  };
  if (new Set(result.steps.map(step => step.id)).size !== result.steps.length) fail('Step IDs must be unique');
  if (stable(result).length > 12000) fail('Design descriptor is too large');
  return deepFreeze(result);
}


export function normalizeDesignProvenance(input = {
  kind: 'fresh'
}) {
  plain(input, 'design provenance');
  if (input.kind === 'fresh') {
    fields(input, ['kind'], 'design provenance');
    return deepFreeze({
      kind: 'fresh'
    });
  }
  if (input.kind === 'legacy-unverified') {
    fields(input, ['kind'], 'design provenance');
    return deepFreeze({
      kind: 'legacy-unverified'
    });
  }
  const rootKey = text(input.rootKey, 'Provenance design key', 132);
  if (!/^[a-zA-Z0-9_.:-]+@[1-9][0-9]{0,8}$/.test(rootKey)) fail('Invalid provenance design key');
  if (input.kind === 'local-design') {
    fields(input, ['kind', 'rootKey'], 'design provenance');
    return deepFreeze({
      kind: 'local-design',
      rootKey
    });
  }
  if (input.kind !== 'shared-package') fail('Unknown design provenance');
  fields(input, ['kind', 'rootKey', 'packetHash', 'attribution'], 'design provenance');
  if (!/^[a-f0-9]{64}$/.test(input.packetHash ?? '') || !Array.isArray(input.attribution) || input.attribution.length < 1 || input.attribution.length > 64) fail('Invalid shared provenance');
  const keys = new Set(),
    attribution = input.attribution.map(row => {
      fields(row, ['key', 'creator', 'license'], 'provenance attribution');
      const key = text(row.key, 'Attribution design key', 132);
      if (!/^[a-zA-Z0-9_.:-]+@[1-9][0-9]{0,8}$/.test(key) || keys.has(key)) fail('Invalid or duplicate provenance attribution');
      keys.add(key);
      return {
        key,
        creator: identity(row.creator),
        license: one(row.license, CREATOR_LICENSES, 'attribution license')
      };
    });
  if (!keys.has(rootKey)) fail('Shared provenance is missing its root attribution');
  return deepFreeze({
    kind: 'shared-package',
    rootKey,
    packetHash: input.packetHash,
    attribution
  });
}

