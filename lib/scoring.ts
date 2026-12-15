export const methods = {
  average: '平均Perf',
  exponential: '指数化Perfの平均',
  top5: '上位5回の平均Perf',
  finalRating: '終了時レート',
  exponentialTop12: '指数化Perfの上位12回合計',
  growth: '成長倍率',
  points: '順位ポイント',
  handicap: 'ハンデ戦',
  difference: '平均Perf − 開始時レート',
  penalty: '指数ペナルティ',
}
export type Method = keyof typeof methods

export const descriptions: Record<Method,string> = {
  average: 'すべての対象回のパフォーマンスを平均します。',
  exponential: '各回のPerfを1200で100点、400上がるごとに2倍に換算し、平均します。',
  top5: 'Perfが高い順に5回を平均します。5回未満なら参加した全回を使います。',
  finalRating: 'リーグ終了までに終了した最後のRatedコンテスト後のAtCoderレートが高い順です。開催中は直近のレートを使います。',
  exponentialTop12: '各回を 1000 × 2^(Perf / 400) で得点化し、上位12回を合計します。12回未満なら参加した全回を使います。',
  growth: 'AtCoderのアルゴリズム部門のレート分布を使い、開始時の上位％を現在・終了時の上位％で割ります。上位20％から10％なら2倍です。',
  handicap: '開始時レートで期待勝率を固定し、各回の対戦相手ごとに勝ち点（勝1・分0.5・負0）から期待勝率を引いて合計します。',
  difference: '平均Perfから開始時レートを引き、普段の実力をどれだけ上回ったかを競います。',
  penalty: '各回の 20^((開始時レート − Perf) / 100) を合計します。参加するたびに加算され、合計が小さいほど上位です。',
  points: '各回のリーグ内順位で、自分より下位の人数＋1点を獲得し、合計を競います。同順位は同点です。',
}

export const methodKeys=Object.keys(methods) as Method[]
export const needsBaseline=(method:Method)=>['growth','handicap','difference','penalty'].includes(method)

export const needsRatingHistory=(method:Method)=>method==='finalRating'||needsBaseline(method)

export function formatScore(method:Method,score:number|null) {
  if (score===null) return '—'
  if (method==='handicap') return score.toFixed(3)+'点'
  if (method==='penalty') return score>=1e6||score<0.001?score.toExponential(4):Number(score.toPrecision(6)).toString()
  if (method==='finalRating') return String(score)
  if (method==='points') return score+'点'
  if (method==='growth') return score.toFixed(3)+'倍'
  return score.toFixed(2)+(method==='exponential'||method==='exponentialTop12'?'点':'')
}
