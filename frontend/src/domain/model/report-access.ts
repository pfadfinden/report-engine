import { Group, GroupId } from './group';
import { layerReach } from './layer-reach';
import { Principal, PrincipalRole } from './principal';
import { Report } from './report';

/**
 * Enforces a report's `onlyWithRole` for the selected group: the principal must
 * hold a role whose `role_class` is listed, and that role must either
 *  - sit on the selected group itself, or
 *  - reach it through a layer permission: layer_full/layer_read cover the groups of the
 *    role's layer, layer_and_below_* additionally everything in the layers below it.
 * A report without `onlyWithRole` is open to everyone.
 *
 * `groups` must contain the role's own group and, for layers below the role's layer, the
 * selected group's ancestor chain up to that layer (the principal's available groups do).
 */
export function isAllowedForPrincipal(
  report: Pick<Report, 'onlyWithRole'>,
  principal: Principal,
  group: Group,
  groups: ReadonlyArray<Group>,
): boolean {
  if (report.onlyWithRole.length === 0) {
    return true;
  }

  const byId = new Map(groups.map((g) => [g.id, g]));

  return principal.roles.some((role) => report.onlyWithRole.includes(role.roleClass) && reaches(role, group, byId));
}

function reaches(role: PrincipalRole, group: Group, byId: ReadonlyMap<GroupId, Group>): boolean {
  if (role.groupId === group.id) {
    return true;
  }

  const reach = layerReach(role.permissions);
  // Unknown role group or layer: deny.
  const roleLayerId = byId.get(role.groupId)?.layerGroupId;
  if (reach === 'none' || !roleLayerId) {
    return false;
  }

  if (group.layerGroupId === roleLayerId) {
    return true;
  }
  return reach === 'layer_and_below' && isSelfOrBelow(group, roleLayerId, byId);
}

function isSelfOrBelow(group: Group, ancestorId: GroupId, byId: ReadonlyMap<GroupId, Group>): boolean {
  const visited = new Set<GroupId>();
  for (let id: GroupId | null = group.id; id !== null && !visited.has(id); id = byId.get(id)?.parentId ?? null) {
    if (id === ancestorId) {
      return true;
    }
    visited.add(id);
  }
  return false;
}
