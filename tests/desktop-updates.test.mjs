import test from 'node:test';
import assert from 'node:assert/strict';
import updates from '../desktop/updates.cjs';

const { latestReleaseTag } = updates;
const releases = 'https://github.com/copiluratspurcat/crimsonfin/releases';

test('desktop updates use GitHub stable release metadata when available', async () => {
  assert.equal(await latestReleaseTag(async () => Response.json({ tag_name: 'v2.5.28' })), 'v2.5.28');
  await assert.rejects(latestReleaseTag(async () => Response.json({
    tag_name: 'v2.5.28', prerelease: true
  })), /stable CrimsonFin release/);
});

test('a rate-limited release check follows the official stable release URL', async () => {
  const calls = [];
  async function check(url) {
    calls.push(url);
    if (calls.length === 1) return new Response(null, { status: 429 });
    return { ok: true, url: releases + '/tag/v2.5.28' };
  }
  assert.equal(await latestReleaseTag(check), 'v2.5.28');
  assert.equal(calls.length, 2);
  assert.equal(calls[1], releases + '/latest');
  await assert.rejects(latestReleaseTag(async url => url.endsWith('/latest') && url.startsWith('https://api.')
    ? new Response(null, { status: 403 })
    : { ok: true, url: 'https://example.com/releases/tag/v2.5.28' }
  ), /stable CrimsonFin release/);
});
