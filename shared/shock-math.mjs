/** @typedef {{id: string; label: string; assets: string[]}} ShockTarget */
/** @typedef {{name: string; stale: boolean; positions: {id: string; value: number | null}[] | null}} ShockAccount */

/**
 * @param {ShockAccount[]} accounts
 * @param {ShockTarget} target
 * @param {number} percent
 */
export function calculateShock(accounts, target, percent) {
  const ids = new Set(target.assets);
  const rows = accounts.map(account => {
    const positions = (account.positions ?? []).filter(position => ids.has(position.id));
    const covered = positions.filter(position => position.value !== null);
    const exposure = covered.reduce((sum, position) => sum + position.value, 0);
    const unavailable = account.positions === null || (positions.length > 0 && !covered.length);
    return {
      name: account.name,
      stale: account.stale,
      missing: positions.length - covered.length,
      exposure: unavailable ? null : exposure,
      impact: unavailable ? null : exposure * percent / 100,
    };
  });
  const known = rows.filter(row => row.impact !== null);
  return {
    rows,
    total: known.length ? known.reduce((sum, row) => sum + row.impact, 0) : null,
    partial: rows.some(row => row.impact === null || row.missing > 0 || row.stale),
  };
}
