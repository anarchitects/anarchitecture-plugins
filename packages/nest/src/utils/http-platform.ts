// SPDX-License-Identifier: MIT
/** Only independently implemented and verified selections are exposed. */
export const httpPlatforms = {
  node: {
    packageName: '@nestjs/platform-node',
    runtime: '>=12.3.0 <13',
    adapter: 'NodeAdapter',
    application: 'NestNodeApplication',
    label: 'Node',
    requiresReady: false,
  },
  express: {
    packageName: '@nestjs/platform-express',
    runtime: '>=12.0.1 <13',
    adapter: 'ExpressAdapter',
    application: 'NestExpressApplication',
    label: 'Express',
    requiresReady: false,
  },
  fastify: {
    packageName: '@nestjs/platform-fastify',
    runtime: '>=12.0.1 <13',
    adapter: 'FastifyAdapter',
    application: 'NestFastifyApplication',
    label: 'Fastify',
    requiresReady: true,
  },
} as const;

export type HttpPlatform = keyof typeof httpPlatforms;

export function isHttpPlatform(value: unknown): value is HttpPlatform {
  return value === 'node' || value === 'express' || value === 'fastify';
}
