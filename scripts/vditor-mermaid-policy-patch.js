'use strict';
const {patchVditorCodeBoundary}=require('./vditor-code-boundary-patch');
// Applied at Vditor's initialization site, including its first lazy load.
// Never rely on Mermaid having already been loaded at application startup.
function strictMermaidConfig(config) {
  const input = config && typeof config === 'object' ? config : {};
  const dark = input.theme === 'dark';
  const font = '"Segoe UI", "Microsoft YaHei UI", "Microsoft YaHei", sans-serif';
  const lightVars = {
    darkMode: false,
    background: '#ffffff',
    fontFamily: font,
    fontSize: '16px',
    primaryColor: '#f6f7f5',
    primaryTextColor: '#242926',
    primaryBorderColor: '#cfd5cd',
    lineColor: '#667069',
    secondaryColor: '#eef3ec',
    secondaryTextColor: '#242926',
    secondaryBorderColor: '#b9c7b8',
    tertiaryColor: '#f8f8f4',
    tertiaryTextColor: '#2e3430',
    tertiaryBorderColor: '#d2d7cf',
    mainBkg: '#f6f7f5',
    nodeBorder: '#cfd5cd',
    nodeTextColor: '#242926',
    clusterBkg: '#f8f8f4',
    clusterBorder: '#d2d7cf',
    defaultLinkColor: '#667069',
    edgeLabelBackground: '#fffefa',
    titleColor: '#242926',
    textColor: '#242926',
    actorBkg: '#f6f7f5',
    actorBorder: '#b8c3b7',
    actorTextColor: '#242926',
    actorLineColor: '#98a39b',
    signalColor: '#4c5650',
    signalTextColor: '#242926',
    labelBoxBkgColor: '#eef3ec',
    labelBoxBorderColor: '#c3cfc1',
    labelTextColor: '#242926',
    noteBkgColor: '#fbf7e6',
    noteBorderColor: '#dfd3a4',
    noteTextColor: '#3a3420',
    activationBkgColor: '#e4ebe3',
    activationBorderColor: '#9db39f'
  };
  const darkVars = {
    darkMode: true,
    background: '#272d28',
    fontFamily: font,
    fontSize: '16px',
    primaryColor: '#303831',
    primaryTextColor: '#e4e8e0',
    primaryBorderColor: '#566457',
    lineColor: '#99a899',
    secondaryColor: '#354236',
    secondaryTextColor: '#e4e8e0',
    secondaryBorderColor: '#677a66',
    tertiaryColor: '#222823',
    tertiaryTextColor: '#d7ddd3',
    tertiaryBorderColor: '#485449',
    mainBkg: '#303831',
    nodeBorder: '#566457',
    nodeTextColor: '#e4e8e0',
    clusterBkg: '#222823',
    clusterBorder: '#49554a',
    defaultLinkColor: '#99a899',
    edgeLabelBackground: '#272d28',
    titleColor: '#e4e8e0',
    textColor: '#e4e8e0',
    actorBkg: '#303831',
    actorBorder: '#607060',
    actorTextColor: '#e4e8e0',
    actorLineColor: '#778677',
    signalColor: '#b7c4b7',
    signalTextColor: '#e4e8e0',
    labelBoxBkgColor: '#354236',
    labelBoxBorderColor: '#5c6e5c',
    labelTextColor: '#e4e8e0',
    noteBkgColor: '#3b3727',
    noteBorderColor: '#7b6f47',
    noteTextColor: '#f0e7c8',
    activationBkgColor: '#3e4f3f',
    activationBorderColor: '#789179'
  };
  const themeCSS = [
    '.node rect.basic.label-container,.node rect.outer,.node rect{rx:6px;ry:6px;stroke-width:1px}',
    '.node polygon,.node circle,.node ellipse,.node path{stroke-width:1.1px}',
    '.cluster rect{rx:8px;ry:8px;stroke-width:1px}',
    '.edgePath .path,.flowchart-link{stroke-width:1.35px}',
    '.edgeLabel rect.background,.labelBkg{rx:4px;ry:4px;opacity:1}'
  ].join('');
  return {
    ...input,
    theme: 'base',
    fontFamily: font,
    altFontFamily: font,
    fontSize: 16,
    themeVariables: dark ? darkVars : lightVars,
    themeCSS,
    securityLevel: 'strict',
    htmlLabels: false,
    startOnLoad: false,
    suppressErrorRendering: false,
    maxTextSize: 50000,
    maxEdges: 1000,
    flowchart: {
      padding: 12,
      nodeSpacing: 34,
      rankSpacing: 40,
      wrappingWidth: 210,
      ...(input.flowchart && typeof input.flowchart === 'object' ? input.flowchart : {}),
      htmlLabels: false
    },
    secure: ['secure', 'securityLevel', 'startOnLoad', 'maxTextSize', 'suppressErrorRendering', 'maxEdges', 'htmlLabels', 'themeCSS']
  };
}
function patchVditorMermaidPolicy(bytes) {
  const source=patchVditorCodeBoundary(bytes);
  const anchor='mermaid.initialize(e)';
  if(source.split(anchor).length!==2) throw Error('Vditor Mermaid policy must match exactly once.');
  return source.replace(anchor,'mermaid.initialize(('+strictMermaidConfig.toString()+')(e))');
}
module.exports={strictMermaidConfig,patchVditorMermaidPolicy};
