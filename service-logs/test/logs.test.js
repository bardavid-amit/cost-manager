/*
 * Unit tests for service-logs. All database calls are mocked.
 */
// Mark this as a test run before the app is loaded, so it does not connect to MongoDB
process.env.NODE_ENV = 'test';
const { describe, it, before, after, beforeEach, mock } = require('node:test');
const assert = require('node:assert');
const Log = require('../models/log.model');
const app = require('../index');

// Keep Pino's JSON lines out of the test report
const originalWrite = process.stdout.write.bind(process.stdout);
process.stdout.write = (chunk, ...rest) => (
    String(chunk).startsWith('{"level":') ? true : originalWrite(chunk, ...rest)
);

describe('service-logs', () => {
    let server, baseUrl;

    // Start the app on a random free port
    before((t, done) => {
        server = app.listen(0, () => {
            baseUrl = `http://127.0.0.1:${server.address().port}`;
            done();
        });
    });
    after(() => server.close());

    // Never write log documents to a real database
    beforeEach(() => {
        mock.restoreAll();
        mock.method(Log, 'create', async () => ({}));
    });

    // Verifies: GET /api/logs returns the stored logs
    it('GET /api/logs returns the stored logs', async () => {
        const stored = [{ level: 30, msg: 'hello' }];
        mock.method(Log, 'find', () => ({ sort: async () => stored }));
        const res = await fetch(`${baseUrl}/api/logs`);
        assert.strictEqual(res.status, 200);
        assert.deepStrictEqual(await res.json(), stored);
    });

    // Verifies: a database failure returns a clean 500
    it('a database failure returns a clean 500', async () => {
        mock.method(Log, 'find', () => ({
            sort: async () => {
                throw new Error('secret internal detail');
            }
        }));
        // The internal error text must not reach the client
        const res = await fetch(`${baseUrl}/api/logs`);
        assert.strictEqual(res.status, 500);
        assert.deepStrictEqual(await res.json(), { id: 'LOGS_FETCH_ERROR', message: 'Failed to fetch logs' });
    });

    // Verifies: unknown route returns { id, message }
    it('unknown route returns { id, message }', async () => {
        const res = await fetch(`${baseUrl}/api/nope`);
        assert.strictEqual(res.status, 404);
        assert.strictEqual((await res.json()).id, 'NOT_FOUND');
    });

    // Verifies: malformed JSON returns { id, message }
    it('malformed JSON returns { id, message }', async () => {
        const res = await fetch(`${baseUrl}/api/logs`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: '{bad'
        });
        // The parser error must come back in the standard error format
        assert.strictEqual(res.status, 400);
        assert.strictEqual((await res.json()).id, 'INVALID_JSON');
    });
});
