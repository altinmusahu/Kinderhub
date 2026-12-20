// Parent links (/p/<token>) carry a single-use credential in the path: never send it to
// analytics or logs. Every other URL is returned unchanged.
export function redactParentLink(url: string): string {
  return url.replace(/\/p\/[^/?#]+/, "/p/[token]")
}
