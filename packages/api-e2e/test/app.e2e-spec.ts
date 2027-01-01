import { appUrl } from './support/http';

test('GET /', async () => {
  const response = await fetch(appUrl('/'));
  expect(response.status).toBe(200);
  expect(await response.text()).toBe('Hello World!');
});
