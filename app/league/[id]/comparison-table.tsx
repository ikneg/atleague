'use client'

import {useState} from 'react'
import {atcoderTopPercent} from '../../../lib/atcoder-percentile'
import {formatScore,methodKeys,methods,type Method} from '../../../lib/scoring'

type Result={method:Method;rank:number|null;score:number|null;delta:number}
type Row={name:string;count:number;start?:number|null;end?:number|null;results:Result[]}

export default function ComparisonTable({rows,current}:{rows:Row[];current:Method}) {
  const [index,sortBy]=useState(methodKeys.indexOf(current))
  const sorted=[...rows].sort((a,b)=>(a.results[index].rank??Infinity)-(b.results[index].rank??Infinity))
  if (!sorted.length) return <p>参加中の競技者がいません。</p>
  return <div className="scroll"><table className="comparison">
    <caption>方式名を押すと、その方式の順位順に並びます。</caption>
    <thead><tr><th>参加者</th><th>回数</th><th>AtCoderレート（開始 → 現在・終了）</th>
      {methodKeys.map((method,i)=><th key={method} aria-sort={index===i?'ascending':'none'}>
        <button onClick={()=>sortBy(i)} className={index===i?'primary':undefined}>{methods[method]}{index===i?' ↑':''}</button>
      </th>)}
    </tr></thead>
    <tbody>{sorted.map(row=><tr key={row.name}>
      <th scope="row">{row.name}</th><td>{row.count}</td>
      <td>{row.start===undefined?'未取得':row.start??'未レート'} → {row.end??'—'}</td>
      {row.results.map(({method,rank,score,delta},i)=>
        <td key={method} className={i===index?'selected':undefined}>
          <strong>{rank?rank+'位':'—'}</strong>
          {delta!==0&&<span className={delta>0?'up':'down'}> {delta>0?'↑':'↓'}{Math.abs(delta)}</span>}
          <br/>{formatScore(method,score)}
          {method==='growth'&&row.start!=null&&row.end!=null&&<small>
            推定上位 {atcoderTopPercent(row.start).toPrecision(3)}% → {atcoderTopPercent(row.end).toPrecision(3)}%
          </small>}
        </td>)}
    </tr>)}</tbody>
  </table></div>
}
