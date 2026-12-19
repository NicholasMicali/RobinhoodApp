export function projectBalances(start: number, contribution: number, rates: number[], months: number, targets: number[]) {
  const growth = rates.map(rate => (1 + rate / 100) ** (1 / 12));
  const balances = rates.map(() => start);
  const milestones: (number | null)[][] = rates.map(() => targets.map(target => start >= target ? 0 : null));
  const points: Record<string, number>[] = [{ month: 0, ...Object.fromEntries(balances.map((value, i) => [`rate${i}`, value])) }];
  for (let month = 1; month <= months; month++) {
    const point: Record<string, number> = { month };
    for (let i = 0; i < balances.length; i++) {
      balances[i] = balances[i] * growth[i] + contribution;
      for (let j = 0; j < targets.length; j++) {
        if (milestones[i][j] === null && balances[i] + 1e-7 >= targets[j]) milestones[i][j] = month;
      }
      point[`rate${i}`] = balances[i];
    }
    points.push(point);
  }
  return { points, milestones, balances };
}
