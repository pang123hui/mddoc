'use strict';

// Shared strict Mermaid policy & on-demand loader for both CM6 Live Preview and exports.
const MERMAID_SCRIPT_ID = 'mddoc-mermaid-script';
const MERMAID_URL = typeof window !== 'undefined' && window.location ? new URL('vendor/mermaid/mermaid.min.js', window.location.href).href : 'mddoc://app/vendor/mermaid/mermaid.min.js';
const MAX_SVG_CACHE = 64;

let loadPromise = null;
let initializedTheme = null;
let renderSeq = 0;
const svgCache = new Map();

export function strictMermaidConfig(dark) {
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
    activationBorderColor: '#9db39f',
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
    activationBorderColor: '#789179',
  };
  const themeCSS = [
    '.node rect.basic.label-container,.node rect.outer,.node rect{rx:6px;ry:6px;stroke-width:1px}',
    '.node polygon,.node circle,.node ellipse,.node path{stroke-width:1.1px}',
    '.cluster rect{rx:8px;ry:8px;stroke-width:1px}',
    '.edgePath .path,.flowchart-link{stroke-width:1.35px}',
    '.edgeLabel rect.background,.labelBkg{rx:4px;ry:4px;opacity:1}',
  ].join('');
  return {
    theme: 'base',
    fontFamily: font,
    altFontFamily: font,
    fontSize: 16,
    themeVariables: dark ? darkVars : lightVars,
    themeCSS,
    securityLevel: 'strict',
    htmlLabels: false,
    imageLabels: false,
    startOnLoad: false,
    suppressErrorRendering: false,
    maxTextSize: 50000,
    maxEdges: 1000,
    flowchart: {
      padding: 12,
      nodeSpacing: 34,
      rankSpacing: 40,
      wrappingWidth: 210,
      htmlLabels: false,
    },
    secure: [
      'secure',
      'securityLevel',
      'startOnLoad',
      'maxTextSize',
      'suppressErrorRendering',
      'maxEdges',
      'htmlLabels',
      'imageLabels',
      'linkSchemes',
      'themeCSS',
      'themeVariables',
    ],
  };
}

export function ensureMermaidLoaded() {
  if (typeof window !== 'undefined' && window.mermaid) {
    return Promise.resolve(window.mermaid);
  }
  if (loadPromise) return loadPromise;
  loadPromise = new Promise((resolve, reject) => {
    const existing = document.getElementById(MERMAID_SCRIPT_ID);
    if (existing && window.mermaid) {
      resolve(window.mermaid);
      return;
    }
    const script = document.createElement('script');
    script.id = MERMAID_SCRIPT_ID;
    script.src = MERMAID_URL;
    script.onload = () => {
      if (window.mermaid) resolve(window.mermaid);
      else {
        loadPromise = null;
        script.remove();
        reject(new Error('Mermaid 脚本加载后未导出全局对象。'));
      }
    };
    script.onerror = () => {
      loadPromise = null;
      script.remove();
      reject(new Error('无法加载离线 Mermaid 引擎。'));
    };
    document.head.appendChild(script);
  });
  return loadPromise;
}

function rememberSvg(key, svg) {
  if (svgCache.has(key)) svgCache.delete(key);
  svgCache.set(key, svg);
  while (svgCache.size > MAX_SVG_CACHE) {
    svgCache.delete(svgCache.keys().next().value);
  }
}

export function getCachedMermaidSvg(source, dark) {
  const key = (dark ? '1' : '0') + '\0' + source;
  const hit = svgCache.get(key);
  if (hit !== undefined) {
    svgCache.delete(key);
    svgCache.set(key, hit);
  }
  return hit;
}

// Serialize mermaid.render calls because mermaid.initialize mutates global theme config.
let renderQueue = Promise.resolve();

export function renderMermaidSvg(source, dark) {
  const trimmed = String(source || '').trim();
  if (!trimmed) return Promise.resolve('');
  const key = (dark ? '1' : '0') + '\0' + trimmed;
  const cached = getCachedMermaidSvg(trimmed, dark);
  if (cached !== undefined) return Promise.resolve(cached);

  const task = renderQueue.then(async () => {
    const again = getCachedMermaidSvg(trimmed, dark);
    if (again !== undefined) return again;
    const mermaid = await ensureMermaidLoaded();
    const themeKey = dark ? 'dark' : 'light';
    if (initializedTheme !== themeKey) {
      mermaid.initialize(strictMermaidConfig(dark));
      initializedTheme = themeKey;
    }
    const id = 'mermaid-' + (++renderSeq);
    const result = await mermaid.render(id, trimmed);
    const rawSvg = typeof result === 'string' ? result : result?.svg || '';
    const purify = window.DOMPurify;
    const clean = purify
      ? String(purify.sanitize(rawSvg, { USE_PROFILES: { svg: true, svgFilters: true }, ADD_TAGS: ['style'] }) || '')
      : '';
    if (!clean) throw new Error('Mermaid 渲染输出为空。');
    rememberSvg(key, clean);
    return clean;
  });
  renderQueue = task.catch(() => {});
  return task;
}

export function clearMermaidCache() {
  svgCache.clear();
}
