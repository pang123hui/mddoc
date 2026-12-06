'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const expected='3a5be2b1470a4cd35c280514d6bf05b7c72762e8484460932f73c8b142696ec2';
const loop='g=f;while(true){if(!(0<(h=$mapIndex(b[0],$String.keyFor(g)),h!==undefined?h.v:0))){break;}g=g+("-");}';
const closure='b[0]=$makeMap($String.keyFor,[]);$r=C.Walk(c,(function(b){return function RK';
// The successor cache lives only inside this AST walk, never across documents/calls.
// Each skipped candidate was previously occupied in this same append-only map.
const replacement='g=f;const prototypeHeadingTrail=[];while(true){if(!(0<(h=$mapIndex(b[0],$String.keyFor(g)),h!==undefined?h.v:0))){break;}prototypeHeadingTrail.push(g);g=prototypeHeadingNext.get(g)||g+("-");}for(const used of prototypeHeadingTrail)prototypeHeadingNext.set(used,g);prototypeHeadingNext.set(g,g+("-"));';
function patch(bytes){
 if(crypto.createHash('sha256').update(bytes).digest('hex')!==expected)throw Error('Prototype Lute input changed; review fixed upstream bytes.');
 let code=bytes.toString('utf8');for(const x of [loop,closure])if(code.split(x).length!==2)throw Error('Prototype Lute contract changed');
 return code.replace(closure,'b[0]=$makeMap($String.keyFor,[]);$r=C.Walk(c,(function(b){const prototypeHeadingNext=new Map();return function RK').replace(loop,replacement);
}
module.exports={patch};
if(require.main===module){const p=path.join(process.argv[2],'vendor/vditor/dist/js/lute/lute.min.js');fs.writeFileSync(p,patch(fs.readFileSync(p)));}
