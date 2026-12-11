import test from 'node:test';
import assert from 'node:assert/strict';
import {updateWeaveKit} from '../weave-kit-update.js';

async function scenario(t, {current=false, legacy=false, rejectRestart=false, staleFirst=false, compatibilityFailure=false}={}) {
    const previous={fetch:globalThis.fetch,window:globalThis.window,setTimeout:globalThis.setTimeout};
    t.after(()=>Object.assign(globalThis,previous));
    const calls=[];let reloaded=false,statusReads=0;
    globalThis.window={location:{reload(){reloaded=true;}}};
    globalThis.setTimeout=fn=>previous.setTimeout(fn,0);
    globalThis.fetch=async(url)=>{
        calls.push(url);
        if(url==='/api/extensions/discover')return Response.json([{type:'local',name:'third-party/-weave-kit'}]);
        if(url==='/api/extensions/version')return Response.json({remoteUrl:'https://github.com/chatsi-svg/-weave-kit.git'});
        if(url==='/api/extensions/update')return Response.json({isUpToDate:true});
        if(url.endsWith('/update'))return Response.json(current?{status:'current'}:{status:'updated',restartRequired:true});
        if(url.endsWith('/restart'))return Response.json({status:'restarting',bootId:'old',expectedDigest:'new-digest'},{status:rejectRestart?409:200});
        if(url.endsWith('/restart/status')){
            statusReads++;
            if(staleFirst&&statusReads===1)return Response.json({bootId:'new',runningDigest:'old-digest',installedDigest:'new-digest',features:['virtual-lore']});
            return Response.json(legacy?{bootId:'new',canRestart:false}:{bootId:'new',runningDigest:'new-digest',installedDigest:'new-digest',features:['virtual-lore'],outletRecall:{installed:true,ready:!compatibilityFailure}});
        }
        throw Error(url);
    };
    const result=await updateWeaveKit({getRequestHeaders:()=>({'Content-Type':'application/json'})});
    return {result,calls,reloaded,statusReads};
}

test('default update restarts and reloads only after verifying the running plugin',async t=>{
    const result=await scenario(t);
    assert.ok(result.calls.includes('/api/plugins/weave-kit/restart'));
    assert.equal(result.reloaded,true);
    assert.match(result.result,/재시작 완료/);
});
test('an old restart handler reports the one-time bootstrap instead of completion',async t=>{
    const result=await scenario(t,{rejectRestart:true});
    assert.equal(result.reloaded,false);
    assert.match(result.result,/재시작은 완료되지/);
});
test('current files with unverifiable running code do not count as an applied update',async t=>{
    const result=await scenario(t,{current:true,legacy:true});
    assert.equal(result.reloaded,false);
    assert.match(result.result,/확인하지 못했어요/);
});
test('a current running plugin is verified without another restart',async t=>{
    const result=await scenario(t,{current:true});
    assert.equal(result.calls.includes('/api/plugins/weave-kit/restart'),false);
    assert.match(result.result,/실행 중인 서버 플러그인까지 최신/);
});
test('a changed boot ID with old running code is polled again before completion',async t=>{
    const result=await scenario(t,{staleFirst:true});
    assert.equal(result.statusReads,2);
    assert.equal(result.reloaded,true);
});
test('a companion compatibility failure is reported instead of update completion',async t=>{
    const result=await scenario(t,{compatibilityFailure:true});
    assert.equal(result.reloaded,false);
    assert.match(result.result,/아웃렛 Jev 호환 적용에 실패/);
});
