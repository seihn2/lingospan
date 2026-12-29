import { palette } from './theme'
import type { SkillRef } from '../shared/skills'
import { Sparkles } from 'lucide-react'
import { useState } from 'react'
import { Expand, Square, X } from 'lucide-react'
import { actionTitles } from '../shared/types'
import type { AudioInfo } from '../shared/events'
import { actionIcon, taskOrder, useBridge } from './ui'

export function Bar() {
  const [pinned,pin]=useState<SkillRef[]>([])
  const [token,setToken]=useState('')
  useBridge(event=>{
    if(event.type==='bar') {
      setToken(event.id)
      pin(event.pinned)
      palette(event)
    }
  })
  return <div className="barShell"><section className="floatBar" aria-label="选择文字的操作">
    {taskOrder.map(action=>{
      const Icon=actionIcon[action]
      return <button key={action} disabled={!token} onMouseDown={e=>e.preventDefault()} onClick={()=>{
        void window.span.call('pick',{id:token,action}).catch(()=>window.span.call('window','close'))
      }}><Icon/>{actionTitles[action]}</button>
    })}
    <button aria-label="关闭" onClick={()=>window.span.call('window','close')}><X/></button>
  </section>
  {pinned.length>0&&<nav className="pinned">{pinned.map(s=><button key={s.name} onMouseDown={e=>e.preventDefault()} onClick={()=>window.span.call('pick',{id:token,action:'ask',skill:s.name}).catch(()=>window.span.call('window','close'))}><Sparkles/><span>{s.title}</span></button>)}</nav>}
  </div>
}
export function FloatingCaption() {
  const [audio,set]=useState<AudioInfo&{sub?:string;sourceIndex?:number}>({status:'listening',level:0,count:0,partial:''})
  useBridge(event=>{if(event.type==='display')palette(event);if(event.type==='audio')set(prev=>({...prev,...event.state,...(event.state.status==='loading'?{sub:undefined,sourceIndex:undefined}:{})}))
    if(event.type==='translated')set(prev=>event.index<(prev.sourceIndex??-1)?prev:{...prev,sub:event.cue.translation,sourceIndex:event.index})})
  return <section className="floatingCaption">
    <div className="captionBadge"><i/>{audio.status==='finishing'?'整理中':'实时字幕'}</div>
    <nav><button aria-label="查看字幕" onClick={()=>window.span.call('window','open-captions')}><Expand/></button>
      <button aria-label="停止转写" onClick={()=>window.span.call('capture','stop')}><Square/></button>
      <button aria-label="隐藏浮窗" onClick={()=>window.span.call('window','close')}><X/></button>
    </nav>
    <div className={'liveLines'+(audio.partial?' interim':'')}>
      <span>{audio.partial||audio.last?.text||'正在等待播放声音…'}</span>
      {audio.sub&&<strong>{(audio.partial||audio.sourceIndex!==audio.count-1)&&<small>上文</small>}{audio.sub}</strong>}
    </div>
  </section>
}
