import { HitobitoGroupsService } from './hitobito-groups.service';
import { Principal, PrincipalRole } from '../model/principal';

function role(overrides: Partial<PrincipalRole>): PrincipalRole {
  return {
    groupId: '1',
    groupName: 'Bundesamt',
    role: 'Group::Bundesgeschaeftsstelle::Bundesgeschaeftsfuehrung',
    roleClass: 'Group::Bundesgeschaeftsstelle::Bundesgeschaeftsfuehrung',
    roleName: 'Bundesgeschäftsführer*in',
    permissions: [],
    ...overrides,
  };
}

function principal(roles: PrincipalRole[]): Principal {
  return { id: 'abc-123', name: 'Jane Doe', roles };
}

function groupResource(
  id: string,
  name: string,
  type: string,
  layerGroupId: string | null = id,
  parentId: string | null = null,
) {
  return {
    id,
    type: 'groups',
    attributes: {
      name,
      type,
      parent_id: parentId,
      layer_group_id: layerGroupId,
    },
  };
}

function jsonResponse(body: unknown, ok = true) {
  return {
    ok,
    status: ok ? 200 : 500,
    statusText: ok ? 'OK' : 'Internal Server Error',
    json: () => Promise.resolve(body),
  };
}

const API_URL = 'https://hitobito.example.org';
const API_TOKEN = 'test-token';

let fetchMock: jest.Mock;

beforeEach(() => {
  fetchMock = jest.fn();
  global.fetch = fetchMock as unknown as typeof fetch;
});

test('returns no groups and makes no request when the principal has no roles', async () => {
  const sut = new HitobitoGroupsService(API_URL, API_TOKEN);

  const groups = await sut.findFor(principal([]));

  expect(groups).toEqual([]);
  expect(fetchMock).not.toHaveBeenCalled();
});

test('resolves the type for a group referenced by a role without subtree access', async () => {
  fetchMock.mockResolvedValueOnce(
    jsonResponse({
      data: [groupResource('1', 'Bundesamt', 'Group::Bundesamt')],
    }),
  );

  const sut = new HitobitoGroupsService(API_URL, API_TOKEN);
  const groups = await sut.findFor(principal([role({ groupId: '1', permissions: ['contact_data'] })]));

  expect(groups).toEqual([{ id: '1', name: 'Bundesamt', type: 'Group::Bundesamt', parentId: null, layerGroupId: '1' }]);
  expect(fetchMock).toHaveBeenCalledTimes(1);

  const requestedUrl = new URL(fetchMock.mock.calls[0][0] as string);
  expect(requestedUrl.searchParams.get('filter[id][eq]')).toBe('1');

  const headers = fetchMock.mock.calls[0][1].headers;
  expect(headers['X-TOKEN']).toBe(API_TOKEN);
});

test("expands a role's own layer group into its full subtree when it grants layer_and_below access", async () => {
  // role's own group, which is itself a layer (layerGroupId defaults to its own id)
  fetchMock.mockResolvedValueOnce(jsonResponse({ data: [groupResource('1', 'Bund', 'Group::Bund')] }));
  // first BFS level: direct children of group 1
  fetchMock.mockResolvedValueOnce(
    jsonResponse({
      data: [
        groupResource('2', 'Region A', 'Group::Region', '2', '1'),
        groupResource('3', 'Region B', 'Group::Region', '3', '1'),
      ],
    }),
  );
  // second BFS level: children of groups 2 and 3
  fetchMock.mockResolvedValueOnce(
    jsonResponse({
      data: [groupResource('4', 'Stamm X', 'Group::Stamm', '2', '2')],
    }),
  );
  // third BFS level: no more children -> terminates the loop
  fetchMock.mockResolvedValueOnce(jsonResponse({ data: [] }));

  const sut = new HitobitoGroupsService(API_URL, API_TOKEN);
  const groups = await sut.findFor(principal([role({ groupId: '1', permissions: ['layer_and_below_full'] })]));

  // group 1 is only fetched once (as the role's own group) since it's
  // already known to be its own layer root — no redundant re-fetch.
  expect(fetchMock).toHaveBeenCalledTimes(4);
  expect(groups).toEqual([
    { id: '1', name: 'Bund', type: 'Group::Bund', parentId: null, layerGroupId: '1' },
    { id: '2', name: 'Region A', type: 'Group::Region', parentId: '1', layerGroupId: '2' },
    { id: '3', name: 'Region B', type: 'Group::Region', parentId: '1', layerGroupId: '3' },
    { id: '4', name: 'Stamm X', type: 'Group::Stamm', parentId: '2', layerGroupId: '2' },
  ]);

  const firstLevelUrl = new URL(fetchMock.mock.calls[1][0] as string);
  expect(firstLevelUrl.searchParams.get('filter[parent_id][eq]')).toBe('1');

  const secondLevelUrl = new URL(fetchMock.mock.calls[2][0] as string);
  expect(secondLevelUrl.searchParams.get('filter[parent_id][eq]')).toBe('2,3');
});

test("expands to the role's enclosing layer (not the role's own group) when the role is on a non-layer group", async () => {
  // role's own group: a non-layer office group, nested under layer "1"
  fetchMock.mockResolvedValueOnce(
    jsonResponse({
      data: [groupResource('779', 'Bundesamt', 'Group::Bundesgeschaeftsstelle', '1', '1')],
    }),
  );
  // the enclosing layer itself, fetched separately since it wasn't already known
  fetchMock.mockResolvedValueOnce(jsonResponse({ data: [groupResource('1', 'Bund', 'Group::Bund')] }));
  // BFS from the layer (1), not from 779, which has no children of its own
  fetchMock.mockResolvedValueOnce(
    jsonResponse({
      data: [groupResource('2', 'Region A', 'Group::Region', '2', '1')],
    }),
  );
  fetchMock.mockResolvedValueOnce(jsonResponse({ data: [] }));

  const sut = new HitobitoGroupsService(API_URL, API_TOKEN);
  const groups = await sut.findFor(principal([role({ groupId: '779', permissions: ['layer_and_below_full'] })]));

  expect(groups).toEqual([
    {
      id: '779',
      name: 'Bundesamt',
      type: 'Group::Bundesgeschaeftsstelle',
      parentId: '1',
      layerGroupId: '1',
    },
    { id: '1', name: 'Bund', type: 'Group::Bund', parentId: null, layerGroupId: '1' },
    { id: '2', name: 'Region A', type: 'Group::Region', parentId: '1', layerGroupId: '2' },
  ]);

  const layerFetchUrl = new URL(fetchMock.mock.calls[1][0] as string);
  expect(layerFetchUrl.searchParams.get('filter[id][eq]')).toBe('1');

  const subtreeUrl = new URL(fetchMock.mock.calls[2][0] as string);
  expect(subtreeUrl.searchParams.get('filter[parent_id][eq]')).toBe('1');
});

test.each(['layer_full', 'layer_read'])("%s expands only the role's own layer", async (permission) => {
  // role's own group: an office group inside layer "1"
  fetchMock.mockResolvedValueOnce(
    jsonResponse({ data: [groupResource('10', 'Vorstand', 'Group::Vorstand', '1', '1')] }),
  );
  fetchMock.mockResolvedValueOnce(jsonResponse({ data: [groupResource('1', 'Stamm', 'Group::Stamm')] }));
  fetchMock.mockResolvedValueOnce(
    jsonResponse({
      data: [
        groupResource('11', 'Mitglieder', 'Group::Mitglieder', '1', '1'),
        groupResource('2', 'Lower Layer', 'Group::Stamm', '2', '1'),
      ],
    }),
  );
  fetchMock.mockResolvedValueOnce(jsonResponse({ data: [] }));

  const sut = new HitobitoGroupsService(API_URL, API_TOKEN);
  const groups = await sut.findFor(principal([role({ groupId: '10', permissions: [permission] })]));

  expect(groups.map((g) => g.id)).toEqual(['10', '1', '11']);
  // the lower layer is not descended into
  const lastUrl = new URL(fetchMock.mock.calls[3][0] as string);
  expect(lastUrl.searchParams.get('filter[parent_id][eq]')).toBe('11');
});

test('layer_and_below_read_details expands the full subtree', async () => {
  fetchMock.mockResolvedValueOnce(jsonResponse({ data: [groupResource('1', 'Bezirk', 'Group::Bezirk')] }));
  fetchMock.mockResolvedValueOnce(jsonResponse({ data: [groupResource('2', 'Stamm', 'Group::Stamm', '2', '1')] }));
  fetchMock.mockResolvedValueOnce(jsonResponse({ data: [] }));

  const sut = new HitobitoGroupsService(API_URL, API_TOKEN);
  const groups = await sut.findFor(principal([role({ groupId: '1', permissions: ['layer_and_below_read_details'] })]));

  expect(groups.map((g) => g.id)).toEqual(['1', '2']);
});

test('follows pagination links and deduplicates groups shared by multiple roles', async () => {
  fetchMock.mockResolvedValueOnce(
    jsonResponse({
      data: [groupResource('1', 'Group One', 'Group::Foo')],
      links: { next: `${API_URL}/api/groups?page=2` },
    }),
  );
  fetchMock.mockResolvedValueOnce(jsonResponse({ data: [groupResource('2', 'Group Two', 'Group::Foo')] }));

  const sut = new HitobitoGroupsService(API_URL, API_TOKEN);
  const groups = await sut.findFor(
    principal([
      role({ groupId: '1', permissions: ['contact_data'] }),
      role({ groupId: '2', permissions: ['contact_data'] }),
    ]),
  );

  expect(fetchMock).toHaveBeenCalledTimes(2);
  expect(groups).toEqual([
    { id: '1', name: 'Group One', type: 'Group::Foo', parentId: null, layerGroupId: '1' },
    { id: '2', name: 'Group Two', type: 'Group::Foo', parentId: null, layerGroupId: '2' },
  ]);
});

test('fetches the remaining pages concurrently when the API reports a total', async () => {
  fetchMock.mockResolvedValueOnce(
    jsonResponse({
      data: [groupResource('1', 'One', 'Group::Foo')],
      links: { next: `${API_URL}/api/groups?page[number]=2` },
      meta: { stats: { total: { count: 3 } } },
    }),
  );
  fetchMock.mockImplementation(async (url: URL) =>
    jsonResponse({ data: [groupResource(url.searchParams.get('page[number]') ?? '?', 'P', 'Group::Foo')] }),
  );

  const sut = new HitobitoGroupsService(API_URL, API_TOKEN);
  const groups = await sut.findFor(principal([role({ groupId: '1', permissions: ['contact_data'] })]));

  expect(fetchMock).toHaveBeenCalledTimes(3);
  expect(groups.map((g) => g.id).sort()).toEqual(['1', '2', '3']);
});

test('caches resolved groups per principal instead of refetching on every call', async () => {
  fetchMock.mockResolvedValueOnce(
    jsonResponse({
      data: [groupResource('1', 'Bundesamt', 'Group::Bundesamt')],
    }),
  );

  const sut = new HitobitoGroupsService(API_URL, API_TOKEN);
  const p = principal([role({ groupId: '1', permissions: ['contact_data'] })]);

  const first = await sut.findFor(p);
  const second = await sut.findFor(p);

  expect(fetchMock).toHaveBeenCalledTimes(1);
  expect(second).toEqual(first);
});

test('refetches once the cache TTL has elapsed', async () => {
  fetchMock.mockResolvedValue(
    jsonResponse({
      data: [groupResource('1', 'Bundesamt', 'Group::Bundesamt')],
    }),
  );

  const sut = new HitobitoGroupsService(API_URL, API_TOKEN, -1);
  const p = principal([role({ groupId: '1', permissions: ['contact_data'] })]);

  await sut.findFor(p);
  await sut.findFor(p);

  expect(fetchMock).toHaveBeenCalledTimes(2);
});

test('serves a stale entry immediately and refreshes it once in the background', async () => {
  let release: (r: unknown) => void = () => {};
  fetchMock.mockResolvedValueOnce(jsonResponse({ data: [groupResource('1', 'Alt', 'Group::Bundesamt')] }));

  const sut = new HitobitoGroupsService(API_URL, API_TOKEN, -1, 60_000);
  const p = principal([role({ groupId: '1', permissions: ['contact_data'] })]);
  await sut.findFor(p);

  fetchMock.mockReturnValueOnce(new Promise((resolve) => (release = resolve)));
  const [first, second] = await Promise.all([sut.findFor(p), sut.findFor(p)]);

  expect(first.map((g) => g.name)).toEqual(['Alt']);
  expect(second.map((g) => g.name)).toEqual(['Alt']);
  expect(fetchMock).toHaveBeenCalledTimes(2); // one initial + a single shared refresh

  release(jsonResponse({ data: [groupResource('1', 'Neu', 'Group::Bundesamt')] }));
  await new Promise((r) => setImmediate(r));
  fetchMock.mockResolvedValue(jsonResponse({ data: [groupResource('1', 'Neu', 'Group::Bundesamt')] }));
  expect((await sut.findFor(p)).map((g) => g.name)).toEqual(['Neu']);
});

test('keeps serving the stale entry when the background refresh fails', async () => {
  fetchMock.mockResolvedValueOnce(jsonResponse({ data: [groupResource('1', 'Alt', 'Group::Bundesamt')] }));
  const sut = new HitobitoGroupsService(API_URL, API_TOKEN, -1, 60_000);
  const p = principal([role({ groupId: '1', permissions: ['contact_data'] })]);
  await sut.findFor(p);

  fetchMock.mockResolvedValueOnce(jsonResponse({}, false));
  expect((await sut.findFor(p)).map((g) => g.name)).toEqual(['Alt']);
});

test('throws when the Hitobito API responds with an error status', async () => {
  fetchMock.mockResolvedValueOnce(jsonResponse({}, false));

  const sut = new HitobitoGroupsService(API_URL, API_TOKEN);

  await expect(sut.findFor(principal([role({ groupId: '1' })]))).rejects.toThrow(/500/);
});
