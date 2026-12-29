// Messages over a peer connection: 4 bytes of length, then JSON.
export const SMALL = 4 * 1024; // all a stranger may send
export const LARGE = 12 * 1024 * 1024;

export function write(connection, message) {
  const body = Buffer.from(JSON.stringify(message));
  const head = Buffer.alloc(4);
  head.writeUInt32BE(body.length);
  connection.write(Buffer.concat([head, body]));
}

export function read(connection, limit, onMessage) {
  let buffered = Buffer.alloc(0);
  connection.on('data', (chunk) => {
    buffered = Buffer.concat([buffered, chunk]);
    while (buffered.length >= 4) {
      const size = buffered.readUInt32BE(0);
      if (size > limit()) return connection.destroy();
      if (buffered.length < 4 + size) return;
      const body = buffered.subarray(4, 4 + size);
      buffered = buffered.subarray(4 + size);
      try {
        onMessage(JSON.parse(body.toString('utf8')));
      } catch {
        return connection.destroy();
      }
    }
  });
}
