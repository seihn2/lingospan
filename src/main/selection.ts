import { screen, systemPreferences } from 'electron'
import { randomUUID } from 'node:crypto'
import type { SelectionHookInstance, TextSelectionData } from 'selection-hook'
import { cleanPick, exclusions } from '../shared/selection'
import { errorCode } from '../shared/errors'
import type { Preferences } from '../shared/types'

export class Selection {
  private hook?:SelectionHookInstance
  private automatic=false
  private compat=false
  private pending?:{id:string;text:string}
  private timer?:NodeJS.Timeout
  private suppressUntil=0
  private manualTimer?:NodeJS.Timeout
  private manual=false

  constructor(
    private display:(id:string,where:Electron.Point)=>void,
    private hide:()=>void, private cursorInside:()=>boolean, private problem:(code:string)=>void,
    private focused:()=>boolean
  ) {}

  get ready() { return !!this.automatic && !!this.hook?.isRunning() }
  configure(prefs:Preferences, request=false) {
    if(this.ready && prefs.autoSelection && this.compat===prefs.compatibility) return
    this.dispose()
    this.compat=prefs.compatibility
    this.automatic=prefs.autoSelection
    if (this.automatic) this.start(request)
  }
  private start(request=false) {
    if(this.hook?.isRunning()) return true
    if(process.platform==='darwin' && !systemPreferences.isTrustedAccessibilityClient(request)) return false
    try {
      const Hook:typeof import('selection-hook').default = require('selection-hook')
      const hook=this.hook=new Hook()
      hook.on('error',()=>this.problem('SELECTION_PERMISSION'))
      hook.on('text-selection', data=>{
        if(this.automatic && !this.manual && !this.focused() && Date.now()>=this.suppressUntil)
          this.present(data,false)
      })
      hook.on('mouse-down',()=>{if(this.pending&&!this.cursorInside())this.dismiss()})
      hook.on('mouse-wheel',()=>{if(this.pending&&!this.cursorInside())this.dismiss()})
      hook.on('key-down',()=>{if(this.pending) this.dismiss()})
      const ok=hook.start({
        enableClipboard:this.compat, selectionPassiveMode:!this.automatic, enableMouseMoveEvent:false,
        globalFilterMode:Hook.FilterMode.EXCLUDE_LIST, globalFilterList:exclusions
      })
      if (!ok) {this.dispose(); return false}
      return true
    } catch {this.dispose();return false}
  }
  // On-demand mode keeps no global hook running between invocations.
  manualPick() {
    if(!this.start(true)) return this.problem('SELECTION_PERMISSION')
    clearTimeout(this.manualTimer)
    this.manual=true
    this.manualTimer=setTimeout(()=>{
      try {
        const data=this.hook?.getCurrentSelection()
        if (!data) this.problem('NO_SELECTION')
        else this.present(data,true)
      } catch {this.problem('NO_SELECTION')}
      finally {
        this.manual=false
        if(!this.automatic&&!this.pending) this.release()
      }
    },180)
  }
  private present(data:TextSelectionData,explicit:boolean) {
    try {
      const text=cleanPick(data.text,data.programName)
      this.offer(text,screen.getCursorScreenPoint())
    } catch(e) {if(explicit) this.problem(errorCode(e,'NO_SELECTION'))}
  }
  offer(text:string,where:Electron.Point) {
    clearTimeout(this.timer)
    this.pending={id:randomUUID(),text}
    this.display(this.pending.id,where)
    this.timer=setTimeout(()=>this.dismiss(),16000)
  }
  take(id:string) {
    if(!this.pending||this.pending.id!==id) throw new Error('NO_SELECTION')
    const text=this.pending.text
    this.suppressUntil=Date.now()+400
    this.dismiss()
    return text
  }
  dismiss() {
    clearTimeout(this.timer)
    this.pending=undefined
    this.hide()
    if(!this.automatic&&!this.manual) this.release()
  }
  private release() {
    const hook=this.hook
    this.hook=undefined
    hook?.stop()
    hook?.cleanup()
  }
  dispose() {
    clearTimeout(this.manualTimer)
    this.manual=false
    this.dismiss()
    this.automatic=false
    this.release()
  }
}
