// The caller has already checked the source against the site's image-host policy.
export async function serveImage(source, options, fetchImage = fetch) {
  const request = async (init) => {
    try {
      return await fetchImage(source, init);
    } catch {
      return null;
    }
  };

  const image = (response) => {
    const type = response?.headers.get("Content-Type");
    if (!response?.ok || !type?.toLowerCase().startsWith("image/")) return null;
    return new Response(response.body, {
      headers: {"Content-Type": type, "Cache-Control": "public,max-age=86400"}
    });
  };

  if (options) {
    const transformed = await request({cf: {image: options}});
    const optimized = image(transformed);
    if (optimized) return optimized;
  }

  // Use the original response to distinguish a removed image from a
  // transformation or upstream outage. Do not retry permanently missing files.
  const original = await request();
  const fallback = image(original);
  if (fallback) return fallback;

  const originalStatus = original?.status;
  const status = [403, 404, 410].includes(originalStatus)
    ? originalStatus
    : original?.ok ? 415 : 502;
  return new Response("Image unavailable", {
    status,
    headers: {"Content-Type": "text/plain;charset=UTF-8", "Cache-Control": "no-store"}
  });
}
