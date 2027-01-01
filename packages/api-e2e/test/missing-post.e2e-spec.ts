import { appUrl } from './support/http';

test('POST /absent returns a Nest JSON error', async () => {
  const response = await fetch(appUrl('/absent'), { method: 'POST' });
  expect(response.status).toBe(404);
  expect(await response.json()).toMatchObject({
    statusCode: 404,
    message: 'Cannot POST /absent',
  });
});
