import test from 'node:test';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
import { createAppServer } from '../server/index.mjs';

test('reading routes enforce sessions, admin downloads and scoped search; readers can request books',async t=>{
 const id='eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee';let category;
 const gateway=createAppServer({dbPath:':memory:',env:{NODE_ENV:'development',JELLYFIN_URL:'http://127.0.0.1:8096',SESSION_ENCRYPTION_KEY:Buffer.alloc(32,9).toString('base64'),FILELIST_USERNAME:'test',FILELIST_PASSKEY:'test'},fetchImpl:async input=>{
 const url=new URL(input);
 if(url.pathname==='/Users/AuthenticateByName')return Response.json({AccessToken:'test-token',User:{Id:id,Name:'reader',Policy:{IsAdministrator:false}}});
 if(url.pathname==='/Users/Me')return Response.json({Id:id,Name:'reader',Policy:{IsAdministrator:false}});
 if(url.hostname==='filelist.io'){category=url.searchParams.get('category');return Response.json([{id:'42',name:'Original Test Book',category:'Books',download_link:'https://filelist.io/download.php?id=42'}]);}
 throw new Error('Unexpected request');
 }});
 await new Promise(r=>gateway.server.listen(0,'127.0.0.1',r));t.after(async()=>{await new Promise(r=>gateway.server.close(r));gateway.db.close();});const base=`http://127.0.0.1:${gateway.server.address().port}`;
 for(const endpoint of ['/api/reading/progress','/api/reading','/api/reading/'+ 'a'.repeat(64)+'/file','/api/reading/'+ 'a'.repeat(64)+'/cover'])assert.equal((await fetch(base+endpoint)).status,401);
 const login=await fetch(base+'/api/auth/login',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({username:'reader',password:'test'})});const headers={cookie:login.headers.get('set-cookie').split(';')[0],'content-type':'application/json'};
 for(const endpoint of ['/api/admin/reading-downloader/preview','/api/admin/reading-downloader/queue'])assert.equal((await fetch(base+endpoint,{method:'POST',headers,body:'{}'})).status,403);
 assert.equal((await fetch(base+'/api/admin/reading-downloader',{headers})).status,403);
 const search=await fetch(base+'/api/filelist/search?kind=manga&q=Original',{headers});assert.equal(search.status,200);assert.equal(category,'29,16');assert.equal((await search.json()).results.length,1);
 assert.equal((await fetch(base+'/api/filelist/search?kind=games&q=Original',{headers})).status,400);
 assert.equal((await fetch(base+'/api/admin/filelist/queue/42',{method:'POST',headers,body:JSON.stringify({kind:'manga'})})).status,403);
 assert.equal((await fetch(base+'/api/requests',{method:'POST',headers,body:JSON.stringify({kind:'book',title:'Original Test Book',year:'',notes:''})})).status,201);
 const book='b'.repeat(64), progress={location:'epubcfi(/6/4)',fraction:0.42,label:'Chapter 4',updatedAt:123};
 const put=body=>fetch(base+'/api/reading/progress/'+book,{method:'PUT',headers,body:JSON.stringify(body)});
 assert.equal((await put(progress)).status,200);
 const secondLogin=await fetch(base+'/api/auth/login',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({username:'reader',password:'test'})});
 const secondCookie=secondLogin.headers.get('set-cookie').split(';')[0];
 const read=()=>fetch(base+'/api/reading/progress',{headers:{cookie:secondCookie}}).then(r=>r.json());
 assert.equal((await read())[book].location,progress.location,'a second device resumes the same account');
 await put({...progress,location:'old-device',fraction:0.1,migrate:true});
 assert.equal((await read())[book].fraction,0.42,'old local migration cannot overwrite account progress');
 await put({location:'page:18',page:18,fraction:0.5,label:'Page 19'});
 assert.equal((await read())[book].page,18,'PDF page position crosses devices');
 assert.equal((await put({...progress,fraction:2})).status,400);
 assert.equal((await fetch(base+'/api/reading/progress/'+book,{method:'PUT',headers:{...headers,origin:'https://evil.example'},body:JSON.stringify(progress)})).status,403);
 const sessionHash=createHash('sha256').update(secondCookie.split('=')[1]).digest('hex');
 gateway.db.prepare('UPDATE sessions SET user_id=? WHERE id_hash=?').run('another-user',sessionHash);
 assert.deepEqual(await read(),{},'reading progress is isolated per account');

});
