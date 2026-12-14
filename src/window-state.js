'use strict';

const DEFAULT_WINDOW = Object.freeze({
  width: 1320,
  height: 900,
  minWidth: 840,
  minHeight: 580,
  maximized: false,
});

const SIDEBAR_BOUNDS = Object.freeze({
  defaultWidth: 235,
  minWidth: 180,
  maxWidth: 480,
  minMainWidth: 480,
});

function themeBackgroundColor(theme) {
  return theme === 'dark' ? '#202521' : '#f5f3ee';
}

function workAreas(displays) {
  if (!Array.isArray(displays)) return [];
  return displays
    .map(d => d?.workArea)
    .filter(a => a && Number.isFinite(a.x) && Number.isFinite(a.y) && Number.isFinite(a.width) && Number.isFinite(a.height) && a.width > 0 && a.height > 0);
}

function clampSize(value, fallback, min, max) {
  if (!Number.isInteger(value)) return Math.min(Math.max(fallback, min), max);
  return Math.min(Math.max(value, min), max);
}

function hasVisibleOverlap(rect, area) {
  const overlapW = Math.min(rect.x + rect.width, area.x + area.width) - Math.max(rect.x, area.x);
  const overlapH = Math.min(rect.y + rect.height, area.y + area.height) - Math.max(rect.y, area.y);
  const topVisible = rect.y >= area.y - 16 && rect.y <= area.y + area.height - 80;
  return topVisible && overlapW >= Math.min(120, rect.width) && overlapH >= Math.min(80, rect.height);
}

function normalizeWindowState(saved, displays = []) {
  const areas = workAreas(displays);
  const maxWidth = areas.length
    ? Math.max(DEFAULT_WINDOW.minWidth, ...areas.map(a => Math.round(a.width)))
    : 7680;
  const maxHeight = areas.length
    ? Math.max(DEFAULT_WINDOW.minHeight, ...areas.map(a => Math.round(a.height)))
    : 4320;
  const width = clampSize(saved?.width, DEFAULT_WINDOW.width, DEFAULT_WINDOW.minWidth, maxWidth);
  const height = clampSize(saved?.height, DEFAULT_WINDOW.height, DEFAULT_WINDOW.minHeight, maxHeight);
  const hasPosition = Number.isInteger(saved?.x) && Number.isInteger(saved?.y);
  const rect = hasPosition ? { x: saved.x, y: saved.y, width, height } : null;
  const validPos = !!(rect && areas.some(area => hasVisibleOverlap(rect, area)));
  return {
    width,
    height,
    ...(validPos ? { x: rect.x, y: rect.y } : {}),
    maximized: saved?.maximized === true,
  };
}

function sameWindowState(a, b) {
  if (!a || !b) return false;
  return a.width === b.width && a.height === b.height && a.x === b.x && a.y === b.y && a.maximized === b.maximized;
}

function captureWindowState(win, previous) {
  if (!win || win.isDestroyed?.() || win.isMinimized?.() || win.isFullScreen?.()) {
    return { state: previous || null, changed: false };
  }
  const maximized = !!win.isMaximized?.();
  const bounds = (maximized ? win.getNormalBounds?.() : null) || win.getNormalBounds?.() || win.getBounds?.();
  const rawWidth = Number.isFinite(bounds?.width) ? Math.round(bounds.width) : (Number.isInteger(previous?.width) ? previous.width : DEFAULT_WINDOW.width);
  const rawHeight = Number.isFinite(bounds?.height) ? Math.round(bounds.height) : (Number.isInteger(previous?.height) ? previous.height : DEFAULT_WINDOW.height);
  const width = Math.max(DEFAULT_WINDOW.minWidth, rawWidth);
  const height = Math.max(DEFAULT_WINDOW.minHeight, rawHeight);
  const x = Number.isFinite(bounds?.x) ? Math.round(bounds.x) : previous?.x;
  const y = Number.isFinite(bounds?.y) ? Math.round(bounds.y) : previous?.y;
  const state = {
    width,
    height,
    ...(Number.isInteger(x) && Number.isInteger(y) ? { x, y } : {}),
    maximized,
  };
  return { state, changed: !sameWindowState(state, previous) };
}

function clampSidebarWidth(value, viewportWidth) {
  const dynamicMax = Number.isFinite(viewportWidth)
    ? Math.min(SIDEBAR_BOUNDS.maxWidth, Math.max(SIDEBAR_BOUNDS.minWidth, Math.floor(viewportWidth) - SIDEBAR_BOUNDS.minMainWidth))
    : SIDEBAR_BOUNDS.maxWidth;
  if (!Number.isFinite(value)) {
    return Math.min(Math.max(SIDEBAR_BOUNDS.defaultWidth, SIDEBAR_BOUNDS.minWidth), dynamicMax);
  }
  return Math.min(Math.max(Math.round(value), SIDEBAR_BOUNDS.minWidth), dynamicMax);
}

module.exports = {
  DEFAULT_WINDOW,
  SIDEBAR_BOUNDS,
  themeBackgroundColor,
  normalizeWindowState,
  captureWindowState,
  clampSidebarWidth,
};
