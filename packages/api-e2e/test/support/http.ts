export function appUrl(path: string): URL {
  const origin = process.env.NEST_E2E_URL;
  if (!origin) throw new Error('Run the HTTP E2E project through Nx.');
  const url = new URL(path, origin);
  if (url.origin !== origin) throw new Error('Expected an application path.');
  return url;
}
