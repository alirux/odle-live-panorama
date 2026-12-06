/* Serves the site locally, with the shared scene files from core/.
 * Usage: node site/scripts/serve.cjs [port]   (default 8765)
 *
 * A path is looked up in site/, then in core/, then at the repository root
 * (the licence files), in the same order as build-release.cjs. */
const fs = require('node:fs'), path = require('node:path'), http = require('node:http');
const site = path.resolve(__dirname,'..');
const SOURCES = [site,path.resolve(site,'../core'),path.resolve(site,'..')];
const TYPES = {
  '.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8',
  '.webp':'image/webp','.png':'image/png','.jpg':'image/jpeg','.svg':'image/svg+xml','.ico':'image/x-icon',
  '.m4a':'audio/mp4','.mp4':'video/mp4','.mp3':'audio/mpeg','.wav':'audio/wav',
  '.txt':'text/plain; charset=utf-8','.md':'text/plain; charset=utf-8'
};
const port = Number(process.argv[2] || 8765);

http.createServer((request,response) => {
  let file = decodeURIComponent(new URL(request.url,'http://localhost').pathname);
  if (file.endsWith('/')) file += 'index.html';
  const found = SOURCES.map(dir => [dir,path.join(dir,file)])
    .find(([dir,candidate]) => candidate.startsWith(dir + path.sep) && fs.statSync(candidate,{throwIfNoEntry:false})?.isFile())?.[1];
  if (!found) {
    response.writeHead(404,{'Content-Type':'text/plain'}).end('Not found');
    return;
  }
  const type = TYPES[path.extname(found)] || 'application/octet-stream';
  // Byte ranges, so that Safari can play videos from this server.
  const size = fs.statSync(found).size;
  const range = /^bytes=(\d*)-(\d*)$/.exec(request.headers.range || '');
  if (range && (range[1] || range[2])) {
    const start = range[1] ? Number(range[1]) : Math.max(0,size - Number(range[2]));
    const end = range[1] && range[2] ? Math.min(Number(range[2]),size - 1) : size - 1;
    if (start > end || start >= size) {
      response.writeHead(416,{'Content-Range':`bytes */${size}`}).end();
      return;
    }
    response.writeHead(206,{'Content-Type':type,'Accept-Ranges':'bytes','Content-Range':`bytes ${start}-${end}/${size}`,'Content-Length':end - start + 1});
    fs.createReadStream(found,{start,end}).pipe(response);
    return;
  }
  response.writeHead(200,{'Content-Type':type,'Accept-Ranges':'bytes','Content-Length':size});
  fs.createReadStream(found).pipe(response);
}).listen(port,'127.0.0.1',() => console.log(`http://127.0.0.1:${port}/`));

