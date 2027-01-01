// SPDX-License-Identifier: MIT
import { Server } from 'node:http';

// Loaded only in the bootstrap child. Keep the public listen overloads used by
// Nest and Fastify, but never let a test bind a fixed port or a public interface.
process.once('disconnect', () => process.exit(1));
const host = '127.0.0.1';
let assignedPort: number | undefined;
Server.prototype.listen = new Proxy(Server.prototype.listen, {
  apply(listen, server: Server, args) {
    const [first, ...rest] = args;
    const options =
      typeof first === 'object' && first !== null ? first : { port: first };
    // Fastify may mirror its localhost listener on IPv6 after IPv4 binds.
    if (assignedPort && options.port === assignedPort && options.host === '::1')
      return Reflect.apply(listen, server, [
        { host: '::1', port: assignedPort },
      ]);
    if (
      assignedPort ||
      String(options.port) !== '0' ||
      options.path ||
      options.fd !== undefined
    )
      throw new Error(
        'HTTP E2E requires the Nest bootstrap to listen on process.env.PORT (0).'
      );
    server.once('listening', () => {
      const address = server.address();
      if (address && typeof address !== 'string' && address.address === host) {
        assignedPort = address.port;
        process.send?.({ type: 'nest-http-listening', port: assignedPort });
      }
    });
    const callback = rest.find((arg) => typeof arg === 'function');
    const backlog = rest.find((arg) => typeof arg === 'number');
    return Reflect.apply(listen, server, [
      { backlog, ...options, host, port: 0 },
      ...(callback ? [callback] : []),
    ]);
  },
});
