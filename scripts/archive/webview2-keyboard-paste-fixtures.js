'use strict';
// Independent synthetic keyboard-Paste fixtures. No GUI or clipboard access when imported/run without an explicit runner.
const assert=require('assert/strict');
const fixtures=[
 {id:'unicode-backward',text:'A\u{1f600}B tail\n',start:0,end:4,direction:'backward',paste:'\u754c\u{1f680}',expected:'\u754c\u{1f680} tail\n'},
 {id:'whitespace',text:'before AFTER',start:7,end:12,direction:'forward',paste:' \t\n ',expected:'before  \t\n '},
 {id:'empty-selection-insert',text:'ab',start:1,end:1,direction:'none',paste:'\u{1f600}',expected:'a\u{1f600}b'},
 {id:'empty-payload-no-delete',text:'selected',start:0,end:8,direction:'backward',paste:'',expected:'selected'}
];
const routeMatrix=[
 {id:'plain',types:['text/plain'],files:0,expectedRoute:'transaction'},
 {id:'plain-html',types:['text/plain','text/html'],files:0,expectedRoute:'existing-format-route'},
 {id:'plain-rtf',types:['text/plain','text/rtf'],files:0,expectedRoute:'existing-format-route'},
 {id:'plain-application-rtf',types:['text/plain','application/rtf'],files:0,expectedRoute:'existing-format-route'},
 {id:'plain-files',types:['text/plain','Files'],files:1,expectedRoute:'existing-format-route'},
 {id:'plain-image',types:['text/plain','image/png'],files:0,expectedRoute:'existing-format-route'},
 {id:'no-plain',types:['text/html'],files:0,expectedRoute:'existing-format-route'}
];
const negativeStates=['busy','loading','source-readonly','source-disabled','wrong-focus','hidden-source','help-dialog','target-outside-editor'];
const nativeStages=['source-ctrlv','source-shiftinsert','search-ctrlv','search-shiftinsert','document-budget','session-budget','unvisited-budget'];
for(const x of fixtures){assert(x.start>=0&&x.end<=x.text.length);if(x.paste)assert.equal(x.text.slice(0,x.start)+x.paste+x.text.slice(x.end),x.expected)}
module.exports={fixtures,routeMatrix,negativeStates,nativeStages};
if(require.main===module)console.log(JSON.stringify({preparedOnly:true,fixtures:fixtures.length,routeMatrix:routeMatrix.length,negativeStates,nativeStages,executedGui:false,accessedClipboard:false},null,2));
