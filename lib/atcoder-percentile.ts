// AtCoder Algorithm rating distribution, sampled 2026-12-15.
// https://atcoder.jp/users/tourist?graph=dist
// Each pair is the lower edge of a rating band and the number of users at or above it.
const distribution = [
  [0, 125246], [1, 125246], [2, 125246], [3, 116805], [4, 108099],
  [5, 107210], [7, 104646], [9, 100498], [12, 96569], [15, 93351],
  [19, 90095], [25, 86274], [32, 82507], [42, 78165], [54, 73904],
  [69, 69646], [89, 65040], [114, 60516], [147, 55858], [188, 51234],
  [242, 46571], [311, 42162], [400, 38048], [500, 33607], [600, 29606],
  [700, 25766], [800, 22397], [900, 18794], [1000, 15852], [1100, 13326],
  [1200, 11243], [1300, 9019], [1400, 7337], [1500, 5986], [1600, 4906],
  [1700, 3784], [1800, 2896], [1900, 2251], [2000, 1754], [2100, 964],
  [2200, 662], [2300, 482], [2400, 348], [2500, 242], [2600, 175],
  [2700, 125], [2800, 98], [2900, 67], [3000, 42], [3100, 28],
  [3200, 18], [3300, 14], [3400, 8], [3500, 6], [3600, 4],
]

export function atcoderTopPercent(rating:number) {
  const total = distribution[0][1]
  const next = distribution.findIndex(([lower])=>lower>rating)
  if (next===0) return 100
  // The last band has no published upper bound or finer breakdown.
  if (next===-1) return 100*distribution.at(-1)![1]/total
  const [lower,count] = distribution[next-1]
  const [upper,remaining] = distribution[next]
  return 100*(count-(count-remaining)*(rating-lower)/(upper-lower))/total
}
