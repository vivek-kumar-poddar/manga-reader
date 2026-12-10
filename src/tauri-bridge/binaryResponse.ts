export function toArrayBuffer(response: unknown, allowNumericArray = false): ArrayBuffer | null {
  if (response instanceof ArrayBuffer) return response;
  if (response instanceof Uint8Array) {
    const { buffer, byteOffset, byteLength } = response;
    if (!(buffer instanceof ArrayBuffer)) return new Uint8Array(response).buffer;
    return byteOffset === 0 && byteLength === buffer.byteLength
      ? buffer
      : buffer.slice(byteOffset, byteOffset + byteLength);
  }
  return allowNumericArray && Array.isArray(response) ? new Uint8Array(response).buffer : null;
}
