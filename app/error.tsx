'use client'
export default function ErrorPage({reset}:{reset:()=>void}){return <><h1>読み込めませんでした</h1><p>時間を置いて再度お試しください。</p><button onClick={reset}>再試行</button></>}
