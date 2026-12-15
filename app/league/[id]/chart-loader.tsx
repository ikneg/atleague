'use client'
import type {Method} from '../../../lib/scoring'
import dynamic from 'next/dynamic'
import {useState} from 'react'
import type {Audit,Contest,Member,Performance} from '../../../lib/model'
const Chart=dynamic(()=>import('./chart'),{ssr:false,loading:()=> <p>グラフを読み込み中…</p>})
export default function ChartLoader(props:{members:Member[];contests:Contest[];performances:Performance[];minimum:number;method:Method;history:Audit[]}) {
 const [show,set]=useState(false)
 return <><button aria-expanded={show} onClick={()=>set(!show)}>{show?'グラフを隠す':'グラフを表示'}</button>{show&&<Chart {...props}/>}</>
}
