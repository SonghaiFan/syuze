const { execFileSync } = require('node:child_process');
const { createServer } = require('node:http');
const { Server } = require('socket.io');
const { io: connect } = require('socket.io-client');
const { createClient } = require('@supabase/supabase-js');
const { installProjectSocketAuth } = require('./socket-auth.cjs');
const assert = require('node:assert/strict');
(async () => {
 const settings = JSON.parse(execFileSync('supabase',['status','-o','json'],{encoding:'utf8',stdio:['ignore','pipe','ignore']}));
 const key = settings.ANON_KEY || settings.PUBLISHABLE_KEY;
 const client = createClient(settings.API_URL,key,{auth:{persistSession:false,autoRefreshToken:false}});
 const login = await client.auth.signInWithPassword({email:'demo@fabula.test',password:'FabulaDemo2026!'});
 if(login.error) throw new Error('Local demo login failed');
 const project = await client.rpc('create_personal_project');
 if(project.error) throw new Error('Project lookup failed');
 const http = createServer(); const io = new Server(http);
 installProjectSocketAuth(io,{url:settings.API_URL,key});
 await new Promise(resolve=>http.listen(0,'127.0.0.1',resolve));
 const url=`http://127.0.0.1:${http.address().port}`;
 async function attempt(auth) {
  const socket=connect(url,{auth,transports:['websocket'],reconnection:false});
  return await new Promise((resolve,reject)=>{
   const timer=setTimeout(()=>{socket.disconnect();reject(new Error('Socket test timed out'));},5000);
   const done=value=>{clearTimeout(timer);socket.disconnect();resolve(value);};
   socket.on('connect',()=>done(true));socket.on('connect_error',()=>done(false));
  });
 }
 try {
  assert.equal(await attempt({sessionId:project.data[0].id}),false);
  assert.equal(await attempt({sessionId:'10000000-0000-4000-8000-000000000099',accessToken:login.data.session.access_token}),false);
  assert.equal(await attempt({sessionId:project.data[0].id,accessToken:login.data.session.access_token}),true);
  console.log('PASS: Socket rejects anonymous and non-member connections; accepts authenticated project member.');
 } finally {await new Promise(resolve=>io.close(resolve));}
})().catch(()=>{console.error('Socket authentication regression failed');process.exitCode=1;});
