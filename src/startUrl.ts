/** `pathname` without its final slash, unless it is the app's own root (`base`, which ends in one). */
export function trimSlash(pathname: string, base: string): string {
  return pathname === base ? pathname : pathname.replace(/(?<=[^/])\/+$/, '');
}
