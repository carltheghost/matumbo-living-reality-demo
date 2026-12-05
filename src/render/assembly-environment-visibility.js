/** Only the legacy outer floor belongs to this temporary presentation gate.
 * Native object/interior geometry remains owned by its original renderer. */
export function createAssemblyEnvironmentVisibility(objects) {
  const members = [...new Set(objects.filter(Boolean))];
  let saved = null;
  function enforce() {
    if (!saved) return false;
    for (const object of members) object.visible = false;
    return true;
  }
  return Object.freeze({
    setActive(active) {
      if (active) {
        if (!saved) saved = new Map(members.map(object => [object, object.visible]));
        enforce();
      } else if (saved) {
        for (const [object, visible] of saved) object.visible = visible;
        saved = null;
      }
    },
    enforce,
  });
}
