'use strict';
const {patchVditorCodeBoundary}=require('./vditor-code-boundary-patch');
// Applied at Vditor's initialization site, including its first lazy load.
// Never rely on Mermaid having already been loaded at application startup.
function strictMermaidConfig(config) {
  return {...config, securityLevel:'strict', htmlLabels:false, startOnLoad:false,
    maxTextSize:50000, maxEdges:1000,
    flowchart:{...config.flowchart,htmlLabels:false},
    secure:['securityLevel','startOnLoad','maxTextSize','maxEdges','htmlLabels']};
}
function patchVditorMermaidPolicy(bytes) {
  const source=patchVditorCodeBoundary(bytes);
  const anchor='mermaid.initialize(e)';
  if(source.split(anchor).length!==2) throw Error('Vditor Mermaid policy must match exactly once.');
  return source.replace(anchor,'mermaid.initialize(('+strictMermaidConfig.toString()+')(e))');
}
module.exports={strictMermaidConfig,patchVditorMermaidPolicy};
