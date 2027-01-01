import { appUrl } from './support/http';

test('HEAD / sends the status without a response body', async () => {
  const response = await fetch(appUrl('/'), { method: 'HEAD' });
  expect(response.status).toBe(200);
  expect(await response.text()).toBe('');
});
