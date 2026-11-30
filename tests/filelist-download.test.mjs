import assert from 'node:assert/strict';
import test from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { createFilelistService } from '../server/filelist-service.mjs';

test('FileList enforces the torrent size limit even without a Content-Length header', async t => {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  db.exec('CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT)');
  let cancelled = false;
  const service = createFilelistService({
    db,
    env: { FILELIST_USERNAME: 'test', FILELIST_PASSKEY: 'test' },
    fetchImpl: async url => {
      if (url.pathname === '/api.php') return Response.json([{
        id: '123', name: 'Example.Movie.2026', download_link: 'https://filelist.io/download.php?id=123'
      }]);
      assert.equal(url.pathname, '/download.php');
      return new Response(new ReadableStream({
        pull(controller) { controller.enqueue(new Uint8Array(1_000_000)); },
        cancel() { cancelled = true; }
      }));
    }
  });
  await service.search('Example Movie', 'viewer');
  await assert.rejects(service.torrentFor('viewer', '123'), { status: 502, message: 'Torrent file too large' });
  assert.equal(cancelled, true);
});
