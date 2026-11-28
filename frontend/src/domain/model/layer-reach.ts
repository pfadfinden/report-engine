// Mirrors how Hitobito scopes layer permissions (see its GroupBasedReadables). A "layer" is a
// layer group (Stamm, Landesverband, ...) together with all non-layer groups beneath it, such as
// "Mitglieder" or "Landesvorstand". The permissions apply to the layer of the role's group, not
// only to what sits below that group itself.

/** The role's own layer and every layer below it. */
const LAYER_AND_BELOW_PERMISSIONS = ['layer_and_below_full', 'layer_and_below_read', 'layer_and_below_read_details'];

/** Only the groups of the role's own layer. */
const SAME_LAYER_PERMISSIONS = ['layer_full', 'layer_read'];

export type LayerReach = 'layer_and_below' | 'layer' | 'none';

export function layerReach(permissions: ReadonlyArray<string>): LayerReach {
  if (permissions.some((permission) => LAYER_AND_BELOW_PERMISSIONS.includes(permission))) {
    return 'layer_and_below';
  }
  return permissions.some((permission) => SAME_LAYER_PERMISSIONS.includes(permission)) ? 'layer' : 'none';
}
