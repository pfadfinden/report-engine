import { isAllowedForPrincipal } from './report-access';
import { Principal, PrincipalRole } from './principal';
import { Group } from './group';

const groups: Group[] = [
  { id: '1', name: 'Land', type: 'Group::Land', parentId: null, layerGroupId: '1' },
  { id: '2', name: 'Region', type: 'Group::Region', parentId: '1', layerGroupId: '2' },
  { id: '3', name: 'Stamm', type: 'Group::Stamm', parentId: '2', layerGroupId: '3' },
  { id: '9', name: 'Other', type: 'Group::Stamm', parentId: null, layerGroupId: '9' },
];
const [land, , stamm, other] = [groups[0], groups[1], groups[2], groups[3]];

const role = (roleClass: string, groupId: string, permissions: string[] = []): PrincipalRole => ({
  groupId,
  groupName: 'g',
  role: roleClass,
  roleClass,
  roleName: 'n',
  permissions,
});
const principal = (...roles: PrincipalRole[]): Principal => ({ id: 'p', name: 'n', roles });
const report = { onlyWithRole: ['Group::Vorstand'] };

test('unrestricted report is allowed for everyone', () => {
  expect(isAllowedForPrincipal({ onlyWithRole: [] }, principal(), stamm, groups)).toBe(true);
});

test('role on the exact group is allowed', () => {
  expect(isAllowedForPrincipal(report, principal(role('Group::Vorstand', '3')), stamm, groups)).toBe(true);
});

test('wrong role_class is denied', () => {
  expect(isAllowedForPrincipal(report, principal(role('Group::Other', '3')), stamm, groups)).toBe(false);
});

test('role on an ancestor with layer_and_below permission is allowed', () => {
  const p = principal(role('Group::Vorstand', '1', ['layer_and_below_full']));
  expect(isAllowedForPrincipal(report, p, stamm, groups)).toBe(true);
});

test('role on an ancestor without subtree permission is denied', () => {
  const p = principal(role('Group::Vorstand', '1', ['contact_data']));
  expect(isAllowedForPrincipal(report, p, stamm, groups)).toBe(false);
});

test('role on an unrelated group, a descendant or in a different branch is denied', () => {
  expect(
    isAllowedForPrincipal(report, principal(role('Group::Vorstand', '9', ['layer_and_below_full'])), stamm, groups),
  ).toBe(false);
  expect(
    isAllowedForPrincipal(report, principal(role('Group::Vorstand', '3', ['layer_and_below_full'])), land, groups),
  ).toBe(false);
  expect(
    isAllowedForPrincipal(report, principal(role('Group::Vorstand', '1', ['layer_and_below_full'])), other, groups),
  ).toBe(false);
});

// Stamm layer "100" (with its non-layer groups) below Landesverband layer "10", next to a
// second Stamm "200"; Landesverband "10" sits below the Bund "1".
describe('Hitobito layers', () => {
  const group = (id: string, layerGroupId: string, parentId: string | null): Group => ({
    id,
    name: id,
    type: 'Group::Any',
    parentId,
    layerGroupId,
  });
  const tree: Group[] = [
    group('1', '1', null), // Bund
    group('10', '10', '1'), // Landesverband
    group('11', '10', '10'), // Landesvorstand
    group('12', '10', '10'), // Mitglieder of the Landesverband
    group('100', '100', '10'), // Stamm
    group('101', '100', '100'), // Mitglieder of the Stamm
    group('102', '100', '100'), // Gruppen
    group('103', '100', '102'), // Meute
    group('200', '200', '10'), // other Stamm
    group('201', '200', '200'), // Mitglieder of the other Stamm
  ];
  const allowedOn = (roleGroupId: string, permission: string) => {
    const p = principal(role('Group::Vorstand', roleGroupId, [permission]));
    return tree.filter((g) => isAllowedForPrincipal(report, p, g, tree)).map((g) => g.id);
  };

  test.each(['layer_and_below_full', 'layer_and_below_read', 'layer_and_below_read_details'])(
    '%s on a side group covers its whole layer and below, but nothing above',
    (permission) => {
      expect(allowedOn('11', permission)).toEqual(['10', '11', '12', '100', '101', '102', '103', '200', '201']);
    },
  );

  test.each(['layer_full', 'layer_read'])('%s covers only its own layer', (permission) => {
    expect(allowedOn('100', permission)).toEqual(['100', '101', '102', '103']);
    expect(allowedOn('11', permission)).toEqual(['10', '11', '12']);
  });

  test('a layer permission never reaches a sibling or parent layer', () => {
    expect(allowedOn('101', 'layer_and_below_full')).toEqual(['100', '101', '102', '103']);
  });

  test.each(['group_full', 'layer_and_below_finance', 'layer_and_below_efz'])(
    '%s stays on the role group',
    (permission) => {
      expect(allowedOn('100', permission)).toEqual(['100']);
    },
  );

  test('denies when the layer of the role group is unknown', () => {
    const p = principal(role('Group::Vorstand', '999', ['layer_and_below_full']));
    expect(tree.some((g) => isAllowedForPrincipal(report, p, g, tree))).toBe(false);
  });
});
