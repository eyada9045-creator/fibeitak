/* www → apex, in one place at the edge.
   The apex is the canonical host (every canonical tag, hreflang and sitemap URL says masar.us.ci),
   so a request that arrives on www is answered with a permanent redirect to the same path and
   query on the apex rather than a second copy of the page. */
export async function onRequest(context) {
  const url = new URL(context.request.url);
  if (url.hostname.startsWith('www.')) {
    const apex = url.hostname.slice(4);
    const target = new URL(url.pathname + url.search, `https://${apex}`);
    return Response.redirect(target.toString(), 301);
  }
  return context.next();
}
