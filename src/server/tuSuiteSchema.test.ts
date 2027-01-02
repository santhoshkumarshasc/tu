import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateSuiteSnapshot, emptySnapshot } from './tuSuiteSchema.js';
const player={id:1,name:'TestKnight',rank:'knight',team:'oak',tag:'Traveler',joined:'2027-01-02',online:true,kills:5,deaths:1,playtime:60,coins:100,mined:20,'job-xp':3};
const data=()=>({schema:1,timestamp:new Date().toISOString(),online:1,max:100,players:[player]});
test('sanitizes exact public record, dropping unrelated private fields',()=>{const value=data();const s=validateSuiteSnapshot({...value,players:[{...player,ip:'127.0.0.1',email:'hidden@example.invalid'}]});assert.equal(s.players[0].name,'TestKnight');assert.equal('ip' in s.players[0],false);assert.equal('email' in s.players[0],false);});
test('rejects negative numeric stats, duplicate IDs, forged enum and stale snapshot',()=>{for(const bad of [{...data(),players:[{...player,kills:-1}]},{...data(),players:[player,player]},{...data(),players:[{...player,rank:'admin'}]},{...data(),timestamp:'2000-01-01'}])assert.throws(()=>validateSuiteSnapshot(bad));});
test('empty snapshot and privacy replacement',()=>{assert.equal(emptySnapshot().players.length,0);assert.equal(validateSuiteSnapshot({...data(),players:[]}).players.length,0);});
