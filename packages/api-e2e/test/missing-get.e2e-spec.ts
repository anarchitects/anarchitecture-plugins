import { appUrl } from './support/http';

test('GET /absent returns a Nest JSON error', async () => {
  const response = await fetch(appUrl('/absent'), { method: 'GET' });
  expect(response.status).toBe(404);
  expect(await response.json()).toMatchObject({
    statusCode: 404,
    message: 'Cannot GET /absent',
  });
});
