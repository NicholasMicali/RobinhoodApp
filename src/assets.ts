export type AssetKind = 'equity' | 'crypto';
export type Asset = { kind: AssetKind; symbol: string };

export function assetHref(asset: Asset) {
  return `/holdings/${asset.kind}/${encodeURIComponent(asset.symbol)}`;
}

export function assetFromPath(path: string): Asset | null {
  const [, root, kind, segment, ...rest] = path.split('/');
  if (root !== 'holdings' || (kind !== 'equity' && kind !== 'crypto') || !segment || rest.length) return null;
  try {
    const symbol = decodeURIComponent(segment).toUpperCase();
    return /^[A-Z0-9][A-Z0-9./_$^-]{0,31}$/.test(symbol) ? { kind, symbol } : null;
  } catch {
    return null;
  }
}
