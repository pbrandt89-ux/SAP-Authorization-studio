import http from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { extname, join, normalize, resolve } from 'node:path';
const root=resolve(import.meta.dirname,'dist');
const port=Number(process.env.PORT||4173);
const types={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.json':'application/json','.png':'image/png','.svg':'image/svg+xml'};
const server=http.createServer(async(req,res)=>{
  try{
    const url=new URL(req.url,'http://localhost');
    let path=normalize(decodeURIComponent(url.pathname)).replace(/^(\.\.[/\\])+/, '').replace(/^[/\\]+/,'');
    if(!path) path='index.html';
    let file=join(root,path);
    if(!file.startsWith(root)) throw new Error('Forbidden');
    try{if((await stat(file)).isDirectory())file=join(file,'index.html');}catch{file=join(root,'index.html');}
    const data=await readFile(file);
    res.writeHead(200,{'Content-Type':types[extname(file)]||'application/octet-stream','Cache-Control':'no-store'});res.end(data);
  }catch(error){res.writeHead(404);res.end('Not found');}
});
server.listen(port,()=>console.log(`Role Engineering Studio running on http://localhost:${port}`));
