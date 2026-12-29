'use strict';

const CACHE_NAME = 'sebei-360-shell-v21';
const APP_SHELL = [
  '/',
  '/index.html',
  '/workspace.js',
  '/music.js',
  '/tools.js',
  '/offline-library.js',
  '/socket.io/socket.io.js',
  '/vendor/mathjs.js',
  '/vendor/xlsx.full.min.js',
  '/vendor/jspdf.umd.min.js',
  '/vendor/pptxgen.min.js',
  '/vendor/docx.iife.js',
  '/vendor/jszip.min.js',
  '/vendor/mammoth.browser.min.js',
  '/control-room',
  '/offline.html',
  '/manifest.webmanifest',
  '/icons/icon.svg',
  '/branding/sebei-360-media-logo.svg',
  '/branding/sebei-360-media-logo.png',
  '/icons/icon-180.png',
  '/icons/icon-192.png',
  '/icons/icon-512.png'
];

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then(cache => cache.addAll(APP_SHELL))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(key => key !== CACHE_NAME).map(key => caches.delete(key))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', event => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin || url.pathname.startsWith('/api/')) return;

  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request).then(response => {
        if (response.ok) {
          const copy = response.clone();
          event.waitUntil(caches.open(CACHE_NAME).then(cache => cache.put(url.pathname, copy)));
        }
        return response;
      }).catch(async () => (await caches.match(request)) || (await caches.match(url.pathname)) ||
        (await caches.match('/')) || caches.match('/offline.html'))
    );
    return;
  }

  if (APP_SHELL.includes(url.pathname)) {
    event.respondWith(
      caches.match(request).then(cached => cached || fetch(request).then(response => {
        if (response.ok) {
          const copy = response.clone();
          event.waitUntil(caches.open(CACHE_NAME).then(cache => cache.put(request, copy)));
        }
        return response;
      }))
    );
  }
});
