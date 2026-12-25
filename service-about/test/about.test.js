/*
 * Unit tests for service-about. All database calls are mocked.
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

describe('service-about', () => {
    let server, baseUrl, saveLog, lines;

    // Start the app on a random free port
    before((t, done) => {
        server = app.listen(0, () => {
            baseUrl = `http://127.0.0.1:${server.address().port}`;
            done();
        });
    });
    after(() => server.close());

    // Capture log documents instead of writing them to MongoDB
    beforeEach(() => {
        mock.restoreAll();
        lines = [];
        saveLog = mock.method(Log, 'create', async (doc) => lines.push(doc));
    });

    // Verifies: GET /api/about returns only first_name and last_name
    it('GET /api/about returns only first_name and last_name', async () => {
        const res = await fetch(`${baseUrl}/api/about`);
        assert.strictEqual(res.status, 200);
        // Both team members, with no properties besides the two names
        assert.deepStrictEqual(await res.json(), [
            { first_name: 'Amit', last_name: 'Bar David' },
            { first_name: 'Ben', last_name: 'Kahlon' }
        ]);
    });

    // Verifies: Pino saves the request log and the endpoint log to MongoDB
    it('Pino saves the request log and the endpoint log to MongoDB', async () => {
        await fetch(`${baseUrl}/api/about`);
        assert.strictEqual(saveLog.mock.callCount(), 2);
        // Each document has exactly the expected fields, with no pid or hostname
        for (const doc of lines) {
            // Compare the sorted property names of the saved document
            assert.deepStrictEqual(Object.keys(doc).sort(),
                ['level', 'method', 'msg', 'service', 'time', 'url']);
            assert.strictEqual(doc.level, 30);
            assert.strictEqual(doc.service, 'service-about');
        }
        assert.strictEqual(lines[1].msg, 'Accessed endpoint GET /api/about');
    });

    // Verifies: Pino output contains level and time only once
    it('Pino output contains level and time only once', async () => {
        const output = [];
        const spy = mock.method(process.stdout, 'write', (chunk) => output.push(String(chunk)) > 0);
        const { logEvent } = require('../logger');
        await logEvent('service-about', null, 'single keys', 50);
        spy.mock.restore();
        // Inspect the raw text, since JSON.parse would hide duplicate keys
        const line = output.find((text) => text.includes('single keys'));
        assert.strictEqual(line.match(/"level":/g).length, 1);
        assert.strictEqual(line.match(/"time":/g).length, 1);
    });

    // Verifies: unknown route returns { id, message }
    it('unknown route returns { id, message }', async () => {
        const res = await fetch(`${baseUrl}/api/nope`);
        assert.strictEqual(res.status, 404);
        assert.deepStrictEqual(Object.keys(await res.json()), ['id', 'message']);
    });

    // Verifies: malformed JSON returns { id, message }
    it('malformed JSON returns { id, message }', async () => {
        const res = await fetch(`${baseUrl}/api/about`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: '{bad'
        });
        // The parser error must come back in the standard error format
        assert.strictEqual(res.status, 400);
        assert.strictEqual((await res.json()).id, 'INVALID_JSON');
    });
});
