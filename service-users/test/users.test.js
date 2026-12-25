/*
 * Unit tests for service-users. All database calls are mocked.
 */
// Mark this as a test run before the app is loaded, so it does not connect to MongoDB
process.env.NODE_ENV = 'test';
const { describe, it, before, after, beforeEach, mock } = require('node:test');
const assert = require('node:assert');
const Log = require('../models/log.model');
const User = require('../models/user.model');
const Cost = require('../models/cost.model');
const app = require('../index');

// Keep Pino's JSON lines out of the test report
const originalWrite = process.stdout.write.bind(process.stdout);
process.stdout.write = (chunk, ...rest) => (
    String(chunk).startsWith('{"level":') ? true : originalWrite(chunk, ...rest)
);

describe('service-users', () => {
    let server, baseUrl;
    const valid = { id: 5, first_name: 'Test', last_name: 'User', birthday: '2000-01-01' };

    // Helper that posts a raw body to /api/add and parses the JSON reply
    async function add(body, contentType = 'application/json') {
        // Send the body unmodified so invalid JSON can be tested too
        const res = await fetch(`${baseUrl}/api/add`, {
            method: 'POST',
            headers: { 'Content-Type': contentType },
            body
        });
        return { status: res.status, data: await res.json() };
    }

    // Start the app on a random free port
    before((t, done) => {
        server = app.listen(0, () => {
            baseUrl = `http://127.0.0.1:${server.address().port}`;
            done();
        });
    });
    after(() => server.close());

    // Default mocks: no existing user, and saving succeeds
    beforeEach(() => {
        mock.restoreAll();
        mock.method(Log, 'create', async () => ({}));
        mock.method(User, 'findOne', async () => null);
        mock.method(User, 'create', async (doc) => doc);
    });

    // Verifies: POST /api/add creates a user
    it('POST /api/add creates a user', async () => {
        const { status, data } = await add(JSON.stringify(valid));
        assert.strictEqual(status, 201);
        assert.deepStrictEqual(data, { ...valid, birthday: '2000-01-01T00:00:00.000Z' });
    });

    // Verifies: POST /api/add rejects a duplicate id
    it('POST /api/add rejects a duplicate id', async () => {
        mock.method(User, 'findOne', async () => valid);
        const { status, data } = await add(JSON.stringify(valid));
        assert.strictEqual(status, 409);
        assert.strictEqual(data.id, 'USER_EXISTS');
    });

    // One test per validation branch of the endpoint
    const invalidCases = [
        ['missing fields', { id: 5 }, 'MISSING_PARAMETERS'],
        ['non-numeric id', { ...valid, id: 'abc' }, 'INVALID_USER_ID'],
        ['invalid name', { ...valid, first_name: '   ' }, 'INVALID_NAME'],
        ['invalid birthday', { ...valid, birthday: 'not a date' }, 'INVALID_BIRTHDAY'],
        // Ids that are numeric-looking but not integers
        ['an empty id', { ...valid, id: '' }, 'INVALID_USER_ID'],
        ['a fractional id', { ...valid, id: 1.5 }, 'INVALID_USER_ID'],
        ['an array id', { ...valid, id: [5] }, 'INVALID_USER_ID'],
        // Birthdays of the wrong type, off the calendar, or in the future
        ['a boolean birthday', { ...valid, birthday: true }, 'INVALID_BIRTHDAY'],
        ['an impossible birthday', { ...valid, birthday: '2023-02-31' }, 'INVALID_BIRTHDAY'],
        ['a future birthday', { ...valid, birthday: '2999-01-01' }, 'INVALID_BIRTHDAY']
    ];
    for (const [name, body, errorId] of invalidCases) {
        // Verifies: the request is rejected with the expected error id
        it(`POST /api/add rejects ${name}`, async () => {
            const { status, data } = await add(JSON.stringify(body));
            assert.strictEqual(status, 400);
            assert.strictEqual(data.id, errorId);
            assert.ok(data.message);
        });
    }

    // Verifies: POST /api/add rejects malformed JSON
    it('POST /api/add rejects malformed JSON', async () => {
        const { status, data } = await add('{bad');
        assert.strictEqual(status, 400);
        assert.deepStrictEqual(data, { id: 'INVALID_JSON', message: 'Request body is not valid JSON' });
    });

    // Verifies: POST /api/add rejects a non-JSON Content-Type
    it('POST /api/add rejects a non-JSON Content-Type', async () => {
        const { status, data } = await add('hello', 'text/plain');
        assert.strictEqual(status, 400);
        assert.strictEqual(data.id, 'INVALID_CONTENT_TYPE');
    });

    // Verifies: GET /api/users returns all users
    it('GET /api/users returns all users', async () => {
        mock.method(User, 'find', async () => [valid]);
        const res = await fetch(`${baseUrl}/api/users`);
        assert.strictEqual(res.status, 200);
        assert.deepStrictEqual(await res.json(), [valid]);
    });

    // Verifies: GET /api/users returns a clean 500 on a database failure
    it('GET /api/users returns a clean 500 on a database failure', async () => {
        mock.method(User, 'find', async () => {
            throw new Error('secret internal detail');
        });
        // Only the generic message may be returned
        const res = await fetch(`${baseUrl}/api/users`);
        assert.strictEqual(res.status, 500);
        assert.deepStrictEqual(await res.json(),
            { id: 'USERS_FETCH_ERROR', message: 'Failed to fetch users' });
    });

    // Verifies: GET /api/users/:id returns the user with the total of their costs
    it('GET /api/users/:id returns the user with the total of their costs', async () => {
        mock.method(User, 'findOne', async () => valid);
        mock.method(Cost, 'find', async () => [{ sum: 10 }, { sum: 15.5 }]);
        const res = await fetch(`${baseUrl}/api/users/5`);
        assert.strictEqual(res.status, 200);
        // The total is the sum of the two mocked costs
        assert.deepStrictEqual(await res.json(),
            { id: 5, first_name: 'Test', last_name: 'User', total: 25.5 });
    });

    // Verifies: GET /api/users/:id returns 404 for an unknown user
    it('GET /api/users/:id returns 404 for an unknown user', async () => {
        const res = await fetch(`${baseUrl}/api/users/404`);
        assert.strictEqual(res.status, 404);
        assert.strictEqual((await res.json()).id, 'USER_NOT_FOUND');
    });

    // Verifies: a hexadecimal spelling of a real id is not accepted
    it('GET /api/users/:id rejects a hexadecimal id', async () => {
        const res = await fetch(`${baseUrl}/api/users/0x1E0F3`);
        assert.strictEqual(res.status, 400);
        assert.strictEqual((await res.json()).id, 'INVALID_USER_ID');
        // The request must be rejected before the database is queried
        assert.strictEqual(User.findOne.mock.callCount(), 0);
    });

    // Verifies: GET /api/users/:id rejects a non-numeric id
    it('GET /api/users/:id rejects a non-numeric id', async () => {
        const res = await fetch(`${baseUrl}/api/users/abc`);
        assert.strictEqual(res.status, 400);
        assert.strictEqual((await res.json()).id, 'INVALID_USER_ID');
    });
});
