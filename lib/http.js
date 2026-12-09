/** @param {unknown} value @param {number} status */
export function privateJson(value, status = 200) {
  return Response.json(value, {
    status,
    headers: {
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}

/**
 * Reads a UTF-8 request stream up to a byte limit. Callers define their own
 * content type, origin, JSON shape, and error responses.
 * @param {Request} request
 * @param {number} maxBytes
 * @param {{missing: () => Error, oversized: () => Error}} errors
 */
export async function readUtf8Body(request, maxBytes, {missing, oversized}) {
  const reader = request.body?.getReader();
  if (!reader) throw missing();

  const decoder = new TextDecoder();
  let bytes = 0;
  let text = '';
  for (;;) {
    const {done, value} = await reader.read();
    if (done) return text + decoder.decode();

    bytes += value.byteLength;
    if (bytes > maxBytes) {
      await reader.cancel();
      throw oversized();
    }
    text += decoder.decode(value, {stream: true});
  }
}
