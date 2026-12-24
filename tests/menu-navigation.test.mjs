import {test} from 'node:test';
import assert from 'node:assert/strict';
import {directionalTarget} from '../src/menu-navigation.js';
const node=(x,y,width=100,height=40)=>({getBoundingClientRect:()=>({x,y,width,height,left:x,top:y,right:x+width,bottom:y+height})});
test('directional movement follows rows and columns instead of DOM order',()=>{
  const a=node(0,0),b=node(120,0),c=node(0,60),d=node(120,60),nodes=[a,c,b,d];
  assert.equal(directionalTarget(a,nodes,1,true),b);assert.equal(directionalTarget(a,nodes,1),c);
  assert.equal(directionalTarget(d,nodes,-1),b);assert.equal(directionalTarget(d,nodes,-1,true),c);
  assert.equal(directionalTarget(b,nodes,1,true),a);assert.equal(directionalTarget(c,nodes,1),a);
});
test('a column is preferred over a diagonally closer control',()=>{
  const start=node(0,0),diagonal=node(140,45),aligned=node(0,100);
  assert.equal(directionalTarget(start,[diagonal,aligned,start],1),aligned);
  assert.equal(directionalTarget(start,[start],1),start);
});
test('vertical selection uses complete setting rows for right-aligned inputs',()=>{
  const tab=node(0,0),checkbox=node(300,60,20,20),range=node(0,140,320,20),row=node(0,55,320,40);
  assert.equal(directionalTarget(tab,[tab,checkbox,range],1,false,e=>(e===checkbox?row:e).getBoundingClientRect()),checkbox);
});
