import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { resolve, extname } from 'node:path';
import { timingSafeEqual } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { handleApi } from './api.mjs';
import { openPostgres } from './postgres.mjs';
import { proxyWebsitePage, validateWebsiteOrigin } from './website-proxy.mjs';
import { CAPTURE_MAX_BODY } from '../shared/protocol-capture-schema.mjs';

const root=resolve(fileURLToPath(new URL('../dist-vps/',import.meta.url)));
if(!process.env.ADMIN_TOKEN || process.env.ADMIN_TOKEN.length<32) throw new Error('Set ADMIN_TOKEN to a random secret of at least 32 characters.');
if(process.env.ADMIN_TOKEN.startsWith('REPLACE_') || process.env.RATE_LIMIT_SALT?.startsWith('REPLACE_')) throw new Error('Replace example secrets before starting.');
if(!process.env.PUBLIC_ORIGIN) throw new Error('Set PUBLIC_ORIGIN to your exact HTTPS site origin (no trailing slash).');
const origin=new URL(process.env.PUBLIC_ORIGIN);
if(origin.origin!==process.env.PUBLIC_ORIGIN) throw new Error('PUBLIC_ORIGIN must be an origin without a trailing slash or path.');
const LOOPBACK=['localhost','127.0.0.1'];
const localDevelopment=LOOPBACK.includes(origin.hostname);
if(origin.protocol!=='https:' && !localDevelopment) throw new Error('Production PUBLIC_ORIGIN must use HTTPS.');
const listenHost=process.env.HOST||'127.0.0.1';
const originSecret=readOriginSecret(process.env.ORIGIN_SHARED_SECRET,localDevelopment && LOOPBACK.includes(listenHost));
const websiteOrigin=validateWebsiteOrigin(process.env.WEBSITE_ORIGIN);
const DB=await openPostgres(process.env.DATABASE_URL);
const storage='vps-postgres';
const env={DB,ADMIN_TOKEN:process.env.ADMIN_TOKEN,RATE_LIMIT_SALT:process.env.RATE_LIMIT_SALT||process.env.ADMIN_TOKEN,PUBLIC_ORIGIN:origin.origin,STORAGE_LABEL:storage};
const types={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.svg':'image/svg+xml','.png':'image/png','.ico':'image/x-icon','.woff2':'font/woff2','.json':'application/json; charset=utf-8'};
const securityHeaders={'X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','Permissions-Policy':'hid=(self), camera=(), microphone=(), geolocation=()','X-Frame-Options':'DENY','Content-Security-Policy':"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; font-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'"};
const server=createServer({requestTimeout:20000,headersTimeout:10000},async(req,res)=>{
  try {
    const url=new URL(req.url||'/',origin.origin);
    if(url.origin!==origin.origin){res.writeHead(400,securityHeaders);res.end('Invalid request target');return;}
    if(url.pathname.startsWith('/api/')) {
      const suppliedSecret=req.headers['x-mouselab-origin-token'];
      const trustedEdge=Boolean(originSecret && typeof suppliedSecret==='string' && Buffer.byteLength(suppliedSecret)===Buffer.byteLength(originSecret) && timingSafeEqual(Buffer.from(suppliedSecret),Buffer.from(originSecret)));
      if(originSecret && !trustedEdge){res.writeHead(401,{'Content-Type':'application/json','Cache-Control':'no-store',...securityHeaders});res.end(JSON.stringify({error:'Origin authentication required.'}));return;}
      const chunks=[];let size=0;
      const maxBody=url.pathname.replace(/\/$/,'')==='/api/v1/protocol-captures'?CAPTURE_MAX_BODY:65536;
      for await(const chunk of req){size+=chunk.length;if(size>maxBody){res.writeHead(413,{'Content-Type':'application/json',...securityHeaders});res.end(JSON.stringify({error:`上报内容超过 ${maxBody/1024} KB。`}));return;}chunks.push(chunk);}
      const headers=new Headers();
      for(const [name,value]of Object.entries(req.headers)){if(value&&name!=='host')headers.set(name,Array.isArray(value)?value.join(', '):value);}
      headers.delete('cf-connecting-ip');headers.delete('x-mouselab-client-ip');headers.delete('x-mouselab-origin-token');
      // Only the authenticated Worker may assert a client's IP. Neither public
      // CF headers nor arbitrary X-Forwarded-For values establish trust here.
      const address=trustedEdge ? (req.headers['x-mouselab-client-ip']||req.socket.remoteAddress) : req.socket.remoteAddress;
      headers.set('x-mouselab-client-ip',String(address).slice(0,128).split(',')[0].trim());
      const request=new Request(url,{method:req.method,headers,...(!['GET','HEAD'].includes(req.method)?{body:Buffer.concat(chunks)}:{})});
      const response=await handleApi(request,env);
      res.writeHead(response.status,{...securityHeaders,...Object.fromEntries(response.headers)});res.end(Buffer.from(await response.arrayBuffer()));return;
    }
    if(websiteOrigin) {await proxyWebsitePage(req,res,{websiteOrigin,originSecret,publicOrigin:origin.origin});return;}
    if(process.env.API_ONLY==='1'){res.writeHead(404,securityHeaders);res.end('Not found');return;}
    if(!['GET','HEAD'].includes(req.method)){res.writeHead(405,securityHeaders);res.end();return;}
    const renamedPath = ['/app','/app/'].includes(url.pathname) ? '/mouse' : ['/devices','/devices/'].includes(url.pathname) ? '/support' : null;
    if (renamedPath) {res.writeHead(308,{...securityHeaders,Location:renamedPath+url.search});res.end();return;}
    const decoded=decodeURIComponent(url.pathname);
    if(decoded.includes('\0')||decoded.split('/').some(p=>p.startsWith('.'))){res.writeHead(404,securityHeaders);res.end('Not found');return;}
    let filename=resolve(root,`.${decoded}`);
    if(filename!==root&&!filename.startsWith(`${root}/`)){res.writeHead(404,securityHeaders);res.end('Not found');return;}
    try{if(!(await stat(filename)).isFile())filename=resolve(root,'index.html');}
    catch{if(!extname(decoded))filename=resolve(root,'index.html');else{res.writeHead(404,securityHeaders);res.end('Not found');return;}}
    const content=await readFile(filename);
    res.writeHead(200,{...securityHeaders,'Content-Type':types[extname(filename)]||'application/octet-stream','Cache-Control':filename.includes('/assets/')?'public, max-age=31536000, immutable':'no-cache'});
    res.end(req.method==='HEAD'?undefined:content);
  } catch(e){console.error('Request failed',e.name);if(!res.headersSent)res.writeHead(500,{'Content-Type':'application/json',...securityHeaders});res.end(JSON.stringify({error:'服务器暂时不可用。'}));}
});
server.listen(Number(process.env.PORT||3000),listenHost,()=>{
  const address=server.address();
  console.log(`Driverless listening on port ${address.port}; storage=${storage}`);
  process.send?.({type:'ready',port:address.port});
});
for(const signal of ['SIGTERM','SIGINT'])process.on(signal,()=>server.close(async()=>{await DB.close();process.exit(0);}));

// Deny by default: every public deployment must prove that API and page requests
// came through the Worker. Only local development (a loopback PUBLIC_ORIGIN,
// served on a loopback HOST) may run without the shared secret.
function readOriginSecret(value,allowMissing) {
  if(!value) {
    if(allowMissing) return null;
    throw new Error('Set ORIGIN_SHARED_SECRET. Only a loopback PUBLIC_ORIGIN on a loopback HOST may run without the secret shared with the Cloudflare Worker.');
  }
  if(value.length<32 || value.startsWith('REPLACE_')) throw new Error('ORIGIN_SHARED_SECRET must be a random secret of at least 32 characters.');
  return value;
}
