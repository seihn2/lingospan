// The package's default worker wants a browser WorkerGlobalScope and an HTTP
// fetch. Supply an offline-only host instead. This file is used at build time,
// never to load remote or user-provided code.
const fs = require('node:fs'),
  path = require('node:path')
const folder = path.join(path.dirname(require.resolve('@browsermt/bergamot-translator')), 'worker')
const out = path.resolve(__dirname, '../build/generated/bergamot')
fs.mkdirSync(out, { recursive: true })
const glue = fs.readFileSync(path.join(folder, 'bergamot-translator-worker.js'), 'utf8')
const src = fs.readFileSync(path.join(folder, 'translator-worker.js'), 'utf8')
const header = `// Bergamot Translator, MPL 2.0. See the licenses directory.
// Electron utility processes may lack the browser streaming WASM API.
// Create a module-local adapter, with no mutations to the process-wide object.
const WebAssembly=Object.create(globalThis.WebAssembly)
Object.defineProperty(WebAssembly,'instantiateStreaming',{
 value:async(response,imports)=>globalThis.WebAssembly.instantiate(await (await response).arrayBuffer(),imports)
})
const self={
 location:new URL("file:///"),
 fetch:async url=>{
   if(url.href!=='file:///bergamot-translator-worker.wasm')throw Error("Not a local model resource")
   const bytes=require('node:fs').readFileSync(require('node:path').join(__dirname,"bergamot-translator-worker.wasm"))
   return new Response(bytes,{headers:{'Content-Type':'application/wasm'}})
 },
 importScripts:(name)=>{
   if(name!=='bergamot-translator-worker.js')throw Error("Unexpected translator script")
   function boot(Module){${glue}\n}
   boot(Module)
 },
 addEventListener:()=>{},postMessage:()=>{}
};\n`
fs.writeFileSync(path.join(out, 'engine.cjs'), header + src + '\nmodule.exports=worker\n')
fs.copyFileSync(
  path.join(folder, 'bergamot-translator-worker.wasm'),
  path.join(out, 'bergamot-translator-worker.wasm')
)
