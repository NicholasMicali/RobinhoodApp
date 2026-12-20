export const macroMetrics = /** @type {const} */ ({
  CPIAUCSL: { title: 'Headline CPI inflation', detail: 'Year-over-year change in the seasonally adjusted CPI', unit: '%', transform: 'yearAgo', source: 'U.S. Bureau of Labor Statistics' },
  UNRATE: { title: 'Unemployment rate', detail: 'Seasonally adjusted share of the labor force', unit: '%', transform: 'level', source: 'U.S. Bureau of Labor Statistics' },
  PAYEMS: { title: 'Nonfarm payroll change', detail: 'Month-over-month change in seasonally adjusted employment', unit: 'k jobs', transform: 'priorMonth', source: 'U.S. Bureau of Labor Statistics' },
  BAMLH0A0HYM2: { title: 'High-yield credit spread', detail: 'ICE BofA US High Yield Index option-adjusted spread', unit: 'bps', transform: 'basisPoints', source: 'ICE Data Indices, LLC' },
  PCEPILFE: { title: 'Core PCE inflation', detail: 'Year-over-year change in consumer prices excluding food and energy', unit: '%', transform: 'yearAgo', source: 'U.S. Bureau of Economic Analysis' },
  ICSA: { title: 'Initial jobless claims', detail: 'Weekly seasonally adjusted initial unemployment claims', unit: 'k claims', transform: 'thousands', source: 'U.S. Employment and Training Administration' },
  DFII10: { title: '10-year real Treasury yield', detail: 'Inflation-indexed 10-year Treasury constant maturity yield', unit: '%', transform: 'level', source: 'Federal Reserve Board' },
  NFCI: { title: 'Financial conditions', detail: 'Chicago Fed NFCI · Positive readings indicate tighter-than-average conditions', unit: 'index', transform: 'level', source: 'Federal Reserve Bank of Chicago' },
});

export const blsReleases = [
  { title: 'Consumer Price Index', url: 'https://www.bls.gov/schedule/news_release/cpi.htm' },
  { title: 'Employment Situation', url: 'https://www.bls.gov/schedule/news_release/empsit.htm' },
];
export const fredSeriesUrl = id => 'https://fred.stlouisfed.org/series/' + id;
