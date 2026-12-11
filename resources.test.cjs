const test=require('node:test');
const assert=require('node:assert/strict');
const os=require('node:os');
const {Resources}=require('./resources.cjs');
function controller(pid=null){return {config:{serverDirectory:os.tmpdir(),memory:4},child:pid?{pid}:null};}
test('offline resource samples show no process usage and report the server volume',async()=>{
  const result=await new Resources(controller()).snapshot();assert.equal(result.cpu,0);assert.equal(result.memory,0);assert.equal(result.active,false);assert.ok(result.disk.total>0);assert.ok(result.disk.free>=0);assert.equal(result.heapLimit,4*1024**3);
});
test('process metrics use the server PID and convert resident KB to bytes',async()=>{
  const service=new Resources(controller(321),async(file,args)=>{assert.equal(file,'/bin/ps');assert.deepEqual(args,['-p','321','-o','%cpu=','-o','rss=']);return {stdout:'  127.5  131072\n'};});
  const result=await service.snapshot();assert.equal(result.cpu,127.5);assert.equal(result.memory,128*1024**2);assert.equal(result.active,true);
});
test('failed process reads show unavailable metrics instead of invented samples',async()=>{
  const result=await new Resources(controller(321),async()=>{throw Error('No process');}).snapshot();assert.equal(result.cpu,null);assert.equal(result.memory,null);assert.match(result.error,/unavailable/);
});
test('metrics work against a real local process',async()=>{
  const result=await new Resources(controller(process.pid)).snapshot();assert.ok(Number.isFinite(result.cpu));assert.ok(result.memory>0);assert.equal(result.pid,process.pid);
});
